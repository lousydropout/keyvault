import { expandLogin } from "./login-card.mjs";
// Two disposable profiles using the public setup file and the actual loopback service.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const dist = process.env.KEYVAULT_DIST || resolve("browser-extension/dist");
const temp = await mkdtemp(join(tmpdir(), "kv-demo-"));
const profiles = [];
const packaged = process.argv.includes("--packaged");
const remote = "https://sync.example.test/sync";
const violations = [];
const actions = new Set();
const methods = new Set();
const address = "0x" + "1".repeat(40);
let server;
let listening = false;
let seen = "";
const endpoint = "http://127.0.0.1:8787/sync";
async function preview(page, label) {
  const dir = process.env.PANEL_SCREENSHOTS;
  for (const width of [320, 480, 360]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      label + " overflows at " + width,
    );
  }
  if (dir) {
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, label + ".png"), fullPage: true });
  }
}
async function startServer() {
  server = spawn("bun", ["cache/serve.ts", "--local-test", join(temp, "policy.json")], {
    env: { ...process.env, XDG_STATE_HOME: temp },
    stdio: ["ignore", "pipe", "inherit"],
  });
  seen = "";
  server.stdout.on("data", (chunk) => {
    seen += chunk;
  });
  for (let i = 0; i < 50 && !seen.includes("Listening at " + endpoint) && server.exitCode === null; i++)
    await new Promise((r) => setTimeout(r, 100));
  assert(seen.includes("Listening at " + endpoint), "Test server must bind port 8787");
  listening = true;
}
async function stopServer() {
  listening = false;
  if (server?.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
}
async function setup(first) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true, executablePath: process.env.KEYVAULT_BROWSER,
    args: [
      "--disable-extensions-except=" + dist,
      "--load-extension=" + dist,
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  profiles.push(context);
  context.setDefaultTimeout(12500);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const panel = context.pages()[0];
  panel.on("pageerror", (e) => console.error(e.message));
  if (packaged) await context.addCookies([{ name: "session", value: "synthetic-cookie", url: remote }]);
  await context.route(/^https?:\/\//, async (route) => {
    const req = route.request(),
      host = new URL(req.url()).hostname;
    if (packaged) {
      const payload = [req.url(), req.postData(), ...Object.values(await req.allHeaders())].join("\n");
      for (const marker of ["demo-account", "sync-example.test", "test-only-local-passphrase", "synthetic-sync-password"]) {
        if (payload.includes(marker)) violations.push("plaintext marker");
      }
    }
    if (packaged && req.url() === remote) {
      const relay = server;
      if (!listening || !relay || relay.killed || relay.exitCode !== null || relay.signalCode !== null) return route.abort();
      const headers = await req.allHeaders();
      if (headers.cookie || headers.referer || headers.authorization) violations.push("ambient credentials");
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        if (!body.proof || !body.vault) violations.push("unsigned or unscoped request");
        actions.add(body.action);
      }
      // Relay only to the disposable local service, never to the test hostname.
      try {
        const response = await route.fetch({ url: endpoint, maxRedirects: 0 });
        return route.fulfill({ response });
      } catch (error) {
        // Stopping SQLite can interrupt a read already handed to Playwright.
        if (!listening || relay !== server || relay.killed || String(error).includes("ECONNREFUSED")) return route.abort();
        throw error;
      }
    }
    if (!packaged && listening && req.url() === endpoint && server?.exitCode === null && server.signalCode === null)
      return route.continue();
    if (["evm.astar.network", "mainnet.base.org", "localhost"].includes(host) && req.method() === "POST") {
      const info = req.postDataJSON(),
        result = ({ id }) => ({ jsonrpc: "2.0", id, result: "0x" + "0".repeat(64) });
      for (const call of [info].flat()) methods.add(call.method);
      return route.fulfill({ json: Array.isArray(info) ? info.map(result) : result(info) });
    }
    if (packaged) violations.push("unexpected destination or method");
    return route.abort();
  });
  await panel.setViewportSize({ width: 360, height: 900 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const b = (name) => panel.getByRole("button", { name, exact: true });
  const click = async (name) => b(name).click();
  const download = async (name, file) => {
    const response = panel.waitForEvent("download");
    await click(name);
    await (await response).saveAs(join(temp, file));
  };
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill("test-only-local-passphrase");
  await panel.locator("[name=confirm]").fill("test-only-local-passphrase");
  await click("Encrypt local vault");
  await panel.getByLabel("Wallet address").fill(address);
  await click("Confirm");
  await click("Continue");
  if (first) {
    await click("Generate new vault key");
    await download("Download vault backup", "test-vault.json");
    // Reopening setup must not treat a previously saved key as newly generated.
    await panel.reload();
    await panel.locator("[name=password]").fill("test-only-local-passphrase");
    await click("Unlock");
    await click("Download vault backup");
    await panel.getByLabel("Local vault passphrase", { exact: true }).fill("test-only-local-passphrase");
    await download("Confirm download", "resumed-vault.json");
    assert.deepEqual(await readFile(join(temp, "resumed-vault.json")), await readFile(join(temp, "test-vault.json")));
    console.log("PASS fresh wallet key and reauthorized download after resuming setup");
    await click("Done with setup");
  } else {
    await click("Import existing backup");
    await panel.locator("#backup-file-selector").setInputFiles(join(temp, "test-vault.json"));
  }
  await click("Sync");
  await panel.getByText("Off", { exact: true }).waitFor();
  if (first) await preview(panel, "sync-off");
  await click("Automatic sync");
  await click("Set up automatic sync");
  if (!packaged) await b("Local test").waitFor();
  if (first) {
    await preview(panel, "sync-setup");
    if (!packaged) await click("Existing server");
    await preview(panel, "sync-server");
    await panel.getByLabel("Sync server URL").fill("https://example.test/sync?token=test");
    await click("Enable sync");
    await panel.getByText(/Remove any tokens/).waitFor();
    if (packaged) {
      await panel.getByLabel("Sync server URL").fill(remote);
      await panel.getByText("Setting up the server yourself?").click();
    } else await click("Local test");
    await download("Download setup file", "policy.json");
    await click("Enable sync");
    await panel.getByText(/Still off/).waitFor();
    await panel.getByText("Off", { exact: true }).waitFor();
    console.log("PASS invalid URL and offline server leave sync off");
    await startServer();
  }
  if (!first && packaged) await panel.getByLabel("Sync server URL").fill(remote);
  await click("Enable sync");
  await panel.getByText("On", { exact: true }).waitFor();
  await panel.getByText(/Last successful check/).waitFor();
  if (first) await preview(panel, "sync-on");
  return { panel, click };
}
try {
  const a = await setup(true);
  await a.click("Vault");
  await a.click("New login");
  await a.panel.locator("#URL").fill("https://sync-example.test");
  await a.panel.locator("#username").fill("demo-account");
  await a.panel.locator("#password-input").fill("synthetic-sync-password");
  await a.click("Add credential");
  await expandLogin(a.panel);
  await a.panel.getByText("demo-account").waitFor();
  for (let i = 0; i < 35 && !seen.includes("Encrypted edit stored."); i++)
    await new Promise((r) => setTimeout(r, 100));
  assert(seen.includes("Encrypted edit stored."));
  await stopServer();
  await startServer();
  const b = await setup(false);
  await b.click("Vault");
  await expandLogin(b.panel);
  await b.panel.getByText("demo-account").waitFor();
  console.log("PASS two profiles with a fresh test vault and encrypted edit");

  // Disconnect after both browsers have exchanged history. A new login
  // must survive the outage and reach the other profile on manual retry.
  await stopServer();
  await a.click("New login");
  await a.panel.locator("#URL").fill("https://offline.sync-example.test");
  await a.panel.locator("#username").fill("demo-account-offline");
  await a.panel.locator("#password-input").fill("synthetic-sync-password-offline");
  await a.click("Add credential");
  await expandLogin(a.panel, "offline.sync-example.test");
  await a.click("Sync");
  await a.click("Automatic sync");
  await a.click("Sync now");
  await a.panel.getByText(/Server unavailable or access denied/).waitFor();
  await a.panel.getByText(/2 changes awaiting blockchain confirmation/).waitFor();
  await startServer();
  await a.click("Sync now");
  await a.panel.getByText("On", { exact: true }).waitFor();
  await b.click("Sync");
  await b.click("Automatic sync");
  await b.click("Sync now");
  await b.panel.getByText(/2 changes awaiting blockchain confirmation/).waitFor();
  await b.click("Vault");
  await expandLogin(b.panel, "offline.sync-example.test");
  await b.panel.getByText("demo-account-offline", { exact: true }).waitFor();
  await b.click("Sync");
  await b.click("Automatic sync");
  console.log("PASS retry after server outage mirrored the offline login and retained both pending changes");
  for (const profile of [a, b]) {
    await profile.click("Turn off");
    await profile.panel.getByText("Off", { exact: true }).waitFor();
    await profile.click("Set up automatic sync");
    await profile.panel.getByText(/Reconnect to the same address/).waitFor();
    assert.equal(await profile.panel.getByRole("button", { name: "Existing server" }).count(), 0);
    await profile.panel.getByText(packaged ? remote : endpoint, { exact: true }).waitFor();
    await profile.click("Enable sync");
    await profile.panel.getByText("On", { exact: true }).waitFor();
    await profile.panel.getByText(/2 changes awaiting blockchain confirmation/).waitFor();
    await profile.click("Turn off");
    await profile.panel.getByText("Off", { exact: true }).waitFor();
  }
  if (packaged) {
    assert.deepEqual([...methods].sort(), ["eth_call"]);
    assert.deepEqual(violations, []);
    assert.deepEqual([...actions].sort(), ["append", "read"]);
    console.log("PASS packaged sync sent signed reads and encrypted edits without ambient credentials");
  }
  console.log("PASS both disconnected");
} finally {
  await stopServer();
  for (const p of profiles) await p.close();
  await rm(temp, { recursive: true, force: true });
}
