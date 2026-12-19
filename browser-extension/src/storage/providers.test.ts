import { beforeEach, afterEach, expect, it } from "bun:test";
import { bucket, s3, sign } from "./s3";
import { google } from "./drive";
import { bounded, request } from "./http";
import { maxFileBytes } from "./types";

const original = globalThis.fetch;
const originalChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
let allowed = true;
const grants: string[] = [];
beforeEach(() => {
  allowed = true;
  grants.length = 0;
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: {
    permissions: { contains: async ({ origins }: { origins: string[] }) => {
      grants.push(...origins);
      return allowed;
    } },
  } });
});
afterEach(() => {
  if (originalChrome) Object.defineProperty(globalThis, "chrome", originalChrome);
  else Reflect.deleteProperty(globalThis, "chrome");
});
afterEach(() => { globalThis.fetch = original; });
function intercept(handler: (url: URL, init: RequestInit) => Response) {
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error");
    expect(init.cache).toBe("no-store");
    expect(init.referrerPolicy).toBe("no-referrer");
    return handler(new URL(input), init);
  }) as typeof fetch;
}
const target = bucket("https://s3.example.test:9000/demo/", "us-east-1");
const access = { kind: "s3", id: "demo", secret: "fake-secret", session: "temporary" } as const;
const drive = () => google({ kind: "drive", token: "test-bearer" }, () => true).store("123", "demo");

it("matches botocore S3SigV4Auth for a GET and conditional PUT with a session token and port", async () => {
  const url = new URL(target.url + "/keyvault-v1/manifest.enc");
  const time = new Date("2025-01-02T03:04:05Z");
  const get = await sign(url, target.region, access, time);
  expect(get.authorization).toEndWith("Signature=e2175c4cfc81c7fc4e2db01416f3525a4cb1a101cfdd7b5cbc12f9aabe38791b");
  const put = await sign(url, target.region, access, time, "opaque", '"prev"');
  expect(put.authorization).toEndWith("Signature=f6a2e3ef30e147272bf91e9f6356e2e1681fb7babc898d0d6a23a7859b9a49ef");
  expect(put["if-match"]).toBe('"prev"');
  expect(JSON.stringify(put)).not.toContain(access.secret);
});

for (const invalid of ["http://s3.test", "https://owner@bucket.test", "https://example/a/../b",
    "https://example/%2f", "https://example?token=value", "https://example#fragment", "https://example//key"])
  it("rejects unsafe or ambiguous endpoint " + invalid, () => expect(() => bucket(invalid, "auto")).toThrow());

it("explains denied If-Match checks and only caches a fully successful preflight", async () => {
  const store = s3(target, access, () => true);
  let denied = true, probes = 0;
  intercept((url, init) => {
    if (!url.pathname.includes("/checks/")) return new Response("", { headers: { etag: '"saved"' } });
    probes++;
    if (denied && new Headers(init.headers).has("if-match")) return new Response("", { status: 403 });
    return new Response("", { status: probes % 3 === 1 ? 200 : 412 });
  });
  await expect(store.prepareCreate!()).rejects.toThrow(/GetObject and PutObject/);
  denied = false;
  await store.prepareCreate!();
  expect(await store.commit(null, "cipher")).toBe('"saved"');
  expect(probes).toBe(6);
});

it("requires ETags and conditional writes and fails closed on access denial", async () => {
  const store = s3(target, access, () => true);
  let status = 404, probes = 0;
  const headers: Headers[] = [];
  intercept((url, init) => {
    if (url.pathname.includes("/checks/")) {
      return new Response("", { status: ++probes === 1 ? 200 : 412 });
    }
    expect(url.pathname).toBe("/demo/keyvault-v1/manifest.enc");
    headers.push(new Headers(init.headers));
    return new Response("blob", { status });
  });
  expect(await store.latest()).toBeNull();
  status = 403;
  await expect(store.latest()).rejects.toThrow(/403/);
  status = 200;
  await expect(store.latest()).rejects.toThrow(/ETag/);
  status = 412;
  await expect(store.commit(null, "cipher")).rejects.toThrow(/changed/);
  expect(probes).toBe(3);
  expect(headers.at(-1)?.get("if-none-match")).toBe("*");
  await expect(store.commit('"old"', "cipher")).rejects.toThrow(/changed/);
  expect(headers.at(-1)?.get("if-match")).toBe('"old"');
});

