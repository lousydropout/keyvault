import { expandLogin } from "./login-card.mjs";
// Synthetic HOTP and local vault only. Block external requests.
import { extensionProfile } from "./extension-profile.mjs";
import assert from "node:assert/strict";

const { ctx, extensionId } = await extensionProfile("", 20000);
const errors = [];
ctx.on("weberror", error => errors.push(error.error().message));
try {
  const panel = ctx.pages()[0];
  await panel.goto("chrome-extension://" + extensionId + "/manifest.json");
  await panel.evaluate(() => chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([{
    type: 0, version: 1, isDeleted: false, timestamp: 1234, id: 123,
    url: "https://mail.example.test", username: "alex", password: "old-test-password", description: "Existing note",
    otp: { type: "hotp", digits: 6, algorithm: "SHA1", counter: "0", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" },
  }]) }));
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  const pass = "synthetic vault test passphrase";
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(pass);
  await panel.locator("[name=confirm]").fill(pass);
  await panel.getByRole("button", { name: "Encrypt local vault" }).click();
  await expandLogin(panel);
  async function checkTargets(page, label) {
    for (const width of [240, 320]) {
      await page.setViewportSize({ width, height: 410 });
      const action = page.getByRole("button", { name: label, exact: true });
      await action.evaluate(el => el.scrollIntoView({ block: "center" }));
      const code = await action.boundingBox();
      const qr = await page.getByRole("button", { name: "Show setup QR" }).boundingBox();
      assert(code.width >= 24 && code.height >= 24 && code.y + code.height + 4 <= qr.y,
        label + " needs a distinct target above Show setup QR at " + width + " CSS px");
    }
    await page.setViewportSize({ width: 320, height: 760 });
  }
  await checkTargets(panel, "Generate code");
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
  async function hold(page, label = "Generate code") {
    await page.evaluate(() => {
      const sign = crypto.subtle.sign.bind(crypto.subtle);
      crypto.subtle.sign = async (...args) => {
        const result = await sign(...args);
        if (args[0] === "HMAC") {
          crypto.subtle.sign = sign;
          await new Promise(resolve => { window.resumeCode = resolve; });
        }
        return result;
      };
    });
    await page.getByRole("button", { name: label }).click();
    await page.waitForFunction(() => !!window.resumeCode);
  }
  await Promise.all([hold(panel), hold(second)]);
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
  await checkTargets(fresh, "Next code");
  console.log("Concurrent HOTP requests issued one code and persisted one advance.");

  // Hold the HMAC across a real lock and unlock in the same panel document.
  const queue = () => fresh.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const before = await queue();
  await hold(fresh, "Next code");
  await fresh.getByRole("button", { name: "Lock vault" }).click();
  await fresh.locator("[name=password]").fill(pass);
  await fresh.getByRole("button", { name: "Unlock", exact: true }).click();
  await expandLogin(fresh);
  await fresh.evaluate(async () => {
    window.resumeCode();
    await new Promise(resolve => setTimeout(resolve, 0));
    await navigator.locks.request("keyvault:storage:local:credsByUrl", async () => {});
  });
  assert(JSON.stringify(await queue()) === JSON.stringify(before), "Lock must cancel pending generation before reservation");
  await generate(fresh);
  await fresh.getByText("359152", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS E06 lock interrupted generation and preserved the next HOTP for retry");
} finally {
  await ctx.close();
}
