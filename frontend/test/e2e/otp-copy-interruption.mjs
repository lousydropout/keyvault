// KV-08. Keep synthetic codes in the test document and count writes only.
import assert from "node:assert/strict";
import { extensionProfile } from "./extension-profile.mjs";
import { expandLogin } from "./login-card.mjs";

const { ctx, extensionId } = await extensionProfile("", 20000);
let errors = 0;
ctx.on("weberror", () => { errors++; });
try {
  const panel = ctx.pages()[0];
  const base = "chrome-extension://" + extensionId;
  await panel.goto(base + "/manifest.json");
  await panel.evaluate(() => chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify([{
    type: 0, version: 1, isDeleted: false, timestamp: 1000, id: 1,
    url: "https://otp.example.test", username: "synthetic", password: "", description: "",
    otp: { type: "totp", period: 30, digits: 6, algorithm: "SHA1", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" },
  }]) }));
  await panel.goto(base + "/side_panel/index.html");
  // Keep the display in one time step so only an explicit copy needs a new calculation.
  await panel.clock.setFixedTime(new Date());
  await panel.evaluate(() => {
    window.copyCount = 0;
    navigator.clipboard.writeText = async () => { window.copyCount++; };
  });
  const pass = "synthetic vault test passphrase";
  const click = name => panel.getByRole("button", { name, exact: true }).click();
  const copy = panel.getByRole("button", { name: "Copy one-time code", exact: true });
  const unlock = async () => {
    await panel.locator("[name=password]").fill(pass);
    await click("Unlock");
    await panel.getByRole("button", { name: "Lock vault" }).waitFor();
  };
  await panel.getByRole("checkbox").check();
  for (const name of ["password", "confirm"]) await panel.locator("[name=" + name + "]").fill(pass);
  await click("Encrypt local vault");
  for (const action of ["Settings", "Lock vault", "idle deadline"]) {
    await expandLogin(panel);
    await copy.waitFor();
    await panel.evaluate(() => {
      const sign = crypto.subtle.sign.bind(crypto.subtle);
      crypto.subtle.sign = async (...args) => {
        const result = await sign(...args);
        if (args[0] === "HMAC") {
          crypto.subtle.sign = sign;
          await new Promise(resolve => { window.resumeCopy = resolve; });
        }
        return result;
      };
    });
    await copy.click();
    await panel.waitForFunction(() => !!window.resumeCopy);
    if (action === "idle deadline") {
      // Advance wall time without delivering the scheduled timeout or a wake event.
      await panel.clock.setFixedTime(new Date(await panel.evaluate(() => Date.now() + 300000)));
      assert(await copy.isVisible());
    } else {
      await click(action);
      await copy.waitFor({ state: "detached" });
      if (action === "Lock vault") await unlock();
      else await click("Vault");
    }
    const writes = await panel.evaluate(async () => {
      window.resumeCopy();
      delete window.resumeCopy;
      await new Promise(resolve => setTimeout(resolve, 0));
      return window.copyCount;
    });
    assert.equal(writes, 0, "Interrupted code copy reached the clipboard");
    if (action === "idle deadline") {
      await panel.evaluate(() => window.dispatchEvent(new Event("focus")));
      await panel.getByText("Unlock Keyvault", { exact: true }).waitFor();
      await unlock();
    }
    console.log("PASS KV-08 delayed copy cancelled on", action);
  }
  await expandLogin(panel);
  await copy.click();
  await panel.waitForFunction(() => window.copyCount > 0);
  assert.equal(await panel.evaluate(() => window.copyCount), 1);
  assert.equal(errors, 0);
  console.log("PASS KV-08 explicit retry made one simulated clipboard write");
} finally {
  await ctx.close();
}
