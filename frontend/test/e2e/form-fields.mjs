// Exercise the packaged build on an offline, synthetic IAM sign-in page.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { expandLogin } from "./login-card.mjs";

const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
  args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
context.setDefaultTimeout(8000);
const panel = context.pages()[0];
const host = "us-east-2.signin.aws.amazon.com";
const origin = "https://" + host;
const button = name => panel.getByRole("button", { name, exact: true });
const toggle = panel.getByRole("button", { name: /^Additional fields/ });
const value = panel.getByLabel("Field value", { exact: true });
const errors = [];
context.on("weberror", e => errors.push(e.error().message));
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(() => chrome.storage.local.set({ step: "3" }));
  await panel.setViewportSize({ width: 320, height: 720 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  await button("No passphrase").click();
  await panel.getByRole("checkbox").check();
  await button("Continue without passphrase").click();
  await button("New login").waitFor();
  await panel.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    window.probes = [];
    chrome.tabs.sendMessage = async (tab, message, options) => {
      const response = await send(tab, message, options);
      if (["detectFields", "checkMappedFields"].includes(message.action)) window.probes.push({ message, response });
      return response;
    };
  });
  const site = await context.newPage();
  await site.route("**/*", route => route.fulfill({ contentType: "text/html", body: `
    <form onsubmit="window.didSubmit=true;return false">
      <label for="account">Account ID or alias <a>Help</a></label><input id="account" name="tenant" value="page-private">
      <label>Workspace<input id="workspace"></label>
      <label><input type="checkbox">Remember this account</label>
      <label for="user">IAM username</label><input id="user">
      <label for="pwd">Password</label><input id="pwd" type="password">
      <input type="hidden" value="private"><button>Sign in</button>
    </form>` }));
  const pageValues = () => site.evaluate(() => ["[name=tenant]", "#user", "#pwd"].map(s => document.querySelector(s).value));
  await site.goto(origin + "/login");
  await site.bringToFront();
  await panel.locator(`button[title="${origin}"]`).waitFor();
  await button("New login").click();
  assert.equal(await panel.locator("#URL").inputValue(), origin);
  await panel.locator("#username").fill("first-user");
  await panel.locator("#password-input").fill("first-password");
  await toggle.click();
  await button("Detect fields on this page").click();
  const account = panel.getByRole("checkbox", { name: "Account ID or alias" });
  await account.waitFor();
  assert.equal(await account.isChecked(), false);
  assert.equal(await panel.getByRole("checkbox", {name: "Workspace"}).isChecked(), false);
  assert.equal(await button("Add credential").isEnabled(), false);
  await account.check();
  await button("Test fields").click();
  await panel.getByText("3 of 3 fields matched").waitFor();
  assert.equal(await site.locator("input.keyvault-filled").count(), 3);
  assert.equal(await site.locator("#workspace.keyvault-filled").count(), 0);
  assert.deepEqual(await pageValues(), ["page-private", "", ""]);
  await account.uncheck();
  assert.equal(await panel.getByText("3 of 3 fields matched").count(), 0);
  await account.check();
  await button("Apply selected").click();
  assert.equal(await toggle.textContent(), "Additional fields (1)");
  assert.equal(await panel.getByLabel("Target for IAM username").count(), 0);
  assert.equal(await value.inputValue(), "");
  await value.fill("team-alpha");
  await button("Test fields").click();
  await panel.getByText("3 of 3 fields matched").waitFor();
  assert.deepEqual(await pageValues(), ["page-private", "", ""]);
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await button("Add credential").click();
  await button("Fill").click();
  await panel.getByText(/Login filled/).waitFor();
  assert.deepEqual(await pageValues(), ["team-alpha", "first-user", "first-password"]);
  assert.equal(await site.evaluate(() => !!window.didSubmit), false);
  const probes = await panel.evaluate(() => window.probes);
  assert.equal(probes.length, 4);
  assert.equal(probes.filter(p => p.message.preview).length, 2);
  assert.doesNotMatch(JSON.stringify(probes), /page-private|team-alpha|first-user|first-password/);
  assert.doesNotMatch(await worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get())), /team-alpha|first-password/);
  await expandLogin(panel, host);
  await button("Copy Account ID or alias").waitFor();
  await button("Edit login").click();
  await toggle.click();
  // Rebind an existing target manually, then correct the username by clicking it.
  await panel.getByLabel("Match by").first().selectOption("name");
  await panel.getByLabel("Target for Account ID or alias").fill("tenant");
  await button("Advanced field mappings").click();
  await panel.getByLabel("Target for IAM username").fill("old-id");
  await button("Test fields").click();
  await panel.getByText("2 of 3 fields matched").waitFor();
  await panel.getByText("No unique match").waitFor();
  await button("Pick IAM username on page").click();
  await panel.getByText(/Click the highlighted field/).waitFor();
  const marker = site.locator('html > div[style*="pointer-events: none"]');
  await marker.waitFor({state: "attached"});
  await site.keyboard.press("Escape");
  await panel.getByText(/Selection ended/).waitFor();
  assert.equal(await panel.getByLabel("Target for IAM username").inputValue(), "old-id");
  await button("Pick IAM username on page").click();
  await panel.getByText(/Click the highlighted field/).waitFor();
  await marker.waitFor({state: "attached"});
  await site.locator("#user").hover();
  await marker.waitFor({state: "visible"});
  await site.locator("#user").click();
  await marker.waitFor({ state: "detached" });
  await panel.waitForFunction(() => document.querySelector('[aria-label="Target for IAM username"]')?.value === "user");
  await button("Update credential").click();
  await button("New login").click();
  await button("Use site mapping").click();
  assert.equal(await value.inputValue(), "");
  assert.equal(await panel.locator("#username").inputValue(), "");
  assert.notEqual(await panel.locator("#password-input").inputValue(), "first-password");
  assert.equal(await panel.getByLabel("Target for Account ID or alias").inputValue(), "tenant");
  await button("Advanced field mappings").click();
  assert.equal(await panel.getByLabel("Target for IAM username").inputValue(), "user");
  await value.fill("team-beta");
  await panel.locator("#username").fill("second-user");
  await panel.locator("#password-input").fill("second-password");
  await button("Add credential").click();
  await panel.getByRole("button", {name: "This site (2)"}).click();
  await site.locator("#account").evaluate(el => el.id = "changed");
  const second = panel.locator("article").filter({ hasText: "second-user" }).getByRole("button", {name: "Fill", exact: true});
  await second.click();
  await site.waitForFunction(() => document.querySelector("#pwd").value === "second-password");
  assert.deepEqual(await pageValues(), ["team-beta", "second-user", "second-password"]);
  await site.locator("#changed").evaluate(el => { el.value = ""; el.after(el.cloneNode()); });
  await second.click();
  await panel.getByText(/Some fields were skipped/).waitFor();
  assert.deepEqual(await site.locator("[name=tenant]").evaluateAll(els => els.map(el => el.value)), ["", ""]);
  // The provider replaces both the account ID and name. Rebind one saved
  // login and check that a new login inherits only the latest mapping.
  await site.locator("[name=tenant]").last().evaluate(el => el.remove());
  await site.locator("[name=tenant]").evaluate(el => { el.name = "organization"; el.id = "org"; });
  await site.locator("#user").fill("");
  await second.click();
  // Wait for this fill to finish instead of relying on the previous warning.
  await site.waitForFunction(() => document.querySelector("#user").value === "second-user");
  await panel.getByText(/Some fields were skipped/).waitFor();
  assert.equal(await site.locator("#org").inputValue(), "");
  const card = panel.locator("article").filter({ hasText: "second-user" }).last();
  await button("second-user").click();
  await card.getByRole("button", { name: "Edit login" }).click();
  await toggle.click();
  await panel.getByLabel("Target for Account ID or alias").fill("organization");
  await button("Test fields").click();
  await panel.getByText("3 of 3 fields matched").waitFor();
  assert.equal(await site.locator("#org").inputValue(), "");
  await button("Update credential").click();
  await second.click();
  await site.waitForFunction(() => document.querySelector("#org").value === "team-beta");
  await button("New login").click();
  await button("Use site mapping").click();
  assert.equal(await panel.getByLabel("Target for Account ID or alias").inputValue(), "organization");
  assert.equal(await value.inputValue(), "");
  assert.equal(await panel.locator("#username").inputValue(), "");
  assert.notEqual(await panel.locator("#password-input").inputValue(), "second-password");
  console.log("PASS D12 redesigned form uses the updated target without reusing saved values");
  assert.deepEqual(errors, []);
  console.log("PASS detection, preview, exact-origin reuse, manual mapping, visual picker and safe Fill");
} finally {
  await context.close();
}
