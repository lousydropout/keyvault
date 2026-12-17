// Smoke-test a Chrome upgrade in a temporary profile with synthetic data.
// Use PANEL_SCREENSHOTS to save optional previews. All remote services are mocked.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true,
  args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
context.setDefaultTimeout(12000);
const errors = [];
const passphrase = "synthetic local passphrase";
const name = "alexandra.very.long.account.name+test@example.test";
const repo = "demo-team/very-long-keyvault-backup-repository";
const otp = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(async ({ name, repo }) => {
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
  }, { name, repo });
  const panel = context.pages()[0];
  panel.on("pageerror", e => errors.push(e.message));
  await context.route(/^https?:/, async route => {
    const request = route.request();
    const host = new URL(request.url()).hostname;
    if (host === "api.github.com" && request.method() === "GET") return route.fulfill({ json: [] });
    if (["evm.astar.network", "mainnet.base.org", "localhost"].includes(host) && request.method() === "POST") {
      const rpc = request.postDataJSON();
      const result = ({ id }) => ({ jsonrpc: "2.0", id, result: "0x" + "0".repeat(64) });
      return route.fulfill({ json: Array.isArray(rpc) ? rpc.map(result) : result(rpc) });
    }
    return route.abort();
  });
  const button = label => panel.getByRole("button", { name: label, exact: true });
  const menu = async name => {
    await button("Tools").click();
    await panel.getByRole("menuitem", { name }).click();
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
      await panel.screenshot({ path: resolve(process.env.PANEL_SCREENSHOTS, label + ".png"), fullPage: true });
    }
  }
  await panel.setViewportSize({ width: 360, height: 900 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  await panel.getByText("Protect this browser").waitFor();
  await check("protect");
  await panel.getByRole("checkbox").check();
  await panel.locator('[name="password"]').fill(passphrase);
  await panel.locator('[name="confirm"]').fill(passphrase);
  await button("Encrypt local vault").click();
  await panel.getByText(name).waitFor();
  await panel.getByText("work-account").waitFor();
  const disk = await worker.evaluate(() => chrome.storage.local.get(null));
  for (const field of ["jwk", "credsByUrl", "pendingCreds", "githubRepos"]) assert.equal(disk[field].sealed, 1);
  for (const secret of [name, repo, "synthetic-token", "synthetic password"]) assert(!JSON.stringify(disk).includes(secret));
  await check("legacy");
  const search = panel.getByLabel("Search credentials");
  await search.fill("work-");
  assert.equal(await panel.getByRole("article").count(), 1);
  await search.fill("synthetic password");
  assert.equal(await panel.getByRole("article").count(), 0);
  await button("Clear search").click();
  await button("Edit login").first().click();
  await panel.getByLabel("Authenticator", { exact: true }).fill(otp);
  await button("Update credential").click();
  await button("Copy one-time code").waitFor();
  await check("vault");
  await button("New login").click();
  await panel.getByLabel("Authenticator", { exact: true }).waitFor();
  assert.equal(await panel.locator("#URL").inputValue(), "");
  await check("new-login");
  await panel.getByText(/Generator options/).click();
  await panel.locator("#password-input").fill("manually typed");
  await panel.getByLabel("Uppercase").uncheck();
  assert.equal(await panel.locator("#password-input").inputValue(), "manually typed");
  await button("Generate").click();
  assert.match(await panel.locator("#password-input").inputValue(), /^[^A-Z]{16}$/);
  await panel.getByLabel("Authenticator", { exact: true }).fill(otp);
  await panel.getByLabel("Code type").selectOption("hotp");
  assert(await panel.getByLabel("Code type").evaluate(el => el.clientWidth >= 130));
  await check("generator");
  await button("Settings").click();
  await panel.getByText(repo).waitFor();
  await panel.getByText("Base", { exact: true }).waitFor();
  await panel.getByText("How to set up GitHub sync").click();
  await check("settings");
  await button("Add repository").click();
  await panel.getByLabel("Repository URL").fill("https://github.com/demo/vault?invalid");
  await panel.getByLabel("Personal access token").fill("synthetic");
  assert(await button("Save repository").isDisabled());
  await check("repository");
  await button("Sync").click();
  await panel.getByText(repo).waitFor();
  await panel.locator("[data-chain-id]").getByText("1 entry behind").waitFor();
  await panel.locator("[data-repo-url]").getByText("1 entry behind").waitFor();
  await check("sync");
  await menu("Encrypt / decrypt");
  await panel.getByText("Set up a message key").waitFor();
  assert.equal(await panel.locator("textarea").count(), 0);
  await check("messages");
  await button("Generate keypair").click();
  await panel.getByText("Create an OpenPGP keypair").waitFor();
  await check("keypair");
  await button("Generate keypair").click();
  await button("Open secure messages").click();
  await panel.getByText("Message to encrypt").waitFor();
  await panel.locator('[aria-pressed=false]').filter({ hasText: "Decrypt" }).click();
  await panel.getByText("Message to decrypt").waitFor();
  await check("decrypt");
  await button("Vault").click();
  await button("Lock vault").click();
  await panel.locator('[name="password"]').fill(passphrase);
  await button("Unlock").click();
  await panel.getByText(name).waitFor();
  await button("Copy one-time code").waitFor();
  assert.deepEqual(errors, []);
  console.log("Verified migration, vault search, generator, settings, sync and message tools at 320, 360 and 480px.");
} finally {
  await context.close();
}
