// Disposable Chromium profile, synthetic keys and intercepted provider requests only.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const temp = await mkdtemp(join(tmpdir(), "kv-cloud-"));
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
  args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
ctx.setDefaultTimeout(9000);
const errors = [], objects = new Map(), drive = new Map();
ctx.on("weberror", err => errors.push(err.error().message));
let etag, next = 0;
const s3 = "https://objects.example.test";
const google = "https://www.googleapis.com";
await ctx.route("https://**/*", async route => {
  const req = route.request(), url = new URL(req.url()), headers = req.headers();
  const data = req.postData();
  try {
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: {
      "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,POST", "access-control-allow-headers": "*"
    }});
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
});

const panel = ctx.pages()[0];
try {
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
  const button = name => panel.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const visible = text => panel.getByText(text, { exact: true }).first().waitFor();
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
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
      if (!["https://objects.example.test/*", "https://www.googleapis.com/*"].includes(grant.origins[0])) throw Error("Wrong grant");
      allowed.add(grant.origins[0]);
      return true;
    };
    chrome.permissions.contains = async grant => allowed.has(grant.origins?.[0]);
  });
  const pass = "synthetic passphrase for tests";
  const backup = join(temp, "backup.json");
  async function setup() {
    await panel.getByRole("checkbox").check();
    await panel.locator("[name=password]").fill(pass);
    await panel.locator("[name=confirm]").fill(pass);
    await click("Encrypt local vault");
    await click("Use S3 or Google Drive");
  }
  async function download(name, file) {
    const promise = panel.waitForEvent("download");
    await click(name);
    await (await promise).saveAs(file);
  }
  async function access(name, reconnect = false) {
    await panel.locator("form").filter({ hasText: "Access settings are protected locally" }).waitFor();
    if (name === "S3") {
      if (!reconnect) await panel.getByLabel("Bucket URL", { exact: false }).fill(s3 + "/bucket/vault");
      await panel.locator("#cloud-id").fill("demo");
      await panel.locator("#cloud-secret").fill("synthetic-test-secret");
    } else if (await panel.locator("#cloud-token").count()) {
      await panel.locator("#cloud-token").fill("synthetic-test-token");
    }
    assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({
      path: join(process.env.PANEL_SCREENSHOTS, name + (reconnect ? "-renew" : "") + ".png"), fullPage: true
    });
  }

  for (const name of ["S3", "Google Drive"]) {
    const checkpoint = join(temp, name + ".json");
    const status = "Verified on " + name;
    await setup();
    if (name !== "S3") await click(name);
    await download("Download vault backup", backup);
    await access(name);
    await click("Create " + name + " vault");
    await click("New login");
    await panel.locator("#URL").fill("https://demo.test");
    await panel.locator("#username").fill("demo-login");
    await panel.locator("#password-input").fill("synthetic-password");
    await click("Add credential");
    await click("Sync");
    await visible(status);
    await download("Download checkpoint", checkpoint);
    await panel.getByText("Disconnect or update access").click();
    await click("Disconnect " + name);
    await access(name, true);
    await click("Reconnect " + name);
    await visible(status);
    const raw = JSON.stringify(await worker.evaluate(() => chrome.storage.local.get(null)));
    for (const text of [raw, JSON.stringify([...objects, ...drive])])
      for (const secret of ["synthetic-test-token", "synthetic-test-secret", "demo-login", "synthetic-password", "demo.test", pass])
        assert(!text.includes(secret));
    await click("Settings");
    await click("Log out");
    await panel.getByRole("alertdialog").getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
    await setup();
    if (name !== "S3") await click(name);
    await click("Restore");
    await panel.getByLabel("Vault backup", { exact: true }).setInputFiles(backup);
    await panel.getByLabel("Signed checkpoint (optional)").setInputFiles(checkpoint);
    await access(name);
    await click("Restore from " + name);
    await visible("demo-login");
    if (name === "S3") {
      const before = JSON.stringify([...objects]);
      await click("Sync");
      await click("Move to S3 or Google Drive");
      await click("Google Drive");
      await click("Download vault backup");
      await panel.getByLabel("Local vault passphrase", { exact: true }).fill(pass);
      await download("Confirm download", join(temp, "moved.json"));
      await access("Google Drive");
      await click("Move to Google Drive");
      await visible("Verified on Google Drive");
      await click("Vault");
      await visible("demo-login");
      assert.equal(JSON.stringify([...objects]), before);
      console.log("PASS primary storage switch left S3 unchanged");
    }
    await click("Settings");
    await click("Log out");
    await panel.getByRole("alertdialog").getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
    console.log("PASS", name, "create, automatic sync, checkpoint, disconnect, reconnect, logout and verified restore");
  }
  assert.deepEqual(errors, []);
} catch (error) {
  console.log(errors, await panel.locator("body").innerText());
  throw error;
} finally {
  await ctx.close();
  await rm(temp, { recursive: true, force: true });
}
