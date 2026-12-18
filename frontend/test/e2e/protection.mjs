// Test the production Chrome extension in a temporary browser profile.
// No network, user vault, real password or real screen-lock action is used.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");

// Exercise the packaged worker without locking the test machine. Chrome can
// expose the optional idle API after the worker has already started.
const removed = [];
const events = {};
const listen = name => ({ addListener(callback) { events[name] = callback; } });
const chromeMock = {
  runtime: { getURL: path => "chrome-extension://test/" + path, onMessage: listen("message"), onConnect: listen("connect") },
  tabs: { onActivated: listen("activated") },
  windows: { onRemoved: listen("windowRemoved") },
  permissions: { onAdded: listen("added"), onRemoved: listen("removed") },
  storage: { onChanged: listen("changed"), local: { setAccessLevel() {} }, session: { remove(field) { removed.push(field); } } },
  sidePanel: { setPanelBehavior() {} },
};
runInNewContext(await readFile(join(dist, "background.js"), "utf8"), { chrome: chromeMock });
chromeMock.idle = { onStateChanged: listen("state") };
events.added({ permissions: ["idle"] });
events.state("active");
events.state("idle");
events.removed({ permissions: ["other"] });
assert.deepEqual(removed, []);
events.state("locked");
events.removed({ permissions: ["idle"] });
assert.deepEqual(removed, ["keyvaultScreenUnlock", "keyvaultScreenUnlock"]);

