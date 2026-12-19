import { checkDashboardLoad } from "./dashboard-load.mjs";
import { expandLogin } from "./login-card.mjs";
// Test the production Chrome extension in a temporary browser profile.
// No network, user vault, real password or real screen-lock action is used.
import assert from "node:assert/strict";
import { extensionProfile } from "./extension-profile.mjs";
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
let context, panel, address;
let errors = 0;
async function start() {
  const { ctx, extensionId } = await extensionProfile(directory);
  context = ctx;
  context.on("weberror", () => { errors++; });
  const next = "chrome-extension://" + extensionId + "/side_panel/index.html";
  if (address) assert.equal(next, address);
  address = next;
  panel = context.pages()[0];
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
async function rejectUnlock(suffix) {
  const lockedHeader = await header();
  await panel.locator('[name="password"]').fill(password + suffix);
  await click("Unlock");
  await text("Could not open this vault. Check your passphrase or recovery code and the stored data.");
  assert.deepEqual(await header(), lockedHeader);
  assert.equal(await panel.getByText("alex@studio.example").count(), 0);
  assert.equal(await btn("Lock vault").count(), 0);
}
// Hold the storage lock until the fixture page closes.
async function holdVaultLock(page) {
  await page.evaluate(() => new Promise(acquired => {
    navigator.locks.request("keyvault:local-vault", () => {
      acquired();
      return new Promise(() => {});
    });
  }));
}
async function waitForQueuedWriter(page) {
  await page.waitForFunction(async () =>
    (await navigator.locks.query()).pending.some(item => item.name === "keyvault:local-vault"));
}
async function update(value) {
  await click("Change protection");
  await frequency().selectOption(value);
  await enter();
  await click("Save protection");
  await btn("Change protection").waitFor();
}
const header = () => panel.evaluate(async () => (await chrome.storage.local.get("localVaultV1")).localVaultV1);

// Exercise the shipped isolated world with a synthetic site. The test debugger
// only selects a context, and the reads themselves use that context's APIs.
async function checkCredentialBoundary() {
  const site = await context.newPage();
  const devtools = await context.newCDPSession(site);
  const worlds = new Set();
  devtools.on("Runtime.executionContextCreated", ({ context }) => {
    if (context.auxData?.type === "isolated") worlds.add(context.id);
  });
  devtools.on("Runtime.executionContextsCleared", () => worlds.clear());
  await devtools.send("Runtime.enable");
  await site.route("https://**/*", route => route.fulfill({
    contentType: "text/html",
    body: '<form><input autocomplete="username"><input type="password"></form>',
  }));
  await site.goto("https://studio.example/login");
  await site.bringToFront();
  await btn("Fill").waitFor();
  await panel.evaluate(() => chrome.storage.session.set({ boundaryTest: "session-only" }));
  const id = new URL(address).host;
  assert.equal(await site.evaluate(() => localStorage.getItem("pendingCreds")), null);
  assert.equal(await site.evaluate(() => typeof window.chrome?.storage), "undefined");
  let checked = false;
  for (const contextId of worlds) {
    const evaluate = async expression => {
      const { result, exceptionDetails } = await devtools.send("Runtime.evaluate", {
        expression, contextId, awaitPromise: true, returnByValue: true,
      });
      assert(!exceptionDetails, "Could not check the isolated context");
      return result.value;
    };
    if (await evaluate("globalThis.chrome?.runtime?.id") !== id) continue;
    for (const area of ["local", "session"]) {
      const denied = await evaluate(`(async () => {
        const area = chrome.storage?.${area};
        if (!area) return true;
        try { await area.get(null); return false; }
        catch (error) { return /access|permission/i.test(error.message); }
      })()`);
      assert(denied, "Content script could read " + area + " storage");
    }
    checked = true;
  }
  assert(checked, "Keyvault's content script was not inspected");
  await panel.evaluate(() => chrome.storage.session.remove("boundaryTest"));
  const input = site.locator('[type="password"]');
  assert.equal(await input.inputValue(), "");
  await btn("Fill").evaluate(button => button.click());
  await site.waitForFunction(() => document.querySelector('[type="password"]').value !== "");
  assert.equal(await input.inputValue(), "fictional password");
  for (const fields of [
    '<input type="text" name="password">',
    '<input type="password" autocomplete="new-password">',
    '<input type="password" hidden>',
    '<input type="password" disabled>',
    '<input type="password"><input type="password">',
    '<form action="http://studio.example"><input type="password"></form>',
  ]) {
    await site.evaluate(html => { document.body.innerHTML = html; }, fields);
    await btn("Fill").evaluate(button => button.click());
    await panel.getByText(/Could not identify a sign-in field/).waitFor();
    assert(await site.locator("input").evaluateAll(inputs => inputs.every(input => !input.value)));
  }
  await site.evaluate(() => {
    document.body.innerHTML = '<form><input autocomplete="username"></form><form><input type="password"></form>';
  });
  await btn("Fill").evaluate(button => button.click());
  await site.waitForFunction(() => document.querySelector('[type="password"]').value !== "");
  assert.equal(await site.locator("[autocomplete=username]").inputValue(), "");
  await site.goto("https://other.studio.example/login");
  await btn("Fill").waitFor({ state: "hidden" });
  assert.equal(await input.inputValue(), "");
  await site.goto("https://studio.example/login");
  await btn("Fill").waitFor();
  // Pause the active-site response to reproduce a lock during a fill.
  await btn("Fill").evaluate(async button => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    let arrived;
    const waiting = new Promise(resolve => { arrived = resolve; });
    const hold = new Promise(resolve => { window.releaseOrigin = resolve; });
    window.fillRequests = 0;
    chrome.tabs.sendMessage = async (tab, message, options) => {
      if (message.action === "fillCredentials") window.fillRequests++;
      const reply = await send(tab, message, options);
      if (message.action === "readOrigin") { arrived(); await hold; }
      return reply;
    };
    button.click();
    await waiting;
  });
  await btn("Lock vault").evaluate(button => button.click());
  await text("Unlock Keyvault");
  await panel.evaluate(() => window.releaseOrigin());
  assert.equal(await panel.evaluate(() => window.fillRequests), 0);
  assert.equal(await input.inputValue(), "");
  await site.close();
  await panel.reload();
  await rejectUnlock("!");
  await unlock();
  console.log("PASS A05 wrong passphrase keeps migrated vault closed and permits retry");
  console.log("PASS page and content-script storage isolation, exact-origin fill and cancellation on lock");
}
try {
  await start();
  await panel.goto(new URL("/manifest.json", address).href);
  const manifest = await panel.evaluate(() => chrome.runtime.getManifest());
  assert.deepEqual(manifest.optional_permissions, ["idle", "favicon"]);
  await panel.evaluate(() => chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([
    { id: 1, type: 0, timestamp: 1000, url: "https://studio.example", username: "alex@studio.example",
      password: "fictional password", description: "Demo", version: 1, isDeleted: false },
  ]) }));
  await panel.goto(address);
  assert.equal(await frequency().inputValue(), "idle");
  await checkDashboardLoad(panel, false);
  await snapshot("protect");
  // Stub writes so a synthetic recovery code cannot replace the user's clipboard.
  await panel.evaluate(() => {
    window.copies = [];
    navigator.clipboard.writeText = async value => { window.copies.push(value); };
  });
  const recovery = panel.locator("section code");
  assert.equal(await recovery.count(), 0);
  await click("Show recovery code");
  const shown = await recovery.innerText();
  await click("Hide recovery code");
  assert.equal(await recovery.count(), 0);
  assert.equal(await panel.evaluate(() => window.copies.length), 0);
  await click("Copy recovery code");
  assert(await panel.evaluate(value => window.copies.length === 1 && window.copies[0] === value, shown));
  console.log("PASS A03 recovery code hidden by default and copied only on request");
  // A03: use actual browser constraint validation, including the saved-code gate.
  const acknowledgement = panel.getByRole("checkbox", { name: "I saved my recovery code" });
  await enter();
  await confirm();
  await click("Encrypt local vault");
  assert(await acknowledgement.evaluate(input => input.validity.valueMissing));
  assert.equal(await header(), undefined);
  await acknowledgement.check();
  await panel.locator('[name="password"]').fill("short");
  await click("Encrypt local vault");
  assert(await panel.locator('[name="password"]').evaluate(input => input.validity.tooShort));
  assert.equal(await header(), undefined);
  await enter();
  await panel.locator('[name="confirm"]').fill(password + "!");
  await click("Encrypt local vault");
  await text("Passphrases do not match.");
  assert.equal(await header(), undefined);
  await panel.reload();
  console.log("PASS A03 missing recovery acknowledgement, short and mismatched passphrases leave migration pending");
  await click("No passphrase");
  await snapshot("device");
  await click("Continue without passphrase");
  assert.equal(await header(), undefined);
  await panel.getByRole("checkbox").check();
  await click("Continue without passphrase");
  await expandLogin(panel);
  await text("alex@studio.example");
  await checkDashboardLoad(panel, true);
  assert.equal(await btn("Lock vault").count(), 0);
  assert.equal((await header()).version, 2);
  assert.equal((await header()).password, undefined);
  assert.equal((await header()).recovery, undefined);
  assert(!JSON.stringify(await panel.evaluate(() => chrome.storage.local.get(null))).includes("fictional password"));
  await context.close();
  await start();
  await panel.goto(address);
  await expandLogin(panel);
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
  await panel.setViewportSize({ width: 320, height: 410 });
  await btn("Change protection").press("Enter");
  await frequency().waitFor();
  const notice = () => panel.getByText("Browser protection updated.", { exact: true });
  assert.equal(await notice().count(), 0, "Previous success overlaps a new protection edit");
  await frequency().selectOption("screen");
  await enter();
  await panel.evaluate(() => {
    const request = chrome.permissions.request;
    chrome.permissions.request = async () => {
      chrome.permissions.request = request;
      return false;
    };
  });
  await btn("Save protection").press("Enter");
  await text("Allow computer lock detection or choose a different interval.");
  assert.equal(await notice().count(), 0);
  await panel.keyboard.press("Tab");
  assert(await btn("Cancel").evaluate(button => button === document.activeElement), "Tab should focus Cancel after denial");
  for (const name of ["Save protection", "Cancel"]) {
    assert(await btn(name).evaluate(button => {
      const rect = button.getBoundingClientRect();
      const margin = button === document.activeElement ? 4 : 0;
      const nav = document.querySelector('nav[aria-label="Main"]').getBoundingClientRect();
      return rect.top - margin >= nav.bottom && rect.bottom + margin <= innerHeight &&
        rect.left - margin >= 0 && rect.right + margin <= innerWidth;
    }), name + " and its focus ring should fit after denial");
  }
  await panel.keyboard.press("Enter");
  await text("Passphrase · Hourly");
  assert.deepEqual(await header(), firstHeader);
  await panel.setViewportSize({ width: 360, height: 900 });
  console.log("PASS A08 new protection edit clears the last success before permission denial");
  await click("Change protection");
  await click("No passphrase");
  await panel.getByRole("checkbox").check();
  await enter();
  await click("Cancel");
  await text("Passphrase · Hourly");
  assert.deepEqual(await header(), firstHeader);
  await click("Change protection");
  await click("No passphrase");
  assert.equal(await panel.getByRole("checkbox").isChecked(), false);
  assert.equal(await panel.locator('[name="password"]').inputValue(), "");
  await click("Cancel");
  console.log("PASS A06 cancelled removal preserves protection and discards the draft");
  await click("Change protection");
  await click("No passphrase");
  await panel.getByRole("checkbox").check();
  await enter();
  await panel.close();
  panel = await context.newPage();
  await panel.setViewportSize({ width: 360, height: 900 });
  await panel.goto(address);
  await settings();
  await text("Passphrase · Hourly");
  assert.deepEqual(await header(), firstHeader);
  await click("Change protection");
  await click("No passphrase");
  assert.equal(await panel.getByRole("checkbox").isChecked(), false);
  assert.equal(await panel.locator('[name="password"]').inputValue(), "");
  await click("Cancel");
  console.log("PASS A06 closing the panel abandoned the removal draft and retained hourly protection");

  // Close after confirmation but before the queued protection writer acquires
  // its lock. No write has yet been handed to browser storage.
  await click("Change protection");
  await frequency().selectOption("week");
  await enter();
  await holdVaultLock(panel);
  await click("Save protection");
  await waitForQueuedWriter(panel);
  await panel.close();
  panel = await context.newPage();
  await panel.goto(address);
  await settings();
  await text("Passphrase · Hourly");
  assert.deepEqual(await header(), firstHeader);
  console.log("PASS A06 closing during a queued save preserved the previous policy and header");

  await click("Rotate recovery code");
  await click("Show recovery code");
  const replacement = panel.locator("section code");
  const abandoned = await replacement.innerText();
  await enter();
  await panel.getByRole("checkbox", { name: "I saved my recovery code" }).check();
  await click("Cancel");
  await btn("Rotate recovery code").waitFor();
  assert.deepEqual(await header(), firstHeader);
  assert.equal(await replacement.count(), 0);
  await click("Rotate recovery code");
  await click("Show recovery code");
  assert(abandoned && (await replacement.innerText()) !== abandoned, "Expected a fresh recovery code");
  assert.equal(await panel.locator('[name="password"]').inputValue(), "");
  await click("Cancel");
  console.log("PASS A09 cancelled rotation preserves the previous header and regenerates the next code");
  await click("Rotate recovery code");
  await enter();
  await click("Save new recovery code");
  assert.equal((await header()).recovery, firstHeader.recovery);
  const peer = await context.newPage();
  await peer.goto(address);
  await peer.getByRole("button", { name: "Rotate recovery code" }).click();
  await peer.locator("[name=password]").fill(password);
  await peer.getByRole("button", { name: "Show recovery code" }).click();
  await peer.locator("section code").waitFor();
  await panel.getByRole("checkbox", { name: "I saved my recovery code" }).check();
  await click("Save new recovery code");
  await btn("Rotate recovery code").waitFor();
  await peer.getByText("Unlock Keyvault").waitFor();
  assert.equal(await peer.locator("section code").count(), 0);
  assert.equal(await peer.locator("[name=password]").inputValue(), "");
  await peer.close();
  await panel.bringToFront();
  console.log("PASS A09 rotation cleared another panel's passphrase and recovery draft");
  const protectedHeader = await header();
  assert.notEqual(protectedHeader.recovery, firstHeader.recovery);
  console.log("PASS explicit recovery rotation requires saved-code acknowledgement");
  assert.equal(protectedHeader.version, 1);
  assert.equal(protectedHeader.frequency, "hour");
  await snapshot("hourly");
  await context.close();
  await start();
  await panel.goto(address);
  await expandLogin(panel);
  await text("alex@studio.example");
  await click("Edit login");
  await panel.locator("#password-input").fill("discard this unsaved draft");
  await click("Lock vault");
  await text("Unlock Keyvault");
  assert.equal(await panel.locator("#password-input").count(), 0);
  await unlock();
  // The panel resumes the editor from its saved revision, never the draft.
  assert.equal(await panel.locator("#password-input").inputValue(), "fictional password");
  await click("Cancel");
  await expandLogin(panel);
  console.log("PASS A10 locking during edit discarded the draft and kept the saved login");
  await checkCredentialBoundary();
  // Interrupt expiry cleanup with a reload. The new document must enforce
  // the hourly deadline even if the old document never finished cleanup.
  const blocker = await context.newPage();
  await blocker.goto(new URL("/manifest.json", address).href);
  await holdVaultLock(blocker);
  // A document-local Date.now override disappears on reload. Keep the
  // post-wake time in effect for every document in this browser context.
  const wakeTime = await panel.evaluate(() => Date.now() + 3_600_001);
  await panel.clock.setFixedTime(new Date(wakeTime));
  await panel.evaluate(() => window.dispatchEvent(new Event("focus")));
  await text("Unlock Keyvault");
  await waitForQueuedWriter(blocker);
  await panel.reload();
  await blocker.close();
  assert.equal(await panel.evaluate(() => Date.now()), wakeTime);
  await text("Unlock Keyvault");
  for (const suffix of ["-one", "-two"]) {
    await rejectUnlock(suffix);
    await panel.reload();
    await text("Unlock Keyvault");
  }
  // Return to the real clock before creating another timed grant.
  await context.close();
  await start();
  await panel.goto(address);
  await text("Unlock Keyvault");
  await unlock();
  console.log("PASS A05 repeated failed unlocks after simulated wake stay locked across reloads");
  // Restart with the same profile and advance only the test document's clock.
  // A near-deadline interaction must not extend an absolute grant.
  for (const [choice, days] of [["day", 1], ["week", 7], ["month", 30]]) {
    await settings();
    await update(choice);
    const grant = await panel.evaluate(async () => (await chrome.storage.local.get("keyvaultTimedAccess")).keyvaultTimedAccess);
    const deadline = Number(grant.split("/").at(-1)) + days * 86_400_000;
    await context.close();
    await start();
    await panel.goto(address);
    await btn("Lock vault").waitFor();
    await panel.evaluate(end => {
      Date.now = () => end - 60_000;
      window.dispatchEvent(new Event("keydown"));
    }, deadline);
    await click("Vault");
    await expandLogin(panel);
    await text("alex@studio.example");
    assert.equal(await panel.evaluate(async () => (await chrome.storage.local.get("keyvaultTimedAccess")).keyvaultTimedAccess), grant);
    await panel.evaluate(end => {
      Date.now = () => end;
      window.dispatchEvent(new Event("focus"));
    }, deadline);
    await text("Unlock Keyvault");
    await panel.evaluate(() => navigator.locks.request("keyvault:local-vault", () => {}));
    await panel.reload();
    await text("Unlock Keyvault");
    await unlock();
    console.log("PASS A07", choice, "resumed across restart and expired exactly on simulated wake");
  }
  await settings();
  assert.equal((await header()).recovery, protectedHeader.recovery);
  await panel.reload();
  await text("Passphrase · Monthly (30 days)");
  const another = await context.newPage();
  await another.goto(address);
  await another.getByRole("button", { name: "Lock vault" }).waitFor();
  // Hold the storage lock so the locking panel is destroyed before its
  // IndexedDB cleanup can run. A reload must still require authentication.
  await holdVaultLock(another);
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
  await panel.evaluate(() => {
    window.requestPermission = chrome.permissions.request.bind(chrome.permissions);
    chrome.permissions.request = async () => false;
  });
  await click("Save protection");
  await text("Allow computer lock detection or choose a different interval.");
  assert.equal((await header()).frequency, "browser");
  await panel.evaluate(() => {
    chrome.permissions.request = window.requestPermission;
  });
  await click("Save protection");
  await btn("Change protection").waitFor();
  assert.equal((await header()).frequency, "screen");
  // Session grants can survive closing the panel, but never a browser restart.
  const screenAccess = () => panel.evaluate(async () =>
    !!(await chrome.storage.session.get("keyvaultScreenUnlock")).keyvaultScreenUnlock);
  assert(await screenAccess());
  await context.close();
  await start();
  await panel.goto(address);
  await text("Unlock Keyvault");
  assert.equal(await screenAccess(), false);
  const stillGranted = await panel.evaluate(() => chrome.permissions.contains({ permissions: ["idle"] }));
  await unlock();
  await settings();
  // Reloading an unpacked extension via CDP can also drop the optional
  // permission. In that case unlocking must fall back to idle protection.
  assert.equal(await screenAccess(), stillGranted);
  assert.equal((await header()).frequency, stillGranted ? "screen" : "idle");
  if (!stillGranted) {
    await text("Passphrase · After 5 minutes of inactivity");
    await update("screen");
  }
  assert(await screenAccess());
  console.log("PASS A08 restart removed screen access, idle permission", stillGranted ? "retained" : "lost and re-granted");
  // Exercise the real permissions.onRemoved listener and lock every open panel.
  const second = await context.newPage();
  await second.goto(address);
  await second.getByRole("button", { name: "Lock vault" }).waitFor();
  assert.deepEqual(await panel.evaluate(async () => {
    const grant = { permissions: ["idle"] };
    return [await chrome.permissions.contains(grant), await chrome.permissions.remove(grant),
      await chrome.permissions.contains(grant)];
  }), [true, true, false]);
  await second.getByText("Unlock Keyvault").waitFor();
  await second.close();
  assert.deepEqual(await panel.evaluate(() => chrome.storage.session.get("keyvaultScreenUnlock")), {});
  await text("Unlock Keyvault");
  await panel.reload();
  await unlock();
  await settings();
  await text("Passphrase · After 5 minutes of inactivity");
  console.log("PASS browser restart, simulated denial and real idle permission removal locking both panels");
  // Advance wall time while the five-minute callback is still pending.
  for (const event of ["focus", "pointerdown"]) {
    await panel.evaluate(() => {
      const start = Date.now();
      Date.now = () => start + 240_000;
      window.dispatchEvent(new Event("keydown"));
      Date.now = () => start + 300_000;
      window.dispatchEvent(new Event("focus"));
    });
    await btn("Lock vault").waitFor();
    await panel.evaluate(event => {
      const end = Date.now() + 240_000;
      Date.now = () => end;
      window.dispatchEvent(new Event(event));
    }, event);
    await text("Unlock Keyvault");
    await panel.reload();
    await unlock();
    await settings();
  }
  console.log("PASS A07 timely input renewed idle access, late focus and pointer did not");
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
  await text("Browser protection updated.");
  const deviceHeader = await header();
  await btn("Add passphrase").press("Enter");
  await frequency().waitFor();
  assert.equal(await notice().count(), 0, "Previous success overlaps adding a passphrase");
  await click("Cancel");
  await btn("Add passphrase").waitFor();
  assert.deepEqual(await header(), deviceHeader);
  console.log("PASS A06 re-adding a passphrase clears the previous success and Cancel preserves device protection");
  await panel.reload();
  await btn("Add passphrase").waitFor();
  await click("Vault");
  await expandLogin(panel);
  await text("alex@studio.example");
  await settings();
  await click("Add passphrase");
  await click("Show recovery code");
  const firstCode = await panel.locator("section code").innerText();
  await enter();
  await confirm();
  await panel.getByRole("checkbox").check();
  await click("Save protection");
  await btn("Change protection").waitFor();
  await text("Browser protection updated.");
  await click("Rotate recovery code");
  await btn("Save new recovery code").waitFor();
  assert.equal(await notice().count(), 0, "Previous success overlaps recovery code rotation");
  await click("Show recovery code");
  const rotated = await panel.locator("section code").innerText();
  await enter();
  await panel.getByRole("checkbox", { name: "I saved my recovery code" }).check();
  await click("Save new recovery code");
  await btn("Rotate recovery code").waitFor();
  const rotatedHeader = await header();
  await click("Lock vault");
  await click("Use recovery code");
  await panel.locator("[name=code]").fill(firstCode);
  const resetPassword = "synthetic replacement passphrase";
  for (const field of ["password", "confirm"]) await panel.locator("[name=" + field + "]").fill(resetPassword);
  await panel.getByRole("checkbox").check();
  await click("Reset passphrase");
  await text("Could not open this vault. Check your passphrase or recovery code and the stored data.");
  assert.deepEqual(await header(), rotatedHeader);
  await panel.locator("[name=code]").fill(rotated);
  await click("Show recovery code");
  // Keep a valid code right up to logout for the fresh-profile rejection test.
  const previousCode = await panel.locator("section code").innerText();
  assert(previousCode && previousCode !== rotated);
  await click("Reset passphrase");
  await btn("Lock vault").waitFor();
  assert.equal((await header()).frequency, "idle");
  await click("Vault");
  await expandLogin(panel);
  await text("alex@studio.example");
  await settings();
  console.log("PASS A09 old code rejected, rotated code reset the passphrase and retained the login");
  const other = await context.newPage();
  await other.goto(address);
  await other.locator("[name=password]").fill(resetPassword);
  await other.getByRole("button", { name: "Unlock", exact: true }).click();
  await other.getByRole("button", { name: "Import and export" }).click();
  await other.getByText("Export unencrypted CSV", { exact: true }).click();
  await other.getByRole("button", { name: "Download CSV" }).click();
  const proof = other.getByLabel("Local vault passphrase", { exact: true });
  await proof.fill(resetPassword);
  await click("Log out");
  await click("Review logout");
  await panel.getByRole("alertdialog").getByText(/1 pending change/).waitFor();
  await click("Cancel");
  assert(await proof.isVisible());
  await click("Review logout");
  await panel.getByRole("alertdialog").getByRole("checkbox").check();
  await click("Log out and clear local vault");
  await text("Protect this browser");
  await other.getByText("Protect this browser").waitFor();
  assert.equal(await proof.count(), 0);
  await other.close();
  console.log("PASS A11 cancelled logout preserved the peer, confirmation cleared both panels");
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
  assert.equal(await btn("Use recovery code").count(), 0);
  await enter();
  await confirm();
  await panel.getByRole("checkbox", { name: "I saved my recovery code" }).check();
  await click("Encrypt local vault");
  await btn("Use GitHub").waitFor();
  const freshHeader = await header();
  await click("Lock vault");
  await click("Use recovery code");
  await panel.locator('[name="code"]').fill(previousCode);
  await enter();
  await confirm();
  await panel.getByRole("checkbox").check();
  await click("Reset passphrase");
  await text("Could not open this vault. Check your passphrase or recovery code and the stored data.");
  assert.deepEqual(await header(), freshHeader);
  assert.equal(await btn("Lock vault").count(), 0);
  await click("Back to unlock");
  await unlock();
  await btn("Use GitHub").waitFor();
  console.log("PASS A09 pre-logout recovery code cannot reset a fresh vault");
  console.log("PASS authenticated removal keeps logins, logout clears remembered keys and vault");
  assert.equal(errors, 0, "Uncaught error in a test document");
} finally {
  await context?.close();
  await rm(directory, { recursive: true, force: true, maxRetries: 3 });
}
