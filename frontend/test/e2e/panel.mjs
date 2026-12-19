import { checkDeleteReview } from "./accessibility.mjs";
import { expandLogin } from "./login-card.mjs";
// Smoke-test a Chrome upgrade in a temporary profile with synthetic data.
// Use PANEL_SCREENSHOTS to save optional previews. All remote services are mocked.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { extensionProfile } from "./extension-profile.mjs";

const { ctx: context } = await extensionProfile();
const errors = [];
const passphrase = "synthetic local passphrase";
const name = "alexandra.very.long.account.name+test@example.test";
const repo = "demo-team/very-long-keyvault-backup-repository";
const otp = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const legacyKey = await worker.evaluate(async ({ name, repo }) => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    const logins = [
      ["accounts.example.test", name],
      ["portal.example.test", "alex@example.test"],
      ["portal.example.test", "work-account"],
      ["travel.example.test", "alex"],
    ].map(([url, username], id) => ({
      id: id+1, url, username, password: "synthetic password", description: "test login", version: 1,
      timestamp: id + 1000, type: 0, isDeleted: false,
    }));
    await chrome.storage.local.set({
      step: "3", pubkey: JSON.stringify("0x" + "1".repeat(40)), enabledChainIds: "[8453]", chainId: "8453",
      jwk: JSON.stringify(await crypto.subtle.exportKey("jwk", key)),
      credsByUrl: JSON.stringify({ [logins[0].url]: [[logins[0]]] }),
      pendingCreds: JSON.stringify(logins.slice(1)),
      githubRepos: JSON.stringify([{ name: repo, url: "https://github.com/" + repo, pat: "synthetic-token" }]),
    });
    return crypto.subtle.exportKey("jwk", key);
  }, { name, repo });
  const uploads = [];
  let rpcRequests = 0;
  const panel = context.pages()[0];
  panel.on("pageerror", e => errors.push(e.message));
  await context.route(/^https?:/, async route => {
    const request = route.request();
    const host = new URL(request.url()).hostname;
    if (host === "api.github.com") {
      if (request.method() === "GET" && request.url().endsWith("/repos/" + repo))
        return route.fulfill({ json: { id: 12, private: true, visibility: "private", full_name: repo, default_branch: "main" } });
      if (request.method() === "GET") return route.fulfill({ json: [] });
      if (request.method() === "PUT") {
        uploads.push(request);
        return route.fulfill({ status: 201, json: {} });
      }
    }
    if (["evm.astar.network", "mainnet.base.org", "localhost"].includes(host) && request.method() === "POST") {
      rpcRequests++;
      const rpc = request.postDataJSON();
      const result = ({ id }) => ({ jsonrpc: "2.0", id, result: "0x" + "0".repeat(64) });
      return route.fulfill({ json: Array.isArray(rpc) ? rpc.map(result) : result(rpc) });
    }
    return route.abort();
  });
  const button = label => panel.getByRole("button", { name: label, exact: true });
  const checkEye = async (input, label) => {
    const value = await input.inputValue();
    assert(value);
    assert.equal(await input.getAttribute("type"), "password");
    await button("Show " + label).click();
    assert.equal(await input.getAttribute("type"), "text");
    assert.equal(await input.inputValue(), value);
    await button("Hide " + label).click();
    assert.equal(await input.getAttribute("type"), "password");
    assert.equal(await input.inputValue(), value);
  };
  async function check(label) {
    for (const width of [320, 480, 360]) {
      await panel.setViewportSize({ width, height: 900 });
      const overflow = await panel.evaluate(() => {
        const root = document.documentElement;
        return [...document.querySelectorAll("body, main, article, section, button, .surface")]
          .filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > root.clientWidth + 1)
          .map(e => e.tagName + "." + e.className);
      });
      assert.deepEqual(overflow, [], label + " overflow at " + width + "px " + overflow);
    }
    if (process.env.PANEL_SCREENSHOTS) {
      await panel.screenshot({ path: resolve(process.env.PANEL_SCREENSHOTS, label + ".png"), fullPage: label !== "wallet-logout", animations: "disabled" });
    }
  }
  await panel.setViewportSize({ width: 360, height: 900 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  await panel.getByText("Protect this browser").waitFor();
  await check("protect");
  assert.equal(await panel.locator("code").count(), 0);
  await button("Show recovery code").click();
  const code = await panel.locator("code").innerText();
  assert.match(code, /^[a-zA-Z0-9+/]{43}=$/);
  await button("Hide recovery code").click();
  assert.equal(await panel.locator("code").count(), 0);
  await panel.getByRole("checkbox").check();
  const password = panel.locator('[name="password"]');
  const confirm = panel.locator('[name="confirm"]');
  await password.fill(passphrase);
  await confirm.fill(passphrase);
  const caret = field => field.evaluate(element => getComputedStyle(element).caretColor);
  const hiddenCaret = "rgba(0, 0, 0, 0)";
  assert.notEqual(await caret(password), hiddenCaret);
  assert.equal(await caret(button("Encrypt local vault")), hiddenCaret);
  await checkEye(password, "new passphrase");
  await checkEye(confirm, "confirm passphrase");
  await button("Show new passphrase").click();
  assert.equal(await confirm.getAttribute("type"), "password");
  await panel.evaluate(() => window.dispatchEvent(new Event("blur")));
  await button("Show new passphrase").waitFor();
  assert.equal(await password.inputValue(), passphrase);
  await button("Encrypt local vault").click();
  await button("Search all sites").waitFor();
  assert.equal(await button("Refresh page").count(), 0);
  assert.equal(await panel.getByText("Can’t connect to this tab").count(), 0);
  assert.equal(await button("This site (0)").getAttribute("aria-pressed"), "true");
  assert.equal(await panel.getByText("accounts.example.test").count(), 0);
  await button("All sites (4)").click();
  const firstCard = panel.getByRole("article").first();
  const toggle = firstCard.locator("h2 button");
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await panel.getByText(name).count(), 0);
  assert.equal(await panel.getByText("work-account").count(), 0);
  assert.equal(await button("Copy password").count(), 0);
  await toggle.focus();
  await toggle.press("Enter");
  await panel.getByText(name).waitFor();
  assert.equal(await caret(firstCard.locator(".row bdi").first()), hiddenCaret);
  assert.equal(await caret(toggle), hiddenCaret);
  assert.notEqual(await caret(panel.getByLabel("Search credentials")), hiddenCaret);
  await button("Copy username").waitFor();
  await button("Copy password").waitFor();
  await checkDeleteReview(panel, "Delete login");
  await button("Delete login").click();
  await toggle.press("Space");
  assert.equal(await panel.getByText(name).count(), 0);
  assert.equal(await button("Confirm delete").count(), 0);
  assert.equal(await button("Copy username").count(), 0);
  const disk = await worker.evaluate(() => chrome.storage.local.get(null));
  for (const field of ["jwk", "credsByUrl", "pendingCreds", "githubRepos"]) assert.equal(disk[field].sealed, 1);
  for (const secret of [name, repo, "synthetic-token", "synthetic password", passphrase, code]) assert(!JSON.stringify(disk).includes(secret));
  await check("legacy");
  await panel.setViewportSize({ width: 240, height: 410 });
  assert(await button("New login").evaluate(el => el.scrollHeight <= el.clientHeight &&
    el.getBoundingClientRect().top >= document.querySelector("h1").getBoundingClientRect().bottom),
    "Stack the login action before the heading and button wrap mid-word");
  await panel.setViewportSize({ width: 360, height: 900 });
  const group = panel.getByRole("button", { name: /portal\.example\.test.*2 logins/ });
  assert.equal(await group.getAttribute("aria-expanded"), "false");
  await group.press("Enter");
  await button("work-account").waitFor();
  await button("alex@example.test").waitFor();
  assert.equal(await button("Copy username").count(), 0);
  await check("grouped-vault");
  await button("work-account").click();
  await button("Copy username").waitFor();
  await check("grouped-account");
  await group.press("Space");
  assert.equal(await button("Copy username").count(), 0);
  assert.equal(await panel.getByText("work-account").count(), 0);
  const search = panel.getByLabel("Search credentials");
  await search.fill("work-");
  assert.equal(await panel.getByRole("article").count(), 1);
  assert.equal(await panel.getByText("work-account").count(), 0);
  await search.fill("synthetic password");
  assert.equal(await panel.getByRole("article").count(), 0);
  await button("Clear search").click();
  await expandLogin(panel);
  await button("Edit login").first().click();
  await panel.getByLabel("Authenticator", { exact: true }).fill(otp);
  await checkEye(panel.locator("#otp-key"), "authenticator setup key");
  await button("Update credential").click();
  await expandLogin(panel);
  await button("Copy one-time code").waitFor();
  await check("vault");
  await button("New login").click();
  await panel.getByLabel("Authenticator", { exact: true }).waitFor();
  assert.equal(await panel.locator("#URL").inputValue(), "");
  await check("new-login");
  assert.notEqual(await caret(panel.getByLabel("Notes", { exact: true })), hiddenCaret);
  await panel.setViewportSize({ width: 280, height: 560 });
  const scan = button("Scan setup QR");
  await scan.focus();
  await scan.press("Tab");
  const notes = panel.getByLabel("Notes", { exact: true });
  assert(await notes.evaluate(el => document.activeElement === el));
  const notesVisible = await notes.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight);
  await panel.getByText(/Generator options/).click();
  await panel.setViewportSize({ width: 240, height: 410 });
  for (const name of ["Uppercase", "Lowercase"]) {
    assert(await panel.getByLabel(name).evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el.parentElement.lastChild);
      return range.getClientRects().length === 1;
    }), name + " should fit on one line");
  }
  assert(notesVisible, "Tab from Scan setup QR should reveal the full Notes field");
  await panel.setViewportSize({ width: 360, height: 900 });
  assert(await panel.getByRole("slider").evaluate(el => el.getBoundingClientRect().height >= 24));
  await panel.locator("#password-input").fill("manually typed");
  await checkEye(panel.locator("#password-input"), "password");
  await panel.getByLabel("Uppercase").uncheck();
  assert.equal(await panel.locator("#password-input").inputValue(), "manually typed");
  await button("Generate").click();
  assert.match(await panel.locator("#password-input").inputValue(), /^[^A-Z]{16}$/);
  await panel.getByLabel("Authenticator", { exact: true }).fill(otp);
  await panel.getByLabel("Code type").selectOption("hotp");
  assert(await panel.getByLabel("Code type").evaluate(el => el.clientWidth >= 130));
  await panel.setViewportSize({ width: 240, height: 410 });
  const counter = panel.getByLabel("Next counter");
  await counter.fill("9007199254740993");
  assert(await counter.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientWidth >= 170),
    "A narrow panel must leave enough room to read a long HOTP counter");
  await counter.fill("0");
  await check("generator");
  const priorRequests = rpcRequests;
  await button("Settings").click();
  const wallet = button("Wallet and storage");
  await wallet.waitFor();
  assert.equal(await wallet.getAttribute("aria-expanded"), "false");
  await check("settings-overview");
  assert.equal(rpcRequests, priorRequests, "Settings overview should not probe chains");
  await wallet.press("Enter");
  assert.equal(await wallet.getAttribute("aria-expanded"), "true");
  await panel.getByText(repo).waitFor();
  await panel.getByText("Base", { exact: true }).waitFor();
  assert(rpcRequests > priorRequests);
  await panel.getByText("How to set up a GitHub backup").click();
  await panel.getByRole("group", { name: "Expected GitHub permissions" }).waitFor();
  await panel.getByText(/Search for Contents and check it/).waitFor();
  await check("settings");
  await wallet.press("Space");
  assert.equal(await wallet.getAttribute("aria-expanded"), "false");
  assert.equal(await panel.getByText(repo).count(), 0);
  await wallet.click();
  await button("Add repository").click();
  await panel.getByLabel("Repository URL").fill("https://github.com/demo/vault?invalid");
  const pat = panel.getByLabel("Personal access token", { exact: true });
  await pat.fill("synthetic");
  await checkEye(pat, "personal access token");
  assert(await button("Save repository").isDisabled());
  await check("repository");
  await button("Sync").click();
  await button("GitHub backups").waitFor();
  assert.equal(await button("GitHub backups").getAttribute("aria-expanded"), "false");
  assert.equal(await button("Blockchain").getAttribute("aria-expanded"), "true");
  await check("sync-overview");
  await button("GitHub backups").click();
  await panel.getByText(repo).waitFor();
  await panel.locator("[data-chain-id]").getByText("1 entry behind").waitFor();
  await panel.locator("[data-repo-url]").getByText("0 files on GitHub").waitFor();
  await check("sync");
  // Only a deliberate Push sends a backup. Verify that the pre-migration
  // token and AES key still work, without contacting a real repository.
  assert.equal(uploads.length, 0);
  const before = await worker.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const response = panel.waitForResponse(r => r.request().method() === "PUT");
  await panel.locator("[data-repo-url]").getByRole("button", { name: "Push" }).click();
  await response;
  await panel.locator("[data-repo-url]").getByText("Push complete").waitFor();
  assert(await panel.locator("[data-repo-url]").getByRole("button", { name: "Push" }).isDisabled());
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].url(), "https://api.github.com/repos/" + repo + "/contents/entries/0.enc");
  assert.equal(uploads[0].headers().authorization, "Bearer synthetic-token");
  const entry = Buffer.from(uploads[0].postDataJSON().content, "base64").toString();
  const key = await crypto.subtle.importKey("jwk", legacyKey, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(entry.slice(0, 16), "base64") },
    key, Buffer.from(entry.slice(16), "base64"));
  assert(Buffer.from(plain).includes("work-account"));
  assert(Buffer.from(plain).includes(otp));
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get("pendingCreds")), before);
  console.log("Verified GitHub push with the original token and vault key against a mock endpoint.");
  await button("Tools").click();
  await panel.getByRole("menuitem", { name: "New login" }).waitFor();
  assert.deepEqual(await panel.getByRole("menuitem").allTextContents(), ["New login"]);
  await panel.keyboard.press("Escape");
  await button("Vault").click();
  await button("Lock vault").click();
  await password.fill(passphrase);
  await checkEye(password, "passphrase");
  await button("Unlock").click();
  await expandLogin(panel);
  await panel.getByText(name).waitFor();
  await button("Copy one-time code").waitFor();
  await button("Lock vault").click();
  await button("Use recovery code").click();
  const recovery = panel.getByLabel("Local recovery code", { exact: true });
  await recovery.fill(code);
  await checkEye(recovery, "local recovery code");
  await password.fill(passphrase + " reset");
  await confirm.fill(passphrase + " reset");
  await panel.getByRole("checkbox", { name: "I saved my recovery code" }).check();
  await button("Reset passphrase").click();
  await expandLogin(panel);
  await panel.getByText(name).waitFor();
  await button("Settings").click();
  const logout = button("Log out");
  const reviewLogout = button("Review logout");
  await logout.waitFor();
  assert.equal(await logout.getAttribute("aria-expanded"), "false");
  assert.equal(await reviewLogout.count(), 0);
  await logout.click();
  await reviewLogout.waitFor();
  assert.equal(await panel.getByRole("alertdialog").count(), 0);
  await button("Vault").click();
  await expandLogin(panel);
  await panel.getByText(name).waitFor();
  await button("Settings").click();
  await logout.waitFor();
  assert.equal(await logout.getAttribute("aria-expanded"), "false");
  assert.equal(await reviewLogout.count(), 0);
  await logout.click();
  await panel.setViewportSize({ width: 320, height: 410 });
  await reviewLogout.click();
  await panel.getByRole("alertdialog").getByText(/pending changes/).waitFor();
  assert(await panel.getByRole("alertdialog").evaluate(dialog => {
    const box = dialog.getBoundingClientRect();
    const title = dialog.querySelector("h2").getBoundingClientRect();
    const cancel = document.activeElement.getBoundingClientRect();
    return document.activeElement.autofocus && document.activeElement.textContent === "Cancel" && title.top >= box.top &&
      title.bottom < cancel.top && cancel.bottom + 4 <= box.bottom;
  }), "A short panel must show both the start of the logout warning and the focused safe action");
  // Orca can move its reading position to the heading when an alert dialog opens.
  assert(await panel.getByRole("alertdialog").getByRole("heading").evaluate(title => {
    title.focus();
    return document.activeElement === title && title.tabIndex === -1;
  }), "Reading the warning heading must keep focus inside the dialog without adding a tab stop");
  await panel.keyboard.press("Escape");
  assert(await reviewLogout.evaluate(el => document.activeElement === el));
  await reviewLogout.press("Enter");
  await panel.getByRole("alertdialog").waitFor();
  await check("wallet-logout");
  await panel.getByRole("alertdialog").getByRole("checkbox").check();
  await button("Log out and clear local vault").click();
  await panel.getByText("Protect this browser").waitFor();
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get(null)), {});
  assert.deepEqual(await worker.evaluate(() => chrome.storage.session.get(null)), {});
  console.log("Verified logout clears wallet mode and manual GitHub backup settings.");
  assert.deepEqual(errors, []);
  console.log("Verified masking, independent reveal controls, recovery and retained GitHub settings.");
  console.log("Verified migration, vault search, generator, settings, sync and release tools at 320, 360 and 480px.");
} finally {
  await context.close();
}
