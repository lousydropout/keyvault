// Optional rehearsal with an unpacked 0.5.0 build and the build under test.
// Only the unpacked extension files change between launches of this temporary profile.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { extensionProfile } from "./extension-profile.mjs";
import { expandLogin } from "./login-card.mjs";
import { observePanel, relyingParty, verifyAccount } from "./passkey-rp.mjs";

const previous = process.env.KEYVAULT_LEGACY_DIST;
assert(previous, "Set KEYVAULT_LEGACY_DIST to the extracted 0.5.0 ZIP");
const current = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const dir = await mkdtemp(join(tmpdir(), "keyvault-auth-upgrade-"));
const dist = join(dir, "extension");
const origin = "https://login.example.test";
const pass = "synthetic upgrade passphrase";
let originalId, registration;

async function run(old) {
  await rm(dist, { recursive: true, force: true });
  await cp(old ? previous : current, dist, { recursive: true });
  const { ctx, extensionId } = await extensionProfile(join(dir, "profile"), 20000, undefined, dist);
  try {
    const panel = ctx.pages()[0];
    const base = "chrome-extension://" + extensionId;
    await panel.goto(base + "/manifest.json");
    assert.equal(await panel.evaluate(() => chrome.runtime.getManifest().version), old ? "0.5.0" : "0.7.0");
    if (old) {
      originalId = extensionId;
      await panel.evaluate(url => chrome.storage.local.set({
        step: "3", pendingCreds: JSON.stringify([{
          type: 0, version: 1, id: 17, timestamp: 1, isDeleted: false, url, username: "alice",
          password: "synthetic", description: "upgrade",
          otp: { type: "hotp", algorithm: "SHA1", digits: 6, counter: "0", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" },
        }]),
      }), origin);
    } else {
      assert.equal(extensionId, originalId);
    }
    await panel.goto(base + "/side_panel/index.html");
    const click = name => panel.getByRole("button", { name, exact: true }).click();
    if (old) {
      await panel.getByRole("checkbox").check();
      await panel.locator("[name=confirm]").fill(pass);
    }
    await panel.locator("[name=password]").fill(pass);
    await click(old ? "Encrypt local vault" : "Unlock");
    if (!old) await expandLogin(panel);
    await click("Generate code");
    await panel.getByText(old ? "755224" : "287082", { exact: true }).waitFor();
    if (!old) await observePanel(panel, origin);
    const site = await ctx.newPage();
    await site.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<title>Test RP</title>" }));
    await site.goto(origin);
    await site.bringToFront();
    const { request, result } = relyingParty(site);
    if (old) {
      await click("Use passkeys on this tab");
      await panel.getByText(/Ready\. Create/).waitFor();
      await request("create");
      await panel.getByLabel("Local vault passphrase", { exact: true }).fill(pass);
      await click("Save passkey");
      registration = await result();
      assert.equal(registration.type, "public-key");
      console.log("PASS 0.5.0 issued counter zero and registered a passkey");
    } else {
      await panel.waitForFunction(() => window.panelReady);
      await request("get", registration.id);
      await panel.getByLabel("Local vault passphrase", { exact: true }).fill(pass);
      await click("Sign in");
      const assertion = await result();
      verifyAccount(registration, assertion, origin, "alice");
      assert.equal(Buffer.from(assertion.response.authenticatorData, "base64url")[32] & 5, 5);
      console.log("PASS E06/E12 0.7.0 issued counter one and verified a fresh assertion with the 0.5.0 public key");
    }
    const disk = await panel.evaluate(() => chrome.storage.local.get("pendingCreds"));
    assert.equal(disk.pendingCreds.sealed, 1);
    assert(!JSON.stringify(disk).includes("GEZDGNBV"));
  } finally { await ctx.close(); }
}
try {
  await run(true);
  await run(false);
} finally { await rm(dir, { recursive: true, force: true }); }
