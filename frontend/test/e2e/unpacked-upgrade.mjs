// Local rehearsal with both release ZIPs. Never open an existing browser profile.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { expandLogin } from "./login-card.mjs";

const temp = await mkdtemp(join(tmpdir(), "kv-upgrade-"));
const dist = join(temp, "extension");
const name = "pending@example.test";
const pass = "synthetic upgrade passphrase";
let original, originalKey;
async function run(version, path) {
  await rm(path, { recursive: true, force: true });
  execFileSync("unzip", ["-q", "browser-extension/packages/keyvault-chrome-" + version + ".zip", "-d", path]);
  const ctx = await chromium.launchPersistentContext(join(temp, "profile"), {
    channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
    args: ["--disable-extensions-except=" + path, "--load-extension=" + path, "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  ctx.setDefaultTimeout(8000);
  try {
    await ctx.route(/^https?:/, route => route.abort());
    const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    const old = version === "0.5.0";
    if (old) {
      original = id;
      originalKey = await worker.evaluate(async username => {
        const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
        await chrome.storage.local.set({
          step: "3", pubkey: JSON.stringify("0x" + "1".repeat(40)), enabledChainIds: "[8453]", chainId: "8453",
          jwk: JSON.stringify(await crypto.subtle.exportKey("jwk", key)),
          pendingCreds: JSON.stringify([{ id: 1, url: "example.test", username, password: "synthetic",
            description: "", version: 1, timestamp: 1000, type: 0, isDeleted: false }]),
        });
        return (await crypto.subtle.exportKey("jwk", key)).k;
      }, name);
    }
    const panel = ctx.pages()[0];
    const click = name => panel.getByRole("button", { name, exact: true }).click();
    await panel.goto("chrome-extension://" + id + "/side_panel/index.html");
    assert.equal(await panel.evaluate(() => chrome.runtime.getManifest().version), version);
    if (path !== dist) {
      assert.notEqual(id, original);
      await panel.getByText("Protect this browser").waitFor();
      assert.equal(await panel.evaluate(async () => !!(await chrome.storage.local.get("pendingCreds")).pendingCreds), false);
      console.log("PASS different path isolates extension storage");
      return;
    }
    assert.equal(id, original);
    if (old) {
      await panel.getByRole("checkbox").check();
      await panel.locator("[name=confirm]").fill(pass);
    }
    await panel.locator("[name=password]").fill(pass);
    await click(old ? "Encrypt local vault" : "Unlock");
    if (!old) await expandLogin(panel, "example.test");
    await panel.getByText(name, { exact: true }).first().waitFor();
    assert(await panel.evaluate(async () => (await chrome.storage.local.get("pendingCreds")).pendingCreds.sealed === 1));
    console.log("PASS encrypted pending login visible in", version);
    if (!old) {
      const downloads = [];
      panel.on("download", file => downloads.push(file.suggestedFilename()));
      await click("Settings");
      await click("Vault backup");
      await click("Download vault backup");
      await click("Cancel export");
      await click("Download vault backup");
      await panel.getByLabel("Local vault passphrase", { exact: true }).fill(pass);
      const ready = panel.waitForEvent("download");
      await click("Confirm download");
      const chunks = [];
      for await (const chunk of await (await ready).createReadStream()) chunks.push(chunk);
      assert.deepEqual(downloads, ["encryption_key.json"]);
      assert(originalKey && JSON.parse(Buffer.concat(chunks).toString()).k === originalKey, "Vault key changed");
      console.log("PASS C01 cancelled export then downloaded the original key after upgrade");
    }
  } finally {
    await ctx.close();
  }
}
try {
  await run("0.5.0", dist);
  await run("0.7.0", dist);
  await run("0.7.0", join(temp, "other"));
} finally {
  await rm(temp, { recursive: true, force: true });
}
