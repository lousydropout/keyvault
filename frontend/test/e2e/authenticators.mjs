import { checkReviewAction } from "./accessibility.mjs";
import { relyingParty, verifyAccount } from "./passkey-rp.mjs";
import { expandLogin } from "./login-card.mjs";
// Run after building browser-extension in Chrome mode. No wallet, real
// accounts, external site or network connection required.
import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { resolve } from "node:path";
import { extensionProfile } from "./extension-profile.mjs";

const { ctx: context, extensionId } = await extensionProfile("", 20000);
const passphrase = "synthetic local passphrase";
const origin = "https://login.example.test";
const bytes = data => Buffer.from(data, "base64url");
const hash = data => createHash("sha256").update(data).digest();

let migration;
try {
  const panel = context.pages()[0];
  await panel.goto("chrome-extension://" + extensionId + "/manifest.json");
  const manifest = await panel.evaluate(() => chrome.runtime.getManifest());
  assert.equal(manifest.oauth2, undefined);
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "scripting", "sidePanel", "storage"]);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*"]);
  assert.deepEqual(manifest.host_permissions, ["https://api.github.com/*"]);
  assert.equal(manifest.externally_connectable, undefined);
  for (const script of manifest.content_scripts) {
    assert.deepEqual(script.matches, ["https://*/*"]);
    assert(!script.all_frames);
  }
  // Exercise panel-only connections. passkey-popup.mjs covers the default.
  const vaultKey = await panel.evaluate(async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    const jwk = JSON.stringify(await crypto.subtle.exportKey("jwk", key));
    await chrome.storage.local.set({ step: "3", passkeyPopup: "false", jwk });
    return jwk;
  });
  panel.on("pageerror", e => console.error("Panel", e.message));
  await panel.setViewportSize({ width: 390, height: 800 });
  await panel.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  const policy = panel.getByRole("link", { name: "Privacy policy" });
  assert.equal(await policy.getAttribute("href"), "https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md");
  const button = name => panel.getByRole("button", { name, exact: true });
  const password = panel.locator('[name="password"]');
  await panel.getByRole("checkbox").check();
  await password.fill(passphrase);
  await panel.locator('[name="confirm"]').fill(passphrase);
  await button("Encrypt local vault").click();
  await panel.getByRole("heading", { name: "Credentials", exact: true }).waitFor();

  const site = await context.newPage();
  site.on("pageerror", e => console.error("Site", e.message));
  await site.route("**/*", route => route.fulfill({ contentType: "text/html",
    body: '<title>Test RP</title><input autocomplete="username"><input type="password">' }));
  await site.addInitScript(() => {
    if (!navigator.credentials) return;
    window.before = navigator.credentials.get = async () => { throw new DOMException("Browser provider", "NativeFallback"); };
  });
  await site.goto(origin + "/login?private=never-forward#secret");
  await site.bringToFront();
  const observed = await panel.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return [typeof tab.url, await chrome.tabs.sendMessage(tab.id,
      { type: "FROM_EXTENSION", action: "readOrigin" }, { frameId: 0 })];
  });
  assert.deepEqual(observed, ["undefined", origin]);
  const connected = () => site.waitForFunction(() => navigator.credentials.get !== window.before);
  const disconnected = () => site.waitForFunction(() => navigator.credentials.get === window.before);
  const dialog = panel.getByRole("alertdialog");
  const mode = panel.getByRole("combobox", { name: "Passkey prompts" });
  await connected();
  const { request, result } = relyingParty(site);
  const approve = async (label, value = passphrase) => {
    const field = panel.getByLabel("Local vault passphrase", { exact: true });
    await field.fill(value);
    assert.equal(await field.getAttribute("type"), "password");
    await button("Show local vault passphrase").click();
    assert.equal(await field.getAttribute("type"), "text");
    assert.equal(await field.inputValue(), value);
    await button("Hide local vault passphrase").click();
    await button(label).click();
  };
  await request("get", null, "example.org");
  assert.equal(await result(), "NotAllowedError");
  await request("get");
  await button("Use browser instead").click();
  assert.equal(await result(), "NativeFallback");
  // Automatic handling is independent of the current panel screen.
  await button("Settings").click();
  await button("Passkeys").click();
  await mode.waitFor();
  assert.equal(await mode.inputValue(), "automatic");
  await panel.getByText("Panel only", { exact: true }).waitFor();
  await panel.setViewportSize({ width: 320, height: 410 });
  await request("create");
  await dialog.getByText(origin, { exact: true }).waitFor();
  await button("Save passkey").waitFor();
  assert.equal(await dialog.evaluate(() => document.activeElement.textContent), "Deny");
  assert(await dialog.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const site = el.querySelector("#passkey-site").getBoundingClientRect();
    const deny = document.activeElement.getBoundingClientRect();
    return document.activeElement.autofocus && site.top >= bounds.top && site.bottom <= deny.top && deny.bottom + 4 <= bounds.bottom &&
      document.elementFromPoint(deny.x + 8, deny.y + 8) === document.activeElement;
  }), "Keep the request origin and focused Deny action visible after loading logins");
  // A 480 or 640 px panel at 200% zoom leaves 240 or 320 CSS pixels.
  for (const width of [320, 240]) {
    await panel.setViewportSize({ width, height: 410 });
    await checkReviewAction(panel, "Deny");
    await checkReviewAction(panel, "Use browser instead");
    await panel.keyboard.press("Shift+Tab");
    assert(await button("Use browser instead").evaluate(el => document.activeElement === el));
    await panel.keyboard.press("Tab");
    assert(await button("Deny").evaluate(el => document.activeElement === el));
  }
  assert(await dialog.getByRole("heading").evaluate(title => {
    title.focus();
    return document.activeElement === title && title.tabIndex === -1;
  }), "The request heading must accept screen reader focus without adding a tab stop");
  await panel.keyboard.press("Escape");
  assert.equal(await result(), "NotAllowedError");
  await panel.setViewportSize({ width: 390, height: 800 });
  await mode.waitFor();
  await button("Vault").click();
  await panel.getByRole("button", { name: /^All sites \(/ }).click();
  await request("create");
  await button("Save passkey").waitFor();
  if (process.env.PANEL_SCREENSHOTS) {
    await panel.setViewportSize({ width: 360, height: 900 });
    await panel.screenshot({ path: resolve(process.env.PANEL_SCREENSHOTS, "passkey.png"), fullPage: true });
  }
  await panel.setViewportSize({ width: 320, height: 410 });
  await approve("Save passkey", "wrong passphrase");
  await panel.getByRole("alert").filter({ hasText: /Could not verify or complete/ }).waitFor();
  assert(await dialog.evaluate(el => {
    const input = el.querySelector('[name="passphrase"]');
    const error = el.querySelector('[role="alert"]');
    return document.activeElement === input && !input.value && input.getAttribute("aria-describedby") === error.id &&
      input.getBoundingClientRect().top >= el.getBoundingClientRect().top &&
      error.getBoundingClientRect().bottom <= el.querySelector(".review-actions").getBoundingClientRect().top;
  }), "After failed verification, focus the empty retry field with the full error in view");
  await panel.setViewportSize({ width: 390, height: 800 });
  assert.equal(await panel.evaluate(async () => (await chrome.storage.local.get("pendingCreds")).pendingCreds), undefined);
  await approve("Save passkey");
  const created = await result();
  assert.equal(created.clientExtensionResults.credProps.rk, true);
  const key = createPublicKey({ key: bytes(created.response.publicKey), format: "der", type: "spki" });
  const nameInput = site.locator('input[autocomplete="username"]');
  const passwordInput = site.locator('input[type="password"]');
  await passwordInput.fill("unchanged");
  await button("Fill username").click();
  await panel.getByText(/Username filled/).waitFor();
  assert.equal(await nameInput.inputValue(), "alice");
  assert.equal(await passwordInput.inputValue(), "unchanged");
  assert.equal(await dialog.count(), 0);
  await site.evaluate(() => {
    document.querySelector("input[type=password]").remove();
    const input = document.querySelector("input");
    input.removeAttribute("autocomplete");
    input.placeholder = "example_username";
    input.value = "";
  });
  await button("Fill username").click();
  await site.waitForFunction(() => document.querySelector("input").value === "alice");
  await site.evaluate(() => {
    document.body.innerHTML = '<input autocomplete="username"><input type="password">';
  });
  console.log("PASS explicit passkey username fill on single-field and mixed forms, no automatic sign-in");
  await site.goto("https://example.test");
  await button("This site (1)").waitFor();
  await button("Fill username").waitFor();
  await site.goto("https://another.example.test");
  await button("This site (0)").waitFor();
  await expandLogin(panel);
  await button("Add this site").click();
  await button("This site (1)").waitFor();
  assert.equal(await nameInput.inputValue(), "");
  await button("Fill username").click();
  await site.waitForFunction(() => document.querySelector("input").value === "alice");
  assert.equal(await passwordInput.inputValue(), "");
  await connected();
  await request("get", created.id, "another.example.test");
  await panel.getByText("No matching passkeys in this vault.").waitFor();
  await button("Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await site.goto("https://example.test.unrelated.test");
  await button("This site (0)").waitFor();
  await expandLogin(panel);
  await panel.getByText(/outside the passkey’s domain/).waitFor();
  assert.equal(await button("Add this site").count(), 0);
  await site.goto(origin);
  await button("This site (1)").waitFor();
  await connected();
  console.log("PASS passkey domain match and explicit subdomain link without changing the RP");
  await expandLogin(panel);
  await panel.getByText(/Passkey · example.test/).waitFor();
  await request("create", created.id);
  await panel.getByText("This passkey is already registered.").waitFor();
  await button("Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await request("get", created.id);
  await button("Sign in").waitFor();
  await site.evaluate(() => window.abort.abort());
  assert.equal(await result(), "AbortError");
  await button("Sign in").waitFor({ state: "hidden" });

  // A pending approval is bound to one document.
  await request("get", created.id);
  await button("Sign in").waitFor();
  const other = await context.newPage();
  await other.bringToFront();
  await disconnected();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await result(), "NotAllowedError");
  await other.close();
  await site.bringToFront();
  await connected();
  await site.reload();
  await connected();
  await request("get", created.id);
  await button("Sign in").waitFor();
  await panel.evaluate(() => window.dispatchEvent(new Event("keyvault-lock")));
  await disconnected();
  assert.equal(await result(), "NotAllowedError");
  await dialog.waitFor({ state: "hidden" });
  await password.fill(passphrase);
  await button("Unlock").click();
  await connected();
  await request("get", created.id);
  await approve("Sign in");
  const signed = await result();
  assert.equal(signed.id, created.id);
  const authData = bytes(signed.response.authenticatorData);
  const clientData = bytes(signed.response.clientDataJSON);
  assert.equal(JSON.parse(clientData).origin, origin);
  assert.deepEqual(authData.subarray(0, 32), hash("example.test"));
  assert.equal(authData[32], 0x0d);
  assert(verify("sha256", Buffer.concat([authData, hash(clientData)]), key, bytes(signed.response.signature)));
  // Keep the panel in front during edits so Chromium can render it.
  await panel.bringToFront();
  // Add OTP to the passkey-only login, then verify editing preserves both.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  await expandLogin(panel);
  await button("Edit login").click();
  const setup = panel.getByLabel("Authenticator", { exact: true });
  await setup.fill("bad key 123");
  assert(await button("Update credential").isDisabled());
  await setup.fill("otpauth://hotp/alice?secret=" + secret + "&counter=0");
  assert.equal(await panel.locator("#password-input").inputValue(), "");
  await button("Update credential").click();
  await expandLogin(panel);
  await button("Generate code").click();
  await panel.getByText("755224", { exact: true }).waitFor();
  await button("Next code").click();
  await panel.getByText("287082", { exact: true }).waitFor();
  await expandLogin(panel);
  await button("Edit login").click();
  await panel.getByText(/Next counter 2/).waitFor();
  await setup.fill(secret);
  await button("Update credential").click();
  await expandLogin(panel);
  await panel.getByText(/TOTP · /).waitFor();
  await button("Copy one-time code").waitFor();
  assert.match(await button("Copy one-time code").innerText(), /^\d{6}$/);
  await expandLogin(panel);
  await panel.getByText(/Passkey · example.test/).waitFor();
  const disk = await panel.evaluate(() => chrome.storage.local.get(null));
  assert.equal(disk.pendingCreds.sealed, 1);
  assert(!JSON.stringify(disk).includes("alice"));
  assert(!JSON.stringify(disk).includes(secret));
  await expandLogin(panel);
  await button("Edit login").click();
  await button("Remove").first().click();
  await button("Update credential").click();
  await expandLogin(panel);
  await panel.getByText(/Passkey · example.test/).waitFor();
  assert.equal(await button("Copy one-time code").count(), 0);
  // Delete the login and ensure that its old private key is no longer offered.
  await button("Delete login").click();
  await button("Confirm delete").click();
  await button("Edit login").waitFor({ state: "hidden" });
  await site.bringToFront();
  await connected();
  await request("get", created.id);
  await panel.getByText("No matching passkeys in this vault.").waitFor();
  await button("Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await button("New login").click();
  await panel.locator("#username").fill("alice");
  await setup.fill(secret);
  await panel.getByLabel("Code type").selectOption("hotp");
  await panel.getByLabel("Next counter").fill("1");
  await button("Add credential").click();
  await expandLogin(panel);
  await button("Generate code").click();
  await panel.getByText("287082", { exact: true }).waitFor();
  await connected();
  await request("create");
  await approve("Save passkey");
  const linked = await result();
  assert.notEqual(linked.id, created.id);
  await expandLogin(panel);
  await panel.getByText(/Passkey · example.test/).waitFor();
  assert.equal(await button("Edit login").count(), 1);
  await panel.getByText("HOTP", { exact: true }).waitFor();
  console.log("Verified OTP setup, HOTP advancement, replacement with TOTP and removal.");
  console.log("Verified registration, cancellation, lock, encrypted persistence and ES256 assertion.");
  await expandLogin(panel);
  await button("Edit login").click();
  await panel.locator("#password-input").fill("example only");
  await button("Update credential").click();
  await button("Fill login").click();
  await site.waitForFunction(() => document.querySelector("input[type=password]").value === "example only");
  assert.equal(await site.locator("[autocomplete=username]").inputValue(), "alice");
  for (const destination of ["https://other.example.test", "http://login.example.test"]) {
    await site.goto(destination);
    await button("Fill login").waitFor({ state: "hidden" });
    assert.equal(await button("Fill username").count(), 0);
    assert.equal(await site.locator("input[type=password]").inputValue(), "");
  }
  await site.goto(origin);
  await button("Fill login").waitFor();
  console.log("Verified release permissions, origin-only matching and HTTPS fill after navigation.");
  await button("Settings").click();
  await button("Passkeys").click();
  await mode.selectOption("disabled");
  await disconnected();
  await request("get", linked.id);
  assert.equal(await result(), "NativeFallback");
  await panel.reload();
  await password.fill(passphrase);
  await button("Unlock").click();
  await button("Passkeys").click();
  await mode.waitFor();
  assert.equal(await mode.inputValue(), "disabled");
  await disconnected();
  await mode.selectOption("manual");
  await button("Vault").click();
  await button("Use passkeys on this tab").waitFor();
  await disconnected();
  await button("Use passkeys on this tab").click();
  await connected();
  await request("get", linked.id);
  await button("Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await button("Stop").click();
  await disconnected();
  await button("Settings").click();
  await button("Passkeys").click();
  await mode.selectOption("automatic");
  await connected();
  console.log("Verified automatic prompts, denial, tab switches, reload, lock and passkey settings.");
  await button("Change protection").click();
  await button("No passphrase").click();
  await panel.getByRole("checkbox", { name: /I understand this browser/ }).check();
  await password.fill(passphrase);
  await button("Remove passphrase").click();
  await button("Add passphrase").waitFor();
  await button("Vault").click();
  await connected();
  await request("get", linked.id);
  await panel.getByText(/This site requires verification/).waitFor();
  assert.equal(await button("Sign in").count(), 0);
  await button("Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await request("get", linked.id, "example.test", "preferred");
  await button("Sign in").click();
  const presence = await result();
  assert.equal(presence.id, linked.id);
  assert.equal(bytes(presence.response.authenticatorData)[32], 0x09);
  await expandLogin(panel);
  await button("Edit login").click();
  await panel.locator("#password-input").waitFor();
  assert.equal(await panel.locator("#password-input").inputValue(), "example only");
  console.log("Verified passphrase-free confirmation and required-verification fallback.");
  await button("Cancel").click();
  await panel.bringToFront();
  const files = async () => {
    await button("Settings").click();
    await button("Import and export").click();
  };
  await files();
  const pending = panel.waitForEvent("download");
  await button("Export encrypted JSON").click();
  const stream = await (await pending).createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const buffer = Buffer.concat(chunks);
  for (const marker of ["alice", "example only", secret, linked.id]) assert(!buffer.includes(marker));
  await button("Vault").click();
  await expandLogin(panel);
  await button("Delete login").click();
  await button("Confirm delete").click();
  await button("All sites (0)").waitFor();
  await files();
  const restore = (data = buffer) => panel.getByLabel("Select encrypted JSON").setInputFiles({
    name: "logins.json", mimeType: "application/json", buffer: data,
  });
  const damaged = JSON.parse(buffer.toString());
  const replacement = damaged.ciphertext.startsWith("A") ? "B" : "A";
  damaged.ciphertext = replacement + damaged.ciphertext.slice(1);
  await restore(Buffer.from(JSON.stringify(damaged)));
  await panel.getByRole("alert").filter({ hasText: "Decryption failed" }).waitFor();
  await restore();
  await panel.getByText("Imported 1. Skipped 0 duplicates.").waitFor();
  await restore();
  await panel.getByText("Imported 0. Skipped 1 duplicates.").waitFor();
  await button("Vault").click();
  await expandLogin(panel);
  await button("Generate code").click();
  await panel.getByText("359152", { exact: true }).waitFor();
  await site.bringToFront();
  await connected();
  await request("get", linked.id, "example.test", "preferred");
  await button("Sign in").click();
  const recovered = await result();
  assert.equal(recovered.id, linked.id);
  const originalKey = createPublicKey({ key: bytes(linked.response.publicKey), format: "der", type: "spki" });
  const signedBytes = Buffer.concat([
    bytes(recovered.response.authenticatorData), hash(bytes(recovered.response.clientDataJSON)),
  ]);
  assert(verify("sha256", signedBytes, originalKey, bytes(recovered.response.signature)));
  await expandLogin(panel);
  await button("Edit login").click();
  assert.equal(await panel.locator("#password-input").inputValue(), "example only");
  console.log("PASS F04 encrypted JSON recovered HOTP counter and usable passkey without duplicates");
  migration = { vaultKey, buffer, original: linked };
} finally {
  await context.close();
}

await recoverInFreshProfile(migration);

// Only the synthetic backup and its vault key cross the profile boundary.
async function recoverInFreshProfile({ vaultKey, buffer, original }) {
  const { ctx, extensionId } = await extensionProfile("", 20000);
  try {
    const panel = ctx.pages()[0];
    const base = "chrome-extension://" + extensionId;
    await panel.goto(base + "/manifest.json");
    await panel.evaluate(jwk => chrome.storage.local.set({ step: "3", passkeyPopup: "false", jwk }), vaultKey);
    await panel.goto(base + "/side_panel/index.html");
    const button = name => panel.getByRole("button", { name, exact: true });
    await button("No passphrase").click();
    await panel.getByRole("checkbox").check();
    await button("Continue without passphrase").click();
    await button("Settings").click();
    await button("Import and export").click();
    await panel.getByLabel("Select encrypted JSON").setInputFiles({
      name: "logins.json", mimeType: "application/json", buffer,
    });
    await panel.getByText("Imported 1. Skipped 0 duplicates.").waitFor();
    await button("Vault").click();
    await expandLogin(panel);
    await button("Generate code").click();
    await panel.getByText("359152", { exact: true }).waitFor();
    const site = await ctx.newPage();
    await site.route("**/*", route => route.fulfill({ contentType: "text/html", body: '<title>Test RP</title><input autocomplete="username"><input type="password">' }));
    await site.goto(origin);
    await site.bringToFront();
    await site.waitForFunction(() => Object.hasOwn(navigator.credentials, "get"));
    const { request, result } = relyingParty(site);
    const account = panel.getByRole("alertdialog").getByRole("combobox");
    const sign = async (registration, username) => {
      await button("Sign in").click();
      const assertion = await result();
      verifyAccount(registration, assertion, origin, username);
    };
    const get = id => request("get", id, "example.test", "preferred");
    // Simulate the password step before the RP requests a separate second factor.
    await button("Fill login").click();
    await site.waitForFunction(() => document.querySelector("input[type=password]").value === "example only");
    assert.equal(await site.locator("[autocomplete=username]").inputValue(), "alice");
    assert.equal(await panel.getByRole("alertdialog").count(), 0);
    await get(original.id);
    await sign(original, "alice");
    console.log("PASS E12 clean profile restored HOTP and answered a fresh challenge with the original key");

    await request("create", null, "example.test", "preferred", "bob");
    assert.equal(await account.inputValue(), "new");
    await button("Save passkey").click();
    const bob = await result();
    await get();
    await account.selectOption(bob.id);
    assert.equal(await account.locator("option").count(), 2);
    await sign(bob, "bob");
    await get(original.id);
    assert.equal(await account.inputValue(), original.id);
    assert.equal(await account.locator("option").count(), 1);
    await sign(original, "alice");
    console.log("PASS E09 selected account and RP allow list returned the corresponding handle and signature");

    // Remove only Alice's key and keep her other sign-in methods.
    const expandAlice = async () => {
      await panel.getByRole("button", { name: /^All sites \(/ }).click();
      const siteGroup = panel.locator("section h2 button").filter({ hasText: "login.example.test" });
      if (await siteGroup.getAttribute("aria-expanded") === "false") await siteGroup.click();
      const alice = panel.locator("article h3 button").filter({ hasText: "alice" });
      if (await alice.getAttribute("aria-expanded") === "false") await alice.click();
    };
    await expandAlice();
    await button("Edit login").click();
    assert.equal(await panel.locator("#password-input").inputValue(), "example only");
    const passkeys = panel.locator("section").filter({ has: panel.getByRole("heading", { name: "Passkeys" }) });
    const remove = passkeys.getByRole("button", { name: "Remove" });
    await remove.click();
    await passkeys.getByRole("button", { name: "Undo" }).click();
    await remove.click();
    await button("Update credential").click();
    await expandAlice();
    await button("Generate code").click();
    await panel.getByText("969429", { exact: true }).waitFor();
    await get(original.id);
    await panel.getByText("No matching passkeys in this vault.").waitFor();
    await button("Deny").click();
    assert.equal(await result(), "NotAllowedError");
    await get(bob.id);
    await sign(bob, "bob");
    console.log("PASS E12 removed only the restored passkey and retained the next HOTP and other account");
  } finally { await ctx.close(); }
}
