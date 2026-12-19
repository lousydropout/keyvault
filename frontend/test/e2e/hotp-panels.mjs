import { expandLogin } from "./login-card.mjs";
// Synthetic HOTP and local vault only. Block external requests.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";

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
  await worker.evaluate(() => chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([{
    type: 0, version: 1, isDeleted: false, timestamp: 1234, id: 123,
    url: "https://mail.example.test", username: "alex", password: "old-test-password", description: "Existing note",
    otp: { type: "hotp", digits: 6, algorithm: "SHA1", counter: "0", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" },
  }]) }));
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const pass = "synthetic vault test passphrase";
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(pass);
  await panel.locator("[name=confirm]").fill(pass);
  await panel.getByRole("button", { name: "Encrypt local vault" }).click();
  await expandLogin(panel);
  const url = panel.url();
  async function reopen() {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.locator("[name=password]").fill(pass);
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expandLogin(page);
    return page;
  }
  const second = await reopen();
  await expandLogin(panel);
  const generate = page => page.getByRole("button", { name: "Generate code" }).click();
  // Hold both panels after computation so each started from counter zero.
  await Promise.all([panel, second].map(async page => {
    await page.evaluate(() => {
      const sign = crypto.subtle.sign.bind(crypto.subtle);
      crypto.subtle.sign = async (...args) => {
        const result = await sign(...args);
        if (args[0] === "HMAC") await new Promise(resolve => { window.resumeCode = resolve; });
        return result;
      };
    });
    await generate(page);
    await page.waitForFunction(() => !!window.resumeCode);
  }));
  await panel.evaluate(() => window.resumeCode());
  await panel.getByText("755224", { exact: true }).waitFor();
  await second.evaluate(() => window.resumeCode());
  await second.getByText(/Could not advance the counter/).waitFor();
  assert.equal(await second.getByText("755224", { exact: true }).count(), 0);
  await second.close();
  await panel.close();
  const fresh = await reopen();
  await generate(fresh);
  await fresh.getByText("287082", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Concurrent HOTP requests issued one code and persisted one advance.");
} finally {
  await ctx.close();
}
