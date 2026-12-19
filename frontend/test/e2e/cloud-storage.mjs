import { checkItems, createItems, markers } from "./cloud-items.mjs";
import { cloudContacts } from "./contact-scenarios.mjs";
import { expandLogin } from "./login-card.mjs";
import { cloudFixture } from "./cloud-fixture.mjs";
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
const errors = [];
ctx.on("weberror", err => errors.push(err.error().message));

const panel = ctx.pages()[0];
try {
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
  const button = name => panel.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const visible = text => panel.getByText(text, { exact: true }).first().waitFor();
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const { access, objects, drive } = await cloudFixture(ctx, panel, errors);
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
    const profile = { panel, button, click, visible };
    await createItems(profile);
    const contacts = await cloudContacts({ panel, button, click, visible }, name);
    await click("Sync");
    await visible(status);
    await click("Restore on another device");
    await download("Download checkpoint", checkpoint);
    await panel.getByText("Disconnect or update access").click();
    await click("Disconnect " + name);
    await access(name, true);
    await click("Reconnect " + name);
    await visible(status);
    const raw = JSON.stringify(await worker.evaluate(() => chrome.storage.local.get(null)));
    for (const text of [raw, JSON.stringify([...objects, ...drive])])
      for (const secret of ["synthetic-test-token", "synthetic-test-secret", "demo-login", "synthetic-password", "demo.test", pass, ...contacts.markers, ...markers])
        assert(!text.includes(secret));
    await click("Settings");
    await click("Log out");
    await click("Review logout");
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
    await expandLogin(panel);
    await visible("demo-login");
    if (process.env.PANEL_SCREENSHOTS) {
      await panel.screenshot({
        path: join(process.env.PANEL_SCREENSHOTS, name === "S3" ? "primary-s3.png" : "primary-drive.png"),
        fullPage: true, animations: "disabled"
      });
    }
    await contacts.restored();
    await checkItems(profile, name === "Google Drive");
    if (name === "S3") {
      const before = JSON.stringify([...objects]);
      await click("Sync");
      await click("Change primary storage");
      await click("Move to S3 or Google Drive");
      await click("Google Drive");
      await click("Download vault backup");
      await panel.getByLabel("Local vault passphrase", { exact: true }).fill(pass);
      await download("Confirm download", join(temp, "moved.json"));
      await access("Google Drive");
      await click("Move to Google Drive");
      await visible("Verified on Google Drive");
      await click("Vault");
      await expandLogin(panel);
      await visible("demo-login");
      await checkItems(profile);
      assert.equal(JSON.stringify([...objects]), before);
      console.log("PASS primary storage switch left S3 unchanged");
    }
    await click("Settings");
    await click("Log out");
    await click("Review logout");
    await panel.getByRole("alertdialog").getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
    console.log("PASS", name, "create, automatic sync, checkpoint, disconnect, reconnect, logout and verified restore");
  }
  assert.deepEqual(errors, []);
} catch (error) {
  console.log(errors);
  throw error;
} finally {
  await ctx.close();
  await rm(temp, { recursive: true, force: true });
}
