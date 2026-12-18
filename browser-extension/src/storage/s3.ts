import { hash } from "../utils/encryption";
import { bounded, request } from "./http";
import { InvalidVaultFile, StorageError, type Bucket, type ObjectStore, type S3Access } from "./types";

// Restrict paths to unreserved characters so the signed path and the URL the
// browser sends agree. Support path-style and virtual-hosted bucket URLs.
export function bucket(url: string, region: string): Bucket {
  const error = new StorageError("Use an HTTPS bucket URL with a plain path and a signing region. Remove query parameters and relative paths.");
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9._~-]+)*\/?$/i.test(url) ||
      url.split("/").some(p => p === "." || p === "..") || !/^[a-z0-9-]{1,64}$/.test(region)) throw error;
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw error; }
  return { kind: "s3", url: parsed.href.replace(/\/$/, ""), region };
}

const encoder = new TextEncoder();
async function hmac(key: Uint8Array<ArrayBuffer>, text: string) {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(text)));
}

// SigV4 for single-part GET/PUT, without query parameters. The browser adds Host.
export async function sign(url: URL, region: string, access: S3Access, date: Date, body?: string, base?: string) {
  if (!/^[A-Za-z0-9_.-]+$/.test(access.id) || !access.secret || /\s/.test(access.secret) ||
      (access.session && /\s/.test(access.session))) throw new StorageError("Check your S3 access key and secret.");
  const timestamp = date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = timestamp.slice(0, 8);
  const digest = await hash(body ?? "");
  const headers: Record<string, string> = { "x-amz-content-sha256": digest, "x-amz-date": timestamp };
  if (access.session) headers["x-amz-security-token"] = access.session;
  if (body !== undefined) {
    headers["content-type"] = "application/octet-stream";
    if (base) headers["if-match"] = base;
    else headers["if-none-match"] = "*";
  }
  const canonical: Record<string, string> = { ...headers, host: url.host };
  const names = Object.keys(canonical).sort();
  const signed = names.join(";");
  const message = [body === undefined ? "GET" : "PUT", url.pathname, "",
    names.map(name => name + ":" + canonical[name] + "\n").join(""), signed, digest].join("\n");
  const scope = [day, region, "s3", "aws4_request"];
  let key = encoder.encode("AWS4" + access.secret);
  for (const part of scope) key = await hmac(key, part);
  const signature = await hmac(key, ["AWS4-HMAC-SHA256", timestamp, scope.join("/"), await hash(message)].join("\n"));
  headers.authorization = "AWS4-HMAC-SHA256 Credential=" + access.id + "/" + scope.join("/") +
    ", SignedHeaders=" + signed + ", Signature=" + Array.from(signature, b => b.toString(16).padStart(2, "0")).join("");
  return headers;
}

export function s3(target: Bucket, access: S3Access, active: () => boolean): ObjectStore {
  const { url, region } = bucket(target.url, target.region);
  const manifest = "manifest.enc";
  async function send(path: string, body?: string, base?: string) {
    const endpoint = new URL(url + "/keyvault-v1/" + path);
    const headers = await sign(endpoint, region, access, new Date(), body, base);
    const response = await request(endpoint.href, { method: body === undefined ? "GET" : "PUT", headers, body }, active);
    if (response.status === 404 && body === undefined) return null;
    if (response.status === 403 && path.startsWith("checks/")) {
      throw new StorageError("S3 denied the conditional write test (403). Check GetObject and PutObject on keyvault-v1/checks/*. If the key is new, wait a moment and retry.", 403);
    }
    if (response.status !== 200) throw new StorageError("S3 request failed (" + response.status +
      "). Check bucket access, region, clock and conditional write support.", response.status);
    return response;
  }
  // Some compatible stores accept conditional headers but ignore them. Test
  // both negative cases on one disposable object before sending any vault data.
  let checked = false;
  async function checkConditions() {
    if (checked) return;
    const path = "checks/" + crypto.randomUUID();
    await send(path, "v1");
    for (const condition of [undefined, '"' + crypto.randomUUID() + '"']) {
      try {
        await send(path, "v1", condition);
      } catch (reason) {
        if (reason instanceof StorageError && reason.status === 412) continue;
        throw reason;
      }
      throw new StorageError("This S3 service ignored a conditional write. Choose a different location.");
    }
    checked = true;
  }
  function version(response: Response) {
    const etag = response.headers.get("etag");
    if (!etag || !/^"[!#-~]{1,256}"$/.test(etag)) throw new StorageError("S3 did not return a strong ETag. Sync stopped.");
    return etag;
  }
  return {
    prepareCreate: checkConditions,
    async latest() {
      const response = await send(manifest);
      return response && { sha: version(response), text: await bounded(response) };
    },
    async get(id) {
      const response = await send("objects/" + id);
      if (!response) throw new InvalidVaultFile("Missing S3 vault object.");
      return bounded(response);
    },
    async put(body) {
      const id = crypto.randomUUID();
      await send("objects/" + id, body);
      return id;
    },
    async commit(base, body) {
      if (base === null) await checkConditions();
      const response = await send(manifest, body, base ?? undefined);
      if (!response) throw new StorageError("S3 upload failed.");
      return version(response);
    },
  };
}
