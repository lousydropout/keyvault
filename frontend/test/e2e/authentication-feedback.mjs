// Synthetic local records and an intercepted RP. Run with KEYVAULT_DIST set to the extracted build.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { extensionProfile } from "./extension-profile.mjs";
import { relyingParty } from "./passkey-rp.mjs";

const encode = createRequire(resolve("browser-extension/package.json"))("qr").default;
const { ctx, extensionId } = await extensionProfile("", 12000);
const panel = ctx.pages()[0];
const accessibility = await ctx.newCDPSession(panel);
const button = (name, page = panel) => page.getByRole("button", { name, exact: true });
const press = key => panel.keyboard.press(key);
const focused = target => target.evaluate(el => el === document.activeElement);
const failures = [];
const check = (condition, label) => { if (!condition) failures.push(label); };

async function zoom(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(async () => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, 2));
  await page.waitForFunction(size => innerWidth === size.width / 2 && innerHeight === size.height / 2, { width, height });
}

// Traverse actual tab stops. A direct locator click could scroll a hidden error into view.
async function tabTo(target, key = "Tab") {
  await target.waitFor();
  for (let i = 0; i < 40; i++) {
    if (await focused(target)) return;
    await press(key);
  }
  throw Error("Keyboard did not reach " + target);
}
async function activate(name, key) {
  await tabTo(button(name), key);
  await press("Enter");
}

async function feedback(label, hasText, field) {
  const error = panel.getByRole("alert").filter({ hasText });
  await error.waitFor();
  // Let the focus and scroll changes caused by rendering the alert settle.
  await panel.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const [top, bottom, height] = await error.evaluate(el => {
    const r = el.getBoundingClientRect();
    return [r.top, r.bottom, innerHeight];
  });
  console.log(label, "alert bounds", top, bottom, "viewport height", height);
  check(top >= 0 && bottom <= height, label + " outside the viewport");
  const { nodes } = await accessibility.send("Accessibility.getFullAXTree");
  check(nodes.some(node => !node.ignored && node.role?.value === "alert" &&
    node.properties?.some(p => p.name === "live" && p.value.value === "assertive")), label + " missing live alert");
  if (field) {
    check(await focused(field), label + " lost focus");
    const id = await error.getAttribute("id");
    check(id && (await field.getAttribute("aria-describedby"))?.split(/\s+/).includes(id), label + " missing field description");
  }
}

try {
  const base = "chrome-extension://" + extensionId;
  await panel.goto(base + "/manifest.json");
  await panel.evaluate(() => {
    const login = { type: 0, version: 1, isDeleted: false, timestamp: 1234, username: "alex", password: "", description: "" };
    const otp = { digits: 6, algorithm: "SHA1", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" };
    return chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([
      { ...login, id: 1, url: "https://clock.test", otp: { ...otp, type: "totp", period: 30 } },
      { ...login, id: 2, url: "https://counter.test", otp: { ...otp, type: "hotp", counter: "0" } },
    ]) });
  });
  await panel.goto(base + "/side_panel/index.html");
  await panel.getByRole("checkbox").check();
  for (const name of ["password", "confirm"]) await panel.locator("[name=" + name + "]").fill("local synthetic testing only");
  await button("Encrypt local vault").click();
  await button("Lock vault").waitFor();
  await zoom(panel, 480, 820);
  await panel.bringToFront();
  await panel.getByRole("heading", { name: "Credentials", exact: true }).waitFor();
  const queue = () => panel.evaluate(async () => JSON.stringify(await chrome.storage.local.get("pendingCreds")));
  const before = await queue();
  await button("All sites (2)").and(panel.locator(":enabled")).waitFor();
  await activate("All sites (2)");
  await tabTo(panel.locator("article h2 button").filter({ hasText: "clock.test" }));
  await press("Enter");
  await activate("Show setup QR");
  const password = panel.getByLabel("Local vault passphrase", { exact: true });
  await tabTo(password);
  await panel.keyboard.type("incorrect");
  await press("Enter");
  await feedback("QR retry", /Verification failed/);
  // The shared export form owns focus recovery. Record it separately from QR layout.
  console.log("Shared export retry focus", await focused(password));
  assert.equal(await password.inputValue(), "");
  assert.equal(await panel.getByLabel("Authenticator setup QR").count(), 0);
  await activate("Cancel export");
  await activate("Edit login");
  const key = panel.locator("#otp-key");
  await tabTo(key);
  await panel.keyboard.type("!");
  await feedback("Invalid setup key", /valid Base32/, key);
  await press("Backspace");
  await panel.keyboard.type("JBSWY3DPEHPK3PXP");
  await tabTo(panel.getByRole("combobox", { name: "Code type" }));
  await press("ArrowDown");
  const counter = panel.getByRole("textbox", { name: "Next counter" });
  await tabTo(counter);
  await press("Control+a");
  await panel.keyboard.type("99999999999999999999");
  await feedback("Invalid counter", /HOTP counter/, counter);
  await tabTo(key, "Shift+Tab");
  await press("Control+a");
  await press("Backspace");
  await activate("Scan setup QR");
  await panel.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  await activate("Camera");
  await feedback("Camera denial", /Scan stopped/);
  check(await focused(button("Camera")), "Camera denial lost retry focus");
  await activate("Close scanner", "Shift+Tab");
  await activate("Cancel");
  await activate("Settings");
  await activate("Import and export");
  await activate("Transfer authenticators");

  // Two different multipart exports. Keep the first part and reject the mixed batch.
  for (const batch of [77, 78]) {
    const account = Buffer.from("ChwKCjEyMzQ1Njc4OTASBGFsZXgaAkhRIAEoATACEAEYAShN", "base64").subarray(0, 30);
    const payload = Buffer.from([...account, 16, 1, 24, 2, 32, batch - 77, 40, batch]);
    const link = "otpauth-migration://offline?data=" + encodeURIComponent(payload.toString("base64"));
    const image = encode(link, "data-url", { scale: 5, border: 4 });
    const opened = panel.waitForEvent("filechooser");
    await activate("QR image");
    await (await opened).setFiles({ name: "part.gif", mimeType: "image/gif", buffer: Buffer.from(image.split(",")[1], "base64") });
    if (batch === 77) await panel.getByText(/Received 1 of 2/).waitFor();
  }
  await feedback("Mixed transfer", /same transfer/);
  await activate("Start over");
  assert.equal(await queue(), before);

  const site = await ctx.newPage();
  await panel.close();
  await site.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<button>Continue</button>" }));
  await site.goto("https://signin.example.test");
  await site.waitForFunction(() => Object.hasOwn(navigator.credentials, "get"));
  const { request, result } = relyingParty(site);
  const opened = ctx.waitForEvent("page");
  await button("Continue", site).press("Enter");
  await request("get");
  const win = await opened;
  await win.getByText(/Passkey request from/).waitFor();
  // Playwright's default popup viewport overrides the worker's 420 by 600 window.
  await zoom(win, 420, 600);
  const deny = button("Deny", win);
  await button("Use browser instead", win).focus();
  await win.keyboard.press("Tab");
  assert(await focused(deny));
  const lines = await deny.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
  console.log("Locked popup Deny lines", lines);
  check(lines === 1, "Locked popup splits Deny");
  await win.keyboard.press("Space");
  assert.equal(await result(), "NotAllowedError");
  assert.deepEqual(failures, []);
  console.log("PASS OTP error visibility, scanner focus, cancellation and locked popup");
} finally {
  await ctx.close();
}