it("checks Drive identity, token expiry and incomplete or ambiguous listings", async () => {
  const root = { id: "root", appProperties: { next: "second" } };
  for (const scenario of ["wrong-account", "expired", "partial", "duplicate", "fork"]) {
    intercept(url => {
      if (scenario === "expired") return new Response("", { status: 401 });
      if (url.pathname.endsWith("/about"))
        return Response.json({ user: { permissionId: scenario === "wrong-account" ? "456" : "123" } });
      const prefix = url.searchParams.get("q")!.split("'")[1];
      const name = prefix + "000000000001";
      return Response.json({ incompleteSearch: scenario === "partial", files: [
        { ...root, id: "other", name: scenario === "fork" ? prefix + "000000000002" : name }, { ...root, name },
      ] });
    });
    await expect(drive().latest()).rejects.toThrow(/Drive|Google/);
  }
});

it("publishes to the reserved next ID and surfaces a Drive collision without overwriting", async () => {
  let uploaded = false;
  intercept((url, init) => {
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer test-bearer");
    if (url.pathname.endsWith("/about")) return Response.json({ user: { permissionId: "123" } });
    if (url.pathname.endsWith("/root")) return new Response("manifest");
    if (url.pathname.endsWith("/generateIds")) return Response.json({ ids: ["third"] });
    if (init.method === "POST") {
      const body = String(init.body);
      expect(body).toContain('"id":"next"');
      expect(body).toContain('"next":"third"');
      uploaded = true;
      return new Response("", { status: 409 });
    }
    if (!url.searchParams.has("pageToken")) return Response.json({ files: [], nextPageToken: "page2" });
    return Response.json({ files: [{ name: url.searchParams.get("q")!.split("'")[1] + "000000000001",
      id: "root", appProperties: { next: "next" } }] });
  });
  const store = drive();
  expect(await store.latest()).toEqual({ sha: "root", text: "manifest" });
  await expect(store.commit("root", "opaque")).rejects.toThrow(/changed/);
  expect(uploaded).toBe(true);
});

it("limits downloaded bytes independently of the content length header", async () => {
  await expect(bounded(new Response("x".repeat(maxFileBytes + 1)))).rejects.toThrow(/limit/);
});

it("does not publish a vault to an S3 clone that silently ignores conditions", async () => {
  const calls: string[] = [];
  intercept(url => { calls.push(url.pathname); return new Response(""); });
  await expect(s3(target, access, () => true).commit(null, "cipher")).rejects.toThrow(/ignored/);
  expect(calls).toHaveLength(2);
  expect(calls.every(path => path.includes("/checks/"))).toBe(true);
});

for (const kind of ["s3", "drive"]) {
  it("stops " + kind + " before the next request when permission is revoked mid-operation", async () => {
    const paths: string[] = [];
    intercept(url => {
      paths.push(url.pathname);
      allowed = false;
      return kind === "s3" ? new Response("") : Response.json({ user: { permissionId: "123" } });
    });
    const operation = kind === "s3" ? s3(target, access, () => true).commit(null, "cipher") : drive().latest();
    await expect(operation).rejects.toThrow(/Storage permission is missing/);
    expect(paths).toHaveLength(1);
    const origin = kind === "s3" ? "https://s3.example.test:9000/*" : "https://www.googleapis.com/*";
    expect(grants).toEqual([origin, origin]);
  });
}

it("stops before fetch if the vault locks during the permission check", async () => {
  let calls = 0;
  intercept(() => { calls++; return new Response(""); });
  await expect(request(target.url, {}, () => grants.length === 0)).rejects.toThrow(/session has ended/);
  expect(grants).toHaveLength(1);
  expect(calls).toBe(0);
});