const directory = await mkdtemp(join(tmpdir(), "keyvault-protection-"));
const password = "synthetic browser test only";
let context, panel, worker, address;
async function start() {
  context = await chromium.launchPersistentContext(directory, {
    headless: true, channel: "chromium", deviceScaleFactor: 1,
    args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  context.setDefaultTimeout(12000);
  if (!address) {
    worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    address = "chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html";
  }
  panel = context.pages()[0];
  panel.on("pageerror", error => console.error(error.message));
  await panel.setViewportSize({ width: 360, height: 900 });
}
const btn = name => panel.getByRole("button", { name, exact: true });
const click = name => btn(name).click();
const text = name => panel.getByText(name, { exact: true }).first().waitFor();
const frequency = () => panel.getByLabel("Ask for passphrase");
const enter = () => panel.locator('[name="password"]').fill(password);
const confirm = () => panel.locator('[name="confirm"]').fill(password);
const unlock = async () => { await enter(); await click("Unlock"); await btn("Lock vault").waitFor(); };
async function snapshot(name) {
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({
    path: join(process.env.PANEL_SCREENSHOTS, name + ".png"), fullPage: true, animations: "disabled",
  });
}
async function settings() {
  await click("Settings");
  await btn("Log out").waitFor();
}
async function update(value) {
  await click("Change protection");
  await frequency().selectOption(value);
  await enter();
  await click("Save protection");
  await btn("Change protection").waitFor();
}
const header = () => panel.evaluate(async () => (await chrome.storage.local.get("localVaultV1")).localVaultV1);
try {
  await start();
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  assert.deepEqual(manifest.optional_permissions, ["idle"]);
  await worker.evaluate(() => chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([
    { id: 1, type: 0, timestamp: 1000, url: "https://studio.example", username: "alex@studio.example",
      password: "fictional password", description: "Demo", version: 1, isDeleted: false },
  ]) }));
  await panel.goto(address);
  assert.equal(await frequency().inputValue(), "idle");
  await snapshot("protect");
  await click("No passphrase");
  await snapshot("device");
  await click("Continue without passphrase");
  assert.equal(await header(), undefined);
  await panel.getByRole("checkbox").check();
  await click("Continue without passphrase");
  await text("alex@studio.example");
  assert.equal(await btn("Lock vault").count(), 0);
  assert.equal((await header()).version, 2);
  assert.equal((await header()).password, undefined);
  assert.equal((await header()).recovery, undefined);
  assert(!JSON.stringify(await panel.evaluate(() => chrome.storage.local.get(null))).includes("fictional password"));
  await context.close();
  await start();
  await panel.goto(address);
  await text("alex@studio.example");
  console.log("PASS explicit no-passphrase setup, encrypted migration and browser restart");
  await settings();
  await click("Add passphrase");
  await frequency().waitFor();
  await frequency().selectOption("hour");
  await enter();
  await confirm();
  await panel.getByRole("checkbox").check();
  await click("Save protection");
  await btn("Change protection").waitFor();
  await text("Browser protection updated.");
  await text("Passphrase · Hourly");
  const firstHeader = await header();
  await click("Rotate recovery code");
  await enter();
  await click("Save new recovery code");
  assert.equal((await header()).recovery, firstHeader.recovery);
  await panel.getByRole("checkbox", { name: "I saved my recovery code" }).check();
  await click("Save new recovery code");
  await btn("Rotate recovery code").waitFor();
  const protectedHeader = await header();
  assert.notEqual(protectedHeader.recovery, firstHeader.recovery);
  console.log("PASS explicit recovery rotation requires saved-code acknowledgement");
  assert.equal(protectedHeader.version, 1);
  assert.equal(protectedHeader.frequency, "hour");
  await snapshot("hourly");
  await context.close();
  await start();
  await panel.goto(address);
  await text("alex@studio.example");
  await panel.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 3_600_001;
    window.dispatchEvent(new Event("focus"));
  });
  await text("Unlock Keyvault");
  await panel.reload();
  await text("Unlock Keyvault");
  await unlock();
  await settings();
  await update("month");
  assert.equal((await header()).recovery, protectedHeader.recovery);
  await panel.reload();
  await text("Passphrase · Monthly (30 days)");
  const another = await context.newPage();
  await another.goto(address);
  await another.getByRole("button", { name: "Lock vault" }).waitFor();
  // Hold the storage lock so the locking panel is destroyed before its
  // IndexedDB cleanup can run. A reload must still require authentication.
  await another.evaluate(() => new Promise(acquired => {
    navigator.locks.request("keyvault:local-vault", () => {
      acquired();
      return new Promise(() => {});
    });
  }));
  await click("Lock vault");
  await another.getByText("Unlock Keyvault").waitFor();
  await panel.reload();
  await another.close();
  await text("Unlock Keyvault");
  await unlock();
  console.log("PASS timed unlock across restarts, expiry on wake, multi-panel lock and recovery continuity");
  await settings();
  await update("browser");
  await panel.reload();
  await text("Passphrase · After browser restart");
  await context.close();
  await start();
  await panel.goto(address);
  await text("Unlock Keyvault");
  await unlock();
  await settings();
  await click("Change protection");
  await frequency().selectOption("screen");
  await enter();
  await panel.evaluate(() => { chrome.permissions.request = async () => false; });
  await click("Save protection");
  await text("Allow computer lock detection or choose a different interval.");
  assert.equal((await header()).frequency, "browser");
  await panel.evaluate(() => {
    chrome.permissions.request = async () => true;
    chrome.permissions.contains = async () => true;
  });
  await click("Save protection");
  await btn("Change protection").waitFor();
  assert.equal((await header()).frequency, "screen");
  await panel.evaluate(() => chrome.storage.session.remove("keyvaultScreenUnlock"));
  await text("Unlock Keyvault");
  await panel.reload();
  await unlock();
  await settings();
  await text("Passphrase · After 5 minutes of inactivity");
  console.log("PASS browser restart, denied permission, simulated lock signal and permission revocation");
  await click("Change protection");
  await click("No passphrase");
  await panel.getByRole("checkbox").check();
  await panel.locator('[name="password"]').fill("incorrect");
  await click("Remove passphrase");
  await panel.getByText(/Could not save protection/).waitFor();
  assert.equal((await header()).version, 1);
  await enter();
  await click("Remove passphrase");
  await btn("Add passphrase").waitFor();
  await panel.reload();
  await btn("Add passphrase").waitFor();
  await click("Vault");
  await text("alex@studio.example");
  await settings();
  await click("Log out");
  await panel.getByRole("alertdialog").getByRole("checkbox").check();
  await click("Log out and clear local vault");
  await text("Protect this browser");
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get(null)), {});
  assert.deepEqual(await panel.evaluate(() => chrome.storage.session.get(null)), {});
  const keys = await panel.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open("keyvault-browser-keys");
    open.onsuccess = () => {
      const tx = open.result.transaction("keys");
      const count = tx.objectStore("keys").count();
      tx.oncomplete = () => resolve(count.result);
    };
  }));
  assert.equal(keys, 0);
  console.log("PASS authenticated removal keeps logins, logout clears remembered keys and vault");
} finally {
  await context?.close();
  await rm(directory, { recursive: true, force: true, maxRetries: 3 });
}
