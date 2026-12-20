import { checkAccessibility } from "./accessibility.mjs";
import { expandLogin } from "./login-card.mjs";
// Synthetic CSV and local vault only. Block external requests.
import { extensionProfile } from "./extension-profile.mjs";
import { leaveDuringImport } from "./import-interruption.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";

const { ctx, extensionId } = await extensionProfile();
const errors = [];
ctx.on("weberror", error => errors.push(error.error().message));
try {
  const panel = ctx.pages()[0];
  await panel.goto("chrome-extension://" + extensionId + "/manifest.json");
  const button = name => panel.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const visible = text => panel.getByText(text, { exact: true }).first().waitFor();
  const queue = () => panel.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const issues = [];
  const session = await ctx.newCDPSession(panel);
  async function viewport(width = 320, height = 760, zoom = 1) {
    await panel.setViewportSize({ width: width * zoom, height: height * zoom });
    await panel.evaluate(async factor => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, factor), zoom);
    await panel.waitForFunction(size => innerWidth === size.width && innerHeight === size.height, { width, height });
  }
  async function checkFeedback(label, name) {
    await panel.getByRole("alert").waitFor();
    // Inspect the rendered viewport without a click or assertion scrolling it first.
    const result = await button(name).evaluate(async action => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const top = document.querySelector('nav[aria-label="Main"]')?.getBoundingClientRect().bottom ?? 0;
      const alert = document.querySelector('[role="alert"]').getBoundingClientRect();
      const rect = action.getBoundingClientRect();
      return {
        alert: alert.top >= top && alert.bottom <= innerHeight && alert.left >= 0 && alert.right <= innerWidth,
        ring: action.matches(":focus-visible") && getComputedStyle(action).boxShadow !== "none" &&
          rect.top >= top + 4 && rect.bottom + 4 <= innerHeight &&
          rect.left >= 4 && rect.right + 4 <= innerWidth,
        focus: document.activeElement === action,
      };
    });
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const alerts = nodes.filter(node => !node.ignored && node.role.value === "alert");
    assert.equal(alerts.length, 1, label + " should expose a single alert");
    assert(alerts[0].properties.some(p => p.name === "live" && p.value.value === "assertive"));
    console.log(label, result);
    if (process.env.PANEL_SCREENSHOTS) {
      // Capture the compositor viewport directly so zoom doesn't shift the screenshot clip.
      const { data } = await session.send("Page.captureScreenshot");
      await writeFile(join(process.env.PANEL_SCREENSHOTS, label + ".png"), Buffer.from(data, "base64"));
    }
    if (!result.alert || !result.ring || !result.focus) issues.push(label);
    await checkAccessibility(panel, label);
  }
  async function snapshot(name) {
    await checkAccessibility(panel, name);
    assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({
      path: join(process.env.PANEL_SCREENSHOTS, name + ".png"), fullPage: true, animations: "disabled",
    });
  }
  await panel.evaluate(() => chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([{
    type: 0, version: 1, isDeleted: false, timestamp: 1234, id: 123,
    url: "https://mail.example.test", username: "alex", password: "old-test-password", description: "Existing note",
    otp: { type: "totp", digits: 6, algorithm: "SHA1", period: 30, secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" },
  }]) }));
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  const pass = "synthetic vault test passphrase";
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(pass);
  await viewport(240, 410, 2);
  const confirm = panel.locator("[name=confirm]");
  await confirm.fill(pass + " different");
  await button("Encrypt local vault").press("Enter");
  await visible("Passphrases do not match.");
  await checkFeedback("setup-mismatch", "Encrypt local vault");
  await confirm.press("Enter");
  assert(await confirm.evaluate(field => document.activeElement === field &&
    field.getBoundingClientRect().bottom <= innerHeight), "Implicit submit keeps focus in the correction field");
  await viewport();
  await confirm.fill(pass);
  await click("Encrypt local vault");
  await click("Settings");
  await click("Import and export");
  // Never put a plaintext file on disk. Count the handoff to the browser,
  // including any delayed attempt after cancellation or navigation.
  await panel.evaluate(() => {
    window.csvDownloads = 0;
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download.endsWith(".csv")) { window.csvDownloads++; return; }
      return click.call(this);
    };
  });
  const summary = panel.getByText("Export unencrypted CSV", { exact: true });
  const proof = panel.getByLabel("Local vault passphrase", { exact: true });
  const description = control => control.evaluate(element =>
    Array.from(element.ariaDescribedByElements ?? [], node => node.textContent).join(" "));
  const warning = "Anyone with this CSV can read your passwords.";
  const failure = "Download failed. Check your passphrase and try again.";
  const announcement = panel.locator('form[aria-label="Download CSV"] [role="alert"]');
  const expectNotice = async text => {
    await announcement.filter({ hasText: text }).waitFor();
    assert.equal(await announcement.textContent(), text);
    assert.equal(await proof.evaluate(field => document.getElementById(field.getAttribute("aria-details"))?.textContent), text);
    assert.equal(await description(button("Confirm download")), warning);
    assert.equal(await description(proof), "", "Avoid speaking the live message twice on field focus");
  };
  const waitForProof = () => panel.waitForFunction(() =>
    document.activeElement?.matches('form[aria-label="Download CSV"] input[type="password"]'));
  await summary.click();
  // Orca can silently relocate its cursor if the focused trigger is removed
  // before the passphrase field receives focus.
  await button("Download CSV").evaluate(trigger => {
    document.addEventListener("focusin", function entering(event) {
      if (!event.target.matches('form[aria-label="Download CSV"] input[type="password"]')) return;
      window.csvFocusBeforeRemoval = trigger.isConnected;
      window.csvEmptyOnEntry = event.target.form.querySelector('[role="alert"]')?.textContent === "";
      document.removeEventListener("focusin", entering);
    });
  });
  await button("Download CSV").press("Enter");
  await waitForProof();
  assert(await panel.evaluate(() => window.csvFocusBeforeRemoval), "Focus the CSV field before removing its trigger");
  await button("Download CSV").waitFor({ state: "detached" });
  assert(await panel.evaluate(() => window.csvEmptyOnEntry), "Populate the warning after field focus");
  await expectNotice(warning);
  await checkAccessibility(panel, "CSV exposure warning");
  await proof.evaluate(field => field.addEventListener("focus", () => {
    window.csvEmptyOnRetry = field.form.querySelector('[role="alert"]')?.textContent === "";
  }, { once: true }));
  await proof.fill(pass + " incorrect");
  await button("Confirm download").press("Enter");
  await expectNotice(failure);
  await panel.locator("form p").filter({ hasText: failure }).waitFor();
  assert(await proof.evaluate(field => document.activeElement === field && field.value === "" && field.type === "password"),
    "Failed export should return focus to the empty masked passphrase field");
  assert(await panel.evaluate(() => window.csvEmptyOnRetry), "Populate the error after field focus");
  await checkAccessibility(panel, "CSV retry");
  assert.equal(await panel.evaluate(() => window.csvDownloads), 0);
  await proof.press("Escape");
  // A user can move to Cancel while the passphrase is being checked.
  await button("Download CSV").press("Enter");
  await waitForProof();
  await proof.fill(pass + " incorrect");
  await button("Cancel export").evaluate(cancel => {
    cancel.form.addEventListener("submit", () => queueMicrotask(() => cancel.focus()), { once: true });
  });
  await button("Confirm download").press("Enter");
  await expectNotice(failure);
  assert(await button("Cancel export").evaluate(el => el === document.activeElement));
  assert.equal(await proof.inputValue(), "");
  await panel.keyboard.press("Escape");
  assert.equal(await panel.evaluate(() => window.csvDownloads), 0);
  await click("Download CSV");
  await waitForProof();
  await expectNotice(warning);
  await proof.fill(pass);
  await summary.click();
  await proof.waitFor({ state: "detached" });
  await summary.click();
  assert.equal(await proof.count(), 0, "Collapsed CSV prompt retained a passphrase");
  for (const action of ["Cancel export", "collapse", "Vault", "Lock vault"]) {
    await click("Download CSV");
    await proof.fill(pass);
    await panel.evaluate(() => {
      const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
      crypto.subtle.decrypt = async (...args) => {
        const data = await decrypt(...args);
        if (new TextDecoder().decode(args[0].additionalData) === "keyvault/local/v1/pendingCreds") {
          crypto.subtle.decrypt = decrypt;
          await new Promise(resolve => { window.resumeCSV = resolve; });
        }
        return data;
      };
    });
    await click("Confirm download");
    await panel.waitForFunction(() => !!window.resumeCSV);
    assert.equal(await announcement.textContent(), "", "Clear stale feedback during verification");
    if (action === "collapse") await summary.click();
    else await click(action);
    await proof.waitFor({ state: "detached" });
    await panel.evaluate(async () => {
      window.resumeCSV();
      delete window.resumeCSV;
      await new Promise(resolve => setTimeout(resolve, 0));
      await navigator.locks.request("keyvault:local-vault", () => {});
    });
    assert.equal(await panel.evaluate(() => window.csvDownloads), 0);
    assert.equal(await announcement.count(), 0, "No pending live region after leaving the prompt");
    if (action === "Cancel export") continue;
    if (action === "collapse") { await summary.click(); continue; }
    if (action === "Lock vault") {
      await panel.locator("[name=password]").fill(pass);
      await click("Unlock");
    }
    await click("Settings");
    await click("Import and export");
    await summary.click();
  }
  await click("Download CSV");
  await proof.fill(pass);
  await click("Confirm download");
  await button("Download CSV").waitFor();
  assert.equal(await panel.evaluate(() => window.csvDownloads), 1);
  await summary.click();
  console.log("PASS F03 collapsed prompt cleared, interrupted CSV exports cancelled, one fresh handoff");
  const csv = "\uFEFFurl,username,password,note\r\n" +
    'https://mail.example.test/,alex,new-test-password,"New note"\r\n' +
    'https://shop.example.test,mira,"test,password","First line\r\nSecond line"\r\n' +
    'https://shop.example.test,mira,"test,password","First line\r\nSecond line"\r\n' +
    'javascript:invalid,invalid,ignored,\r\n';
  const choose = data => panel.getByLabel("Browser password CSV").setInputFiles({
    name: "browser.csv", mimeType: "text/csv", buffer: Buffer.from(data),
  });
  const start = () => click("Import from Chrome or Brave");
  const before = await queue();
  await start();
  await visible("chrome://password-manager/settings");
  await click("Brave");
  await visible("brave://password-manager/settings");
  await snapshot("choose");
  await viewport(320, 410, 2);
  async function malformed() {
    const chooser = panel.waitForEvent("filechooser");
    await button("Choose CSV").press("Enter");
    await (await chooser).setFiles({ name: "browser.csv", mimeType: "text/csv",
      buffer: Buffer.from('url,username,password\nhttps://invalid.test,alex,"never-echo') });
  }
  await malformed();
  await checkFeedback("csv-malformed", "Choose CSV");
  await viewport(240, 410, 2);
  await panel.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await malformed();
  await checkFeedback("csv-retry", "Choose CSV");
  // Hold a real file read while the user moves away from the action.
  for (const move of ["scroll", "focus"]) {
    await panel.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        File.prototype.arrayBuffer = read;
        return new Promise(resolve => { window.finishRead = () => resolve(read.call(this)); });
      };
    });
    await malformed();
    await panel.getByRole("status").filter({ hasText: "Reading…" }).waitFor();
    assert(await button("Choose CSV").evaluate(el => el === document.activeElement && el.ariaDisabled === "true"),
      "A pending file read must keep the unavailable action focused");
    const copy = button("Copy settings address");
    if (move === "scroll") await panel.evaluate(() => window.scrollTo(0, 0));
    else await copy.evaluate(el => el.focus({ preventScroll: true }));
    await panel.evaluate(() => { window.finishRead(); delete window.finishRead; });
    await panel.getByRole("alert").waitFor();
    if (move === "scroll") assert.equal(await panel.evaluate(() => window.scrollY), 0, "Respect manual scrolling");
    else assert(await copy.evaluate(el => el === document.activeElement), "Respect moved focus");
  }
  await viewport();
  assert(!(await panel.textContent("body")).includes("never-echo"));
  await choose(csv);
  await visible("Preview logins");
  for (const name of ["New", "Conflicts", "Duplicates", "Skipped"]) await button(name + " 1").waitFor();
  const action = panel.getByLabel("Action for line 2");
  assert.equal(await action.inputValue(), "skip");
  await snapshot("conflict");
  assert(!(await panel.textContent("body")).includes("test-password"));
  await click("Show from file details");
  await visible("new-test-password");
  await click("Hide from file details");
  await click("New 1");
  await panel.getByLabel("Import line 3").uncheck();
  assert(await button("Review changes").isDisabled());
  await click("Conflicts 1");
  await action.selectOption({label: "Update saved login"});
  await click("Review changes");
  await snapshot("confirm");
  await click("Cancel import");
  assert.deepEqual(await queue(), before);
  await start();
  await choose(csv);
  await visible("Preview logins");
  await click("Lock vault");
  await panel.locator("[name=password]").fill(pass);
  await click("Unlock");
  await click("Import and export");
  await button("Import from Chrome or Brave").waitFor();
  assert.equal(await panel.getByText("Preview logins").count(), 0);
  assert.deepEqual(await queue(), before);
  console.log("PASS preview, masking, malformed CSV, opt-out, cancel and lock without changes");
  await start();
  await choose(csv);
  await action.selectOption({label: "Update saved login"});
  await click("Review changes");
  await leaveDuringImport(panel, async () => {
    await button("Confirm import").press("Enter");
    const pending = button("Confirm import");
    await panel.getByRole("status").filter({ hasText: "Saving…" }).waitFor();
    assert(await pending.evaluate(el => el === document.activeElement && el.ariaDisabled === "true"),
      "A pending save must keep the unavailable action focused");
    await panel.keyboard.press("Enter");
    assert(await pending.isDisabled());
  });
  console.log("PASS F01/F02 navigation before the final write cancelled the entire confirmed batch");
  await start();
  await choose(csv);
  await action.selectOption({label: "Update saved login"});
  await click("Review changes");
  await click("Back to preview");
  assert.equal(await action.inputValue(), "123");
  await click("Review changes");
  assert.deepEqual(await queue(), before);
  // Reserve all but 128 bytes in the temporary profile. A failed encrypted
  // write must leave the previous queue intact and the review retryable.
  await panel.evaluate(async () => {
    const store = chrome.storage.local;
    const remaining = store.QUOTA_BYTES - await store.getBytesInUse(null);
    await store.set({ quotaProbe: "x".repeat(remaining - 128 - "quotaProbe".length - 2) });
  });
  try {
    await viewport(320, 410, 2);
    await button("Confirm import").press("Enter");
    await panel.getByText(/Check available browser storage/).waitFor();
    await checkFeedback("csv-quota", "Confirm import");
    assert(await button("Confirm import").evaluate(el =>
      document.getElementById(el.getAttribute("aria-details")) === document.querySelector('[role="alert"]')));
    await viewport();
    assert.deepEqual(await queue(), before);
  } finally {
    await panel.evaluate(() => chrome.storage.local.remove("quotaProbe"));
  }
  // Removing the active control first can make Orca move silently to the
  // result. Transfer focus while the old action is still unavailable.
  await button("Confirm import").evaluate(action => {
    const heading = action.closest("main").querySelector("h1");
    heading.addEventListener("focus", () => {
      window.importFocusTransferred = action.isConnected && action.getAttribute("aria-disabled") === "true";
    }, { once: true });
  });
  await button("Confirm import").press("Enter");
  await visible("Import complete");
  await button("Done").waitFor();
  assert(await panel.evaluate(() => window.importFocusTransferred), "Focus the result before removing Confirm import");
  assert(await panel.getByRole("heading", { name: "Import complete" }).evaluate(el => el === document.activeElement));
  assert.equal(await panel.locator("main").getByRole("status").innerText(), "Saved locally. Open Sync to publish.");
  assert.equal(await button("Confirm import").count(), 0);
  await panel.keyboard.press("Tab");
  assert(await button("Done").evaluate(el => el === document.activeElement));
  console.log("PASS actual browser quota rejection preserved the queue and retry succeeded");
  assert.deepEqual(issues, [], "Keep each error, retry action and focus ring visible at 200% zoom");
  console.log("PASS A03/F01/F02 narrow error feedback and keyboard focus at 200% zoom");
  await snapshot("done");
  assert(!JSON.stringify(await queue()).includes("new-test-password"));
  await click("Done");
  // On Chrome, the third prompt after a quota retry could open silently.
  const handoffs = await panel.evaluate(() => window.csvDownloads);
  await summary.press("Enter");
  for (let attempt = 0; attempt < 3; attempt++) {
    await button("Download CSV").press("Enter");
    await waitForProof();
    await expectNotice(warning);
    await proof.fill(pass + " incorrect");
    await button("Confirm download").press("Enter");
    await expectNotice(failure);
    await waitForProof();
    assert.equal(await proof.inputValue(), "");
    await proof.press("Escape");
    await proof.waitFor({ state: "detached" });
  }
  assert.equal(await panel.evaluate(() => window.csvDownloads), handoffs);
  await summary.press("Enter");
  await start();
  await choose(csv);
  await button("Duplicates 3").waitFor();
  assert(await button("Review changes").isDisabled());
  await click("Cancel import");
  const after = await queue();
  await start();
  await choose("url,username,password\nhttps://shop.example.test,mira,other\nhttps://new.example.test,sam,new");
  await action.selectOption({label: "Update saved login"});
  await click("Review changes");
  // Simulate a concurrent removal after reviewing one update and one new login.
  await panel.evaluate(data => chrome.storage.local.set(data), before);
  await click("Confirm import");
  await panel.getByText(/Your vault changed/).waitFor();
  assert(await panel.getByRole("alert").evaluate(el => el.getBoundingClientRect().bottom <= innerHeight &&
    document.activeElement === document.querySelector("main h1")), "A stale import returns to the heading and warning");
  assert.deepEqual(await queue(), before);
  await panel.evaluate(data => chrome.storage.local.set(data), after);
  await click("Cancel import");
  console.log("PASS stale conflict stopped the entire batch");
  // Both panels review the same login. The second panel commits first.
  await start();
  await choose("url,username,password\nhttps://shop.example.test,mira,stale\nhttps://new.example.test,sam,new");
  await action.selectOption({ label: "Update saved login" });
  await click("Review changes");
  const second = await ctx.newPage();
  await second.goto(panel.url());
  const select = name => second.getByRole("button", { name, exact: true }).click();
  await second.locator("[name=password]").fill(pass);
  await select("Unlock");
  await select("Settings");
  await select("Import and export");
  await select("Import from Chrome or Brave");
  await second.getByLabel("Browser password CSV").setInputFiles({
    name: "second.csv", mimeType: "text/csv",
    buffer: Buffer.from("url,username,password\nhttps://shop.example.test,mira,second-panel"),
  });
  await second.getByLabel("Action for line 2").selectOption({ label: "Update saved login" });
  await select("Review changes");
  await select("Confirm import");
  await second.getByText("Import complete", { exact: true }).waitFor();
  const committed = await queue();
  assert.notDeepEqual(committed, after);
  await second.close();
  await panel.bringToFront();
  await click("Confirm import");
  await panel.getByText(/Your vault changed/).waitFor();
  assert.deepEqual(await queue(), committed);
  await click("Cancel import");
  await start();
  await choose("url,username,password\nhttps://shop.example.test,mira,second-panel\nhttps://new.example.test,sam,new");
  await button("Duplicates 1").waitFor();
  await button("New 1").waitFor();
  await click("Cancel import");
  console.log("PASS F02 overlapping imports preserved the other panel's change and rejected the entire stale batch");
  await click("Vault");
  await expandLogin(panel, "shop.example.test");
  await visible("mira");
  await expandLogin(panel, "mail.example.test");
  await panel.locator("article").filter({hasText: "mail.example.test"}).getByLabel("Edit login").click();
  assert.equal(await panel.locator("#password-input").inputValue(), "new-test-password");
  assert.equal(await panel.locator("textarea").inputValue(), "Existing note\n\nNew note");
  await visible("Setup key saved");
  await click("Cancel");
  await click("Settings");
  await click("Import and export");
  await start();
  const alternative = "url,username,password\nhttps://shop.example.test,mira,alternative";
  await choose(alternative);
  await action.selectOption({ label: "Keep both as separate logins" });
  await click("Review changes");
  await click("Confirm import");
  await visible("Import complete");
  await click("Done");
  await start();
  await choose(alternative + "\nhttps://shop.example.test,mira,second-panel");
  await button("Duplicates 2").waitFor();
  assert(await button("Review changes").isDisabled());
  await click("Cancel import");
  console.log("PASS F02 keeping both passwords preserved two distinct logins on re-import");
  assert.deepEqual(errors, []);
  console.log("PASS confirmed updates preserve authenticator and notes, re-import skips duplicates");
} finally { await ctx.close(); }
