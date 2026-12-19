import assert from "node:assert/strict";
import { join } from "node:path";

export async function cloudFixture(ctx, panel, errors) {
  const objects = new Map(), drive = new Map();
  const state = { driveOffline: false };
  let etag, next = 0;
  const s3 = "https://objects.example.test";
  const google = "https://www.googleapis.com";
  const handler = async route => {
    const req = route.request(), url = new URL(req.url()), headers = req.headers();
    if (url.origin === "https://api.github.com") return route.fallback();
    if (url.origin === google && state.driveOffline) return route.fulfill({ status: 401 });
    const data = req.postData();
    try {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,POST", "access-control-allow-headers": "*"
      }});
      const outgoing = await req.allHeaders();
      assert.equal(outgoing.cookie, undefined);
      assert.equal(outgoing.referer, undefined);
      const payload = [req.url(), data, ...Object.values(outgoing)].join("\n");
      for (const marker of ["synthetic-test-secret", "demo-login", "synthetic-password", "demo.test", "synthetic passphrase for tests"])
        assert(!payload.includes(marker), "Unexpected plaintext in cloud request");
      if (url.origin === s3) {
        assert.match(url.pathname, /^\/bucket\/vault\/keyvault-v1\//);
        assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=demo\//);
        if (req.method() === "PUT") {
          if (objects.has(url.pathname) && url.pathname.includes("/checks/")) {
            assert(headers["if-none-match"] || headers["if-match"]);
            return route.fulfill({ status: 412 });
          }
          if (objects.has(url.pathname)) assert.equal(headers["if-match"], etag);
          else assert.equal(headers["if-none-match"], "*");
          objects.set(url.pathname, data);
          if (url.pathname.endsWith("/manifest.enc")) etag = '"' + (++next) + '"';
        }
        const body = objects.get(url.pathname);
        return route.fulfill({ status: body ? 200 : 404, body: body || "", headers: { etag: etag ?? '"empty"' } });
      }
      assert.equal(url.origin, google);
      assert.equal(headers.authorization, "Bearer synthetic-test-token");
      if (url.pathname === "/drive/v3/about") return route.fulfill({ json: { user: { permissionId: "123" } } });
      if (url.pathname.endsWith("generateIds")) {
        assert.equal(url.searchParams.get("space"), "appDataFolder");
        return route.fulfill({ json: { ids: ["reserved" + ++next] } });
      }
      if (url.pathname === "/drive/v3/files") {
        assert.equal(url.searchParams.get("spaces"), "appDataFolder");
        const prefix = url.searchParams.get("q").split("'")[1];
        const files = [...drive.values()].map(f => f.meta).filter(f => f.name.startsWith(prefix));
        return route.fulfill({ json: { files: files.reverse().slice(0, 2) } });
      }
      if (url.pathname === "/upload/drive/v3/files") {
        const lines = data.split("\r\n");
        const meta = JSON.parse(lines[3]);
        assert.deepEqual(meta.parents, ["appDataFolder"]);
        meta.id ??= "file" + ++next;
        if (drive.has(meta.id)) return route.fulfill({ status: 409 });
        drive.set(meta.id, { meta, body: lines.slice(7, -2).join("\r\n") });
        return route.fulfill({ json: { id: meta.id } });
      }
      return route.fulfill({ body: drive.get(url.pathname.split("/").pop()).body });
    } catch (err) { errors.push(err.message); await route.abort(); }
  };
  async function mount(ctx, panel) {
    await ctx.route("https://**/*", handler);
    await panel.evaluate(() => {
      const allowed = new Set();
      if (chrome.runtime.getManifest().oauth2) {
        let approved = false;
        chrome.identity.getAuthToken = async ({ interactive, scopes }) => {
          if (scopes.join() !== "https://www.googleapis.com/auth/drive.appdata") throw Error("Unexpected scope");
          if (interactive) approved = true;
          if (!approved) throw Error("Silent grant");
          return { token: "synthetic-test-token" };
        };
      }
      chrome.permissions.request = async grant => {
        for (const origin of grant.origins) {
          if (!["https://objects.example.test/*", "https://www.googleapis.com/*"].includes(origin)) throw Error("Wrong grant");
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
    if (name === "S3") {
      if (!reconnect) await target.getByLabel("Bucket URL", { exact: false }).fill(s3 + "/bucket/vault");
      await target.locator("#cloud-id").fill("demo");
      await target.locator("#cloud-secret").fill("synthetic-test-secret");
    } else if (await target.locator("#cloud-token").count()) {
      await target.locator("#cloud-token").fill("synthetic-test-token");
    }
    assert(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PANEL_SCREENSHOTS) await target.screenshot({
      path: join(process.env.PANEL_SCREENSHOTS, name + (reconnect ? "-renew" : "") + ".png"), fullPage: true
    });
  }


  return { state, objects, drive, access, mount };
}
