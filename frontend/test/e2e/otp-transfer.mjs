import { checkAccessibility } from "./accessibility.mjs";
import { expandLogin } from "./login-card.mjs";
// Run against the Chrome build. All accounts and images are synthetic.
import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { extensionProfile } from "./extension-profile.mjs";

const require = createRequire(resolve("browser-extension/package.json"));
const encode = require("qr").default;
const decode = require("qr/decode.js").default;
const website = "otpauth://hotp/Store:alex?secret=JBSWY3DPEHPK3PXP&counter=9007199254740993&digits=8&algorithm=SHA256";
// Loop a synthetic monochrome YUV420 frame through Chromium's camera pipeline.
const dir = await mkdtemp(resolve(tmpdir(), "keyvault-camera-"));
const camera = resolve(dir, "synthetic.y4m");
const pixels = encode(website, "raw", { scale: 8, border: 4 });
const side = pixels.length;
const frame = Buffer.concat([
  Buffer.from("YUV4MPEG2 W" + side + " H" + side + " F15:1 Ip A1:1 C420jpeg\nFRAME\n"),
  Buffer.from(pixels.flat().map(dark => dark ? 16 : 235)),
  Buffer.alloc(side * side / 2, 128),
]);
await writeFile(camera, frame);
const { ctx, extensionId } = await extensionProfile("", 12000, camera);
const errors = [];
ctx.on("weberror", error => errors.push(error.error().message));
try {
  const panel = ctx.pages()[0];
  await panel.goto("chrome-extension://" + extensionId + "/manifest.json");
  const button = name => panel.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const queue = () => panel.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const transfer = "otpauth-migration://offline?data=ChwKCjEyMzQ1Njc4OTASBGFsZXgaAkhRIAEoATACEAEYAShN";
  const image = text => encode(text, "data-url", { scale: 5, border: 4 });
  const scan = text => panel.getByLabel("Choose QR image").setInputFiles({
    name: "qr.gif", mimeType: "image/gif", buffer: Buffer.from(image(text).split(",")[1], "base64"),
  });
  await panel.evaluate(async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt","decrypt"]);
    await chrome.storage.local.set({ step: "3", jwk: JSON.stringify(await crypto.subtle.exportKey("jwk", key)),
      pendingCreds: JSON.stringify([{ type: 0, version: 1, isDeleted: false, timestamp: 1234, id: 123,
        url: "https://mail.example.test", username: "alex", password: "synthetic", description: "Keep this note" }]) });
  });
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  const snapshot = async name => {
    await checkAccessibility(panel, name);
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
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let denied = true;
    navigator.mediaDevices.getUserMedia = async options => {
      if (denied) {
        denied = false;
        throw new DOMException("Denied", "NotAllowedError");
      }
      window.cameraStream = await capture(options);
      return window.cameraStream;
    };
  });
  await click("Camera");
  await panel.getByRole("alert").filter({ hasText: /Scan stopped/ }).waitFor();
  assert.deepEqual(await queue(), before);
  await snapshot("camera-denied");
  await panel.evaluate(() => {
    if (window.cameraStream) throw Error("Denied capture returned a stream");
  });
  await click("Camera");
  await panel.getByText(/HOTP · next 9007199254740993/).waitFor();
  assert(await panel.evaluate(() => window.cameraStream.getVideoTracks()[0].readyState === "ended"));
  await click("Start over");
  assert.deepEqual(await queue(), before);
  console.log("PASS E02 synthetic camera QR preview stopped capture without saving");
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
  await panel.getByLabel("Choose QR image").setInputFiles("docs/reviews/2026-12-19-demos/synthetic-hotp.gif");
  await panel.getByLabel("Save Keyvault Demo alex").waitFor();
  await panel.getByText(/HOTP · next 42/).waitFor();
  await click("Start over");
  assert.deepEqual(await queue(), before);
  console.log("PASS E02 hands-on QR fixture recognized and discarded");
  await scan("https://invalid.example.test");
  await panel.getByText(/QR is invalid/).waitFor();
  // Two synthetic Google migration parts, each containing one OtpParameters.
  const part = (index, batch = 77) => {
    const account = Buffer.from(transfer.split("=")[1], "base64").subarray(0, 30);
    if (index) {
      account[4] = 90; // Different seed and account of the same encoded length.
      account.write("skip", 16);
    }
    const payload = Buffer.from([...account, 16, 1, 24, 2, 32, index, 40, batch]);
    return "otpauth-migration://offline?data=" + encodeURIComponent(payload.toString("base64"));
  };
  await scan(part(1));
  await panel.getByText(/Received 1 of 2/).waitFor();
  assert.equal(await panel.getByText("Review authenticators").count(), 0);
  await scan(part(0, 78));
  await panel.getByRole("alert").filter({ hasText: /same transfer/ }).waitFor();
  assert.deepEqual(await queue(), before);
  await scan(part(0));
  await panel.getByLabel("Save HQ alex").selectOption("123");
  await panel.getByLabel("Save HQ skip").selectOption("skip");
  await snapshot("authenticator-review");
  assert.deepEqual(await queue(), before);
  await click("Save 1 authenticator");
  await click("Done");
  await click("Transfer authenticators");
  console.log("PASS E03 out-of-order parts, mismatched batch rejection, attach and skip");
  await scan(transfer);
  await panel.getByText(/Duplicate key/).waitFor();
  assert(await button("Save 0 authenticators").isDisabled());
  await click("Start over");

  // Keep display capture entirely synthetic, including denied and interrupted sharing.
  const beforeTab = await queue();
  await panel.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      throw new DOMException("Cancelled", "NotAllowedError");
    };
  });
  await click("Scan tab");
  await panel.getByRole("alert").filter({ hasText: /Scan stopped/ }).waitFor();
  await panel.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.getContext("2d").fillRect(0, 0, 20, 20);
      return window.blankStream = canvas.captureStream(5);
    };
  });
  await click("Scan tab");
  await panel.waitForFunction(() => window.blankStream?.active);
  await panel.evaluate(() => window.blankStream.getVideoTracks()[0].dispatchEvent(new Event("ended")));
  await panel.getByRole("alert").filter({ hasText: /Scan stopped/ }).waitFor();
  assert(await panel.evaluate(() => !window.blankStream.active && !document.querySelector("video").srcObject));
  for (const action of ["Cancel scan", "Back to Settings"]) {
    await click("Scan tab");
    await panel.waitForFunction(() => window.blankStream?.active);
    await click(action);
    await panel.waitForFunction(() => !window.blankStream.active);
    assert.deepEqual(await queue(), beforeTab);
  }
  assert.equal(await button("Import and export").getAttribute("aria-expanded"), "true");
  await click("Transfer authenticators");
  console.log("PASS E02 denied tab capture, cancellation and navigation preserved the queue and released tracks");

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
  const damaged = JSON.parse(bytes);
  damaged.ciphertext = (damaged.ciphertext[0] === "A" ? "B" : "A") + damaged.ciphertext.slice(1);
  const beforeBackup = await queue();
  await panel.getByLabel("Authenticator backup").setInputFiles({
    name: "damaged.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(damaged)),
  });
  await panel.getByRole("alert").filter({ hasText: /intact authenticator backup/ }).waitFor();
  assert.equal(await panel.getByText("Review authenticators").count(), 0);
  assert.deepEqual(await queue(), beforeBackup);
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
  await click("Cancel export");
  assert.equal(await canvas.count(), 0);
  await card.getByText("Show setup QR").click();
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
  // A synthetic clipboard keeps issued codes off the host clipboard.
  await panel.evaluate(() => {
    window.copies = [];
    navigator.clipboard.writeText = async value => { window.copies.push(value); };
  });
  const code = card.getByRole("button", { name: "Copy one-time code" });
  const issuerCode = (counter, algorithm, key, digits) => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac(algorithm, key).update(bytes).digest();
    return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 10 ** digits).padStart(digits, "0");
  };
  const issued = issuerCode(9007199254740993n, "sha256", Buffer.from("48656c6c6f21deadbeef", "hex"), 8);
  await click("Generate code");
  await card.getByText(issued, { exact: true }).waitFor();
  const reserved = await queue();
  await code.click();
  await code.click();
  assert.deepEqual(await panel.evaluate(() => window.copies), [issued, issued]);
  assert.deepEqual(await queue(), reserved);
  await click("Settings");
  await click("Import and export");
  await click("Transfer authenticators");
  await panel.getByLabel("Authenticator backup").setInputFiles({
    name: "older.json", mimeType: "application/json", buffer: bytes,
  });
  await button("Save 0 authenticators").waitFor();
  assert.equal(await panel.getByText(/Duplicate key/).count(), 2);
  assert.deepEqual(await queue(), reserved);
  await click("Vault");
  await expandLogin(panel, "Authenticator · Store");
  await card.getByLabel("Edit login").click();
  await card.waitFor({ state: "hidden" });
  await panel.getByText(/Next counter 9007199254740994/).waitFor();
  console.log("PASS E06 large restored counter, double copy and stale backup kept the next counter");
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
  await code.waitFor();
  const observed = await code.innerText();
  const step = Math.floor(Date.now() / 30000);
  const issue = counter => issuerCode(counter, "sha1", "12345678901234567890", 6);
  const accepted = [step, step - 1].map(issue);
  assert(accepted.includes(observed), "Replacement code did not match the synthetic issuer");
  console.log("PASS E04 replacement enrollment using a fresh QR and independent issuer check");
  const clock = async time => {
    await panel.clock.setFixedTime(new Date(time));
    await panel.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await card.getByText(issue(Math.floor(time / 30000)), { exact: true }).waitFor();
  };
  // Keep the correction inside the unlocked session. A jump back to 1970
  // predates the unlock and deliberately locks the vault.
  const boundary = step + 2;
  await clock(boundary * 30000 - 1);
  await clock(boundary * 30000);
  await clock(boundary * 30000 - 1);
  await clock(boundary * 30000);
  await code.click();
  assert.equal(await panel.evaluate(() => window.copies.at(-1)), issue(boundary));
  console.log("PASS E05 TOTP display and simulated copy at rollover and backward clock correction");
  await click("Settings");
  await click("Import and export");
  await click("Transfer authenticators");
  const beforeLock = await queue();
  await panel.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () =>
      window.lockStream = document.createElement("canvas").captureStream(5);
  });
  await click("Camera");
  await panel.waitForFunction(() => window.lockStream?.active);
  await click("Lock vault");
  await panel.getByText("Unlock Keyvault", { exact: true }).waitFor();
  await panel.waitForFunction(() => !window.lockStream.active);
  assert.deepEqual(await queue(), beforeLock);
  console.log("PASS E02 lock released the active simulated camera without changing the queue");
  assert.deepEqual(errors, []);
  console.log("QR transfer, preview, duplicate prevention, capture cleanup, encrypted file and protected QR passed.");
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
}
