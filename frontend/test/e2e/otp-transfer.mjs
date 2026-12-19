import { expandLogin } from "./login-card.mjs";
// Run against the Chrome build. All accounts and images are synthetic.
import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const require = createRequire(resolve("browser-extension/package.json"));
const encode = require("qr").default;
const decode = require("qr/decode.js").default;
const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
  args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
ctx.setDefaultTimeout(12000);
const errors = [];
ctx.on("weberror", error => errors.push(error.error().message));
try {
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
  const panel = ctx.pages()[0];
  const button = name => panel.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const queue = () => worker.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const website = "otpauth://hotp/Store:alex?secret=JBSWY3DPEHPK3PXP&counter=9007199254740993&digits=8&algorithm=SHA256";
  const transfer = "otpauth-migration://offline?data=ChwKCjEyMzQ1Njc4OTASBGFsZXgaAkhRIAEoATACEAEYAShN";
  const image = text => encode(text, "data-url", { scale: 5, border: 4 });
  const scan = text => panel.getByLabel("Choose QR image").setInputFiles({
    name: "qr.gif", mimeType: "image/gif", buffer: Buffer.from(image(text).split(",")[1], "base64"),
  });
  await worker.evaluate(async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt","decrypt"]);
    await chrome.storage.local.set({ step: "3", jwk: JSON.stringify(await crypto.subtle.exportKey("jwk", key)),
      pendingCreds: JSON.stringify([{ type: 0, version: 1, isDeleted: false, timestamp: 1234, id: 123,
        url: "https://mail.example.test", username: "alex", password: "synthetic", description: "Keep this note" }]) });
  });
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const snapshot = async name => {
    if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({
      path: resolve(process.env.PANEL_SCREENSHOTS, name + ".png"), fullPage: true, animations: "disabled",
    });
  };
  const pass = "synthetic vault test passphrase";
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(pass);
  await panel.locator("[name=confirm]").fill(pass);
  await click("Encrypt local vault");
  await click("Settings");
  await click("Import and export");
  const before = await queue();
  await click("Transfer authenticators");
  await panel.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      window.grant = () => resolve(window.late = document.createElement("canvas").captureStream());
    });
  });
  await click("Camera");
  await click("Cancel scan");
  await panel.evaluate(() => window.grant());
  await panel.waitForFunction(() => !window.late.active);
  await snapshot("authenticator-transfer");
  await scan("https://invalid.example.test");
  await panel.getByText(/QR is invalid/).waitFor();
  await scan(transfer);
  await panel.getByLabel("Save HQ alex").selectOption("123");
  await snapshot("authenticator-review");
  assert.deepEqual(await queue(), before);
  await click("Save 1 authenticator");
  await click("Done");
  await click("Transfer authenticators");
  await scan(transfer);
  await panel.getByText(/Duplicate key/).waitFor();
  assert(await button("Save 0 authenticators").isDisabled());
  await click("Start over");

  // Exercise live capture and track shutdown without camera or desktop access.
  await panel.evaluate(async url => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext("2d").drawImage(img, 0, 0);
    const timer = setInterval(() => {
      if (window.testStream && !window.testStream.active) clearInterval(timer);
      else canvas.getContext("2d").drawImage(img, 0, 0);
    }, 150);
    navigator.mediaDevices.getDisplayMedia = async () => window.testStream = canvas.captureStream(10);
  }, image(website));
  await click("Scan tab");
  await panel.getByText(/HOTP · next 9007199254740993/).waitFor();
  assert.equal(await panel.evaluate(() => window.testStream.active), false);
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await click("Save 1 authenticator");
  await click("Done");
  await click("Transfer authenticators");
  const downloading = panel.waitForEvent("download");
  await click("Export authenticators");
  const bytes = await readFile(await (await downloading).path());
  assert.doesNotMatch(bytes.toString(), /alex|JBSWY|mail\.example|synthetic/);
  await panel.getByLabel("Authenticator backup").setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: bytes,
  });
  await button("Save 0 authenticators").waitFor();
  assert.equal(await panel.getByText(/Duplicate key/).count(), 2);
  await click("Vault");
  const card = panel.locator("article").filter({ hasText: "Authenticator · Store" });
  await expandLogin(panel, "Authenticator · Store");
  await card.getByLabel("Delete login").click();
  await click("Confirm delete");
  await card.waitFor({ state: "hidden" });
  await click("Settings");
  await click("Import and export");
  await click("Transfer authenticators");
  await panel.getByLabel("Authenticator backup").setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: bytes,
  });
  await panel.getByText(/HOTP · next 9007199254740993/).waitFor();
  assert.equal(await panel.getByText(/Duplicate key/).count(), 1);
  await click("Save 1 authenticator");
  await click("Done");
  await click("Vault");
  await expandLogin(panel, "Authenticator · Store");
  await card.getByText("Show setup QR").click();
  const canvas = card.getByLabel("Authenticator setup QR");
  await card.locator("[name=password]").fill("wrong passphrase");
  await click("Reveal for 30 seconds");
  await card.getByRole("alert").waitFor();
  assert.equal(await canvas.count(), 0);
  await card.locator("[name=password]").fill(pass);
  await click("Reveal for 30 seconds");
  await canvas.waitFor();
  const pixels = await canvas.evaluate(node => ({
    width: node.width, height: node.height,
    data: Array.from(node.getContext("2d").getImageData(0, 0, node.width, node.height).data),
  }));
  assert.equal(decode({ ...pixels, data: Uint8Array.from(pixels.data) }),
    "otpauth://hotp/Store:alex?secret=JBSWY3DPEHPK3PXP&issuer=Store&algorithm=SHA256&digits=8&counter=9007199254740993");
  await panel.keyboard.press("Escape");
  await canvas.waitFor({ state: "hidden" });
  await card.getByText("Show setup QR").click();
  await card.locator("[name=password]").fill(pass);
  await click("Reveal for 30 seconds");
  await canvas.waitFor();
  await panel.evaluate(() => window.dispatchEvent(new Event("blur")));
  await canvas.waitFor({ state: "hidden" });
  await card.getByLabel("Edit login").click();
  await click("Scan setup QR");
  await scan(website);
  await button("Scan setup QR").waitFor();
  assert.equal(await panel.locator("#otp-key").inputValue(), website);
  await panel.locator("#otp-key").fill(website.replace("9007199254740993", "1"));
  await panel.getByText(/older HOTP counter/).waitFor();
  assert(await button("Update credential").isDisabled());
  assert(!JSON.stringify(await queue()).includes("JBSWY"));
  // E04: a provider issues a fresh setup QR without exporting the old seed.
  // Verify independently against the synthetic issuer, including a time-step rollover.
  await click("Scan setup QR");
  await scan("otpauth://totp/Store:alex?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Store");
  await button("Scan setup QR").waitFor();
  await click("Update credential");
  await expandLogin(panel, "Authenticator · Store");
  const code = card.getByRole("button", { name: "Copy one-time code" });
  await code.waitFor();
  const observed = await code.innerText();
  const step = Math.floor(Date.now() / 30000);
  const accepted = [step, step - 1].map(counter => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac("sha1", "12345678901234567890").update(bytes).digest();
    return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6, "0");
  });
  assert(accepted.includes(observed), "Replacement code did not match the synthetic issuer");
  console.log("PASS E04 replacement enrollment using a fresh QR and independent issuer check");
  assert.deepEqual(errors, []);
  console.log("QR transfer, preview, duplicate prevention, capture cleanup, encrypted file and protected QR passed.");
} finally {
  await ctx.close();
}
