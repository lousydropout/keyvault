import assert from "node:assert/strict";
import { join } from "node:path";

export async function cloudFixture(ctx, panel, errors, { sameHost = false } = {}) {
  const objects = new Map(), secondary = new Map();
  const state = { secondaryOffline: false, manifests: 0 };
  const tags = new Map();
  const s3 = "https://objects.example.test/bucket/vault";
  const backupUrl = sameHost ? "https://objects.example.test/bucket/backup" : "https://secondary.example.test/bucket/vault";
  const third = "https://primary.example.test/bucket/vault";
  const stores = new Map([[s3, objects], [backupUrl, secondary], [third, new Map()]]);
  function credentials(location) {
    if (state.reader) return {
      kind: "s3", id: location === third ? "session-reader" : "reader", secret: "synthetic-test-secret-read",
      ...(location === third && { session: "synthetic-reader-session" }),
    };
    if (location === third && state.sessionRenewed)
      return { kind: "s3", id: "replacement", secret: "synthetic-test-secret-new", session: "synthetic-new-session" };
    const id = location === s3 ? "demo" : location === third ? "primary" : state.renewed ? "renewed" : "secondary";
    return { kind: "s3", id, secret: "synthetic-test-secret-" + id,
      ...(location === third && { session: "synthetic-session" }) };
  }
  const handler = async route => {
    const req = route.request(), url = new URL(req.url()), headers = req.headers();
    if (url.origin === "https://api.github.com") return route.fallback();
    const location = [...stores.keys()].find(prefix => url.href.startsWith(prefix + "/keyvault-v1/"));
    const data = req.postData();
    try {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,POST", "access-control-allow-headers": "*"
      }});
      const outgoing = await req.allHeaders();
      assert.equal(outgoing.cookie, undefined);
      assert.equal(outgoing.referer, undefined);
      const payload = [req.url(), data, ...Object.values(outgoing)].join("\n");
      for (const marker of ["synthetic-repo-token", "synthetic-recovery-reader", "synthetic-one-time", "synthetic-test-secret", "demo-login", "synthetic-password", "demo.test", "synthetic passphrase for tests"])
        assert(!payload.includes(marker), "Unexpected plaintext in cloud request");
      const store = stores.get(location);
      if (store) {
        if (location === third) {
          assert.equal(headers["x-amz-security-token"], credentials(location).session);
          if (!headers.authorization.includes("/us-east-1/s3/")) return route.fulfill({ status: 403 });
        } else assert.equal(headers["x-amz-security-token"], undefined);
        const etag = tags.get(location);
        assert(headers.authorization.startsWith("AWS4-HMAC-SHA256 Credential=" + credentials(location).id + "/"),
          "Wrong S3 access ID for this destination");
        if (location === backupUrl && state.secondaryOffline) return route.fulfill({ status: 401 });
        if (req.method() === "PUT") {
          if (store.has(url.pathname) && url.pathname.includes("/checks/")) {
            assert(headers["if-none-match"] || headers["if-match"]);
            return route.fulfill({ status: 412 });
          }
          if (store.has(url.pathname)) {
            assert(headers["if-match"]);
            if (headers["if-match"] !== etag) return route.fulfill({ status: 412 });
          } else assert.equal(headers["if-none-match"], "*");
          store.set(url.pathname, data);
          if (url.pathname.endsWith("/manifest.enc")) {
            tags.set(location, '"' + (++state.manifests) + '"');
            // The remote write is durable even if the client loses its reply.
            if (state.dropReply === location) {
              state.dropReply = undefined;
              return route.abort("connectionreset");
            }
          }
        }
        if (state.readBarrier && req.method() === "GET") await state.readBarrier;
        const body = store.get(url.pathname);
        return route.fulfill({ status: body ? 200 : 404, body: body || "", headers: { etag: tags.get(location) ?? '"empty"' } });
      }
      throw Error("Unexpected provider origin");
    } catch (err) { errors.push(err.message); await route.abort(); }
  };
  async function mount(ctx, panel) {
    const origins = [...new Set([...stores.keys()].map(url => new URL(url).origin))];
    await ctx.addCookies(origins.map(url => ({ name: "test_session", value: "synthetic-cookie", url })));
    await ctx.route("https://**/*", handler);
    await panel.evaluate(origins => {
      const allowed = new Set();
      chrome.permissions.request = async grant => {
        for (const origin of grant.origins) {
          if (!origins.includes(origin)) throw Error("Wrong grant");
          allowed.add(origin);
        }
        return true;
      };
      chrome.permissions.contains = async grant => allowed.has(grant.origins?.[0]);
    }, origins.map(origin => origin + "/*"));
  }
  await mount(ctx, panel);

  async function access(name, reconnect = false, target = panel) {
    await target.locator("form").filter({ hasText: "Access settings are protected locally" }).waitFor();
    const location = name === "S3" ? s3 : name === "Primary S3" ? third : backupUrl;
    const { id, secret, session } = credentials(location);
    if (session) await target.locator("#cloud-session").fill(session);
    if (!reconnect) await target.getByLabel("Bucket URL", { exact: false }).fill(location);
    await target.locator("#cloud-id").fill(id);
    await target.locator("#cloud-secret").fill(secret);
    assert(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PANEL_SCREENSHOTS) await target.screenshot({
      path: join(process.env.PANEL_SCREENSHOTS, name + (reconnect ? "-renew" : "") + ".png"), fullPage: true
    });
  }

  return { state, objects, secondary, stores, access, mount, backupUrl, credentials };
}
