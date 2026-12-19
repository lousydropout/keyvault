import assert from "node:assert/strict";
import { join } from "node:path";

export async function cloudFixture(ctx, panel, errors) {
  const objects = new Map(), secondary = new Map();
  const state = { secondaryOffline: false };
  const tags = new Map();
  let next = 0;
  const s3 = "https://objects.example.test";
  const other = "https://secondary.example.test";
  const handler = async route => {
    const req = route.request(), url = new URL(req.url()), headers = req.headers();
    if (url.origin === "https://api.github.com") return route.fallback();
    if (url.origin === other && state.secondaryOffline) return route.fulfill({ status: 401 });
    const data = req.postData();
    try {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,POST", "access-control-allow-headers": "*"
      }});
      const outgoing = await req.allHeaders();
      assert.equal(outgoing.cookie, undefined);
      assert.equal(outgoing.referer, undefined);
      const payload = [req.url(), data, ...Object.values(outgoing)].join("\n");
      for (const marker of ["synthetic-repo-token", "synthetic-one-time", "synthetic-test-secret", "demo-login", "synthetic-password", "demo.test", "synthetic passphrase for tests"])
        assert(!payload.includes(marker), "Unexpected plaintext in cloud request");
      if (url.origin === s3 || url.origin === other) {
        const store = url.origin === s3 ? objects : secondary;
        const etag = tags.get(url.origin);
        assert.match(url.pathname, /^\/bucket\/vault\/keyvault-v1\//);
        assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=demo\//);
        if (req.method() === "PUT") {
          if (store.has(url.pathname) && url.pathname.includes("/checks/")) {
            assert(headers["if-none-match"] || headers["if-match"]);
            return route.fulfill({ status: 412 });
          }
          if (store.has(url.pathname)) assert.equal(headers["if-match"], etag);
          else assert.equal(headers["if-none-match"], "*");
          store.set(url.pathname, data);
          if (url.pathname.endsWith("/manifest.enc")) {
            tags.set(url.origin, '"' + (++next) + '"');
            // The remote write is durable even if the client loses its reply.
            if (url.origin === other && state.dropSecondaryReply) {
              state.dropSecondaryReply = false;
              return route.abort("connectionreset");
            }
          }
        }
        if (state.readBarrier && req.method() === "GET") await state.readBarrier;
        const body = store.get(url.pathname);
        return route.fulfill({ status: body ? 200 : 404, body: body || "", headers: { etag: tags.get(url.origin) ?? '"empty"' } });
      }
      throw Error("Unexpected provider origin");
    } catch (err) { errors.push(err.message); await route.abort(); }
  };
  async function mount(ctx, panel) {
    await ctx.addCookies([s3, other].map(url => ({ name: "test_session", value: "synthetic-cookie", url })));
    await ctx.route("https://**/*", handler);
    await panel.evaluate(() => {
      const allowed = new Set();
      chrome.permissions.request = async grant => {
        for (const origin of grant.origins) {
          if (!["https://objects.example.test/*", "https://secondary.example.test/*"].includes(origin)) throw Error("Wrong grant");
          allowed.add(origin);
        }
        return true;
      };
      chrome.permissions.contains = async grant => allowed.has(grant.origins?.[0]);
    });
  }
  await mount(ctx, panel);

  async function access(name, reconnect = false, target = panel) {
    await target.locator("form").filter({ hasText: "Access settings are protected locally" }).waitFor();
    const host = name === "S3" ? s3 : other;
    if (!reconnect) await target.getByLabel("Bucket URL", { exact: false }).fill(host + "/bucket/vault");
    await target.locator("#cloud-id").fill("demo");
    await target.locator("#cloud-secret").fill("synthetic-test-secret");
    assert(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PANEL_SCREENSHOTS) await target.screenshot({
      path: join(process.env.PANEL_SCREENSHOTS, name + (reconnect ? "-renew" : "") + ".png"), fullPage: true
    });
  }


  return { state, objects, secondary, access, mount };
}
