// Native messaging requires a desktop Chromium build. Every profile, browser
// configuration, host registration and synthetic secret lives under a temp HOME.
import { runMenu } from "../../../agent-cli/test/menu.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright-core";

const home = mkdtempSync("/tmp/kv-browser-");
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config") };
// Headless cannot click a browser permission bubble. Pregrant the same
// permission in an isolated manifest. All extension scripts are unmodified.
const dist = join(home, "dist");
cpSync(resolve(process.env.KEYVAULT_DIST || "browser-extension/dist"), dist, { recursive: true });
const manifestPath = join(dist, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath));
assert(manifest.optional_permissions.includes("nativeMessaging"));
manifest.optional_permissions = manifest.optional_permissions.filter(p => p !== "nativeMessaging");
manifest.permissions.push("nativeMessaging");
writeFileSync(manifestPath, JSON.stringify(manifest));
const bin = resolve("agent-cli/dist/keyvault-browser.cjs");
const cli = (...args) => promisify(execFile)(process.execPath, [bin, ...args], { env, timeout: 30000 });
const contexts = [];
const secret = "synthetic-api-value";
const label = "Test service";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const click = (page, name) => button(page, name).click();

async function panel(key, name, executablePath) {
  const context = await chromium.launchPersistentContext(join(home, name), {
    channel: "chromium", headless: true, executablePath, env,
    args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  contexts.push(context);
  context.setDefaultTimeout(8000);
  await context.route(/^https?:/, route => route.abort());
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  await cli("install", executablePath ? "brave" : "chromium", id);
  // A custom --user-data-dir also redirects the per-user manifest lookup.
  cpSync(join(env.XDG_CONFIG_HOME, executablePath ? "BraveSoftware/Brave-Browser" : "chromium", "NativeMessagingHosts"),
    join(home, name, "NativeMessagingHosts"), { recursive: true });
  const backup = await worker.evaluate(async key => {
    const backup = key || await crypto.subtle.exportKey("jwk",
      await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]));
    await chrome.storage.local.set({ step: "3", pubkey: JSON.stringify("0x" + "1".repeat(40)),
      enabledChainIds: "[8453]", chainId: "8453", jwk: JSON.stringify(backup),
      pendingCreds: JSON.stringify([{ id: 5, timestamp: 1, version: 1, type: 0, isDeleted: false,
        username: "alice", password: "synthetic login secret", url: "https://login.example", description: "excluded" }]) });
    return backup;
  }, key);
  const page = context.pages()[0];
  page.on("pageerror", e => console.error(e.message));
  // Never touch the system clipboard. Observe only deliberate Copy actions.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async value => { window.testCopy = value; } } });
  });
  await page.setViewportSize({ width: 340, height: 840 });
  await page.goto("chrome-extension://" + id + "/side_panel/index.html");
  await click(page, "No passphrase");
  await page.getByRole("checkbox").check();
  await click(page, "Continue without passphrase");
  await click(page, "Settings");
  await click(page, "Browser transfer");
  return { page, backup };
}

async function start(page, role) {
  await click(page, role);
  await page.getByText(/Once both IDs are visible/).waitFor();
  return page.locator("code").filter({ hasText: /^[a-f0-9]{12}$/ }).innerText();
}

async function route(a, b, guided = false) {
  const from = await start(a, "Send");
  const to = await start(b, "Receive");
  const list = (await cli("browsers")).stdout;
  assert(list.includes(from + " send") && list.includes(to + " receive"));
  assert(list.includes("send --from " + from + " --to " + to));
  const result = (guided ? runMenu(home, [
    ["What would you like to do?", "4\r"], [from, "\r"], [to, "\r"], ["Pair " + from + " → " + to, "y\r"],
  ]) : cli("send", "--from", from, "--to", to)).catch(e => e);
  await button(b, "Accept transfer").waitFor();
  assert.equal(await button(a, "Send secret").count(), 0);
  await click(b, "Accept transfer");
  return { result };
}

try {
  const { page: a, backup } = await panel(null, "sender");
  const { page: b } = await panel(backup, "recipient", process.env.KEYVAULT_TEST_BRAVE);
  const { result } = await route(a, b, true);
  await a.getByLabel("Label", { exact: true }).fill(label);
  await a.getByLabel("Token or API key", { exact: true }).fill(secret);
  await click(a, "Send secret");
  const reply = await result;
  assert.ifError(reply instanceof Error ? reply : null);
  assert.match(reply.stdout, /confirmed/);
  assert(!reply.stdout.includes(secret) && !reply.stdout.includes(label));
  await b.getByText(label, { exact: true }).waitFor();
  const stored = await b.evaluate(() => chrome.storage.local.get(null));
  assert.equal(stored.localTransferInboxV1.sealed, 1);
  assert(!JSON.stringify(stored).includes(secret) && !JSON.stringify(stored).includes(label));
  assert.equal(await b.getByText(secret).count(), 0);
  assert(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await b.evaluate(() => window.testCopy), undefined);
  await click(b, "Copy " + label);
  await b.waitForFunction(value => window.testCopy === value, secret);
  console.log("PASS native CLI routes a manually entered secret to encrypted local storage");
  const second = await route(a, b);
  await a.getByLabel("What to send").selectOption({ label: "Password · https://login.example · alice" });
  await click(a, "Send secret");
  assert.match((await second.result).stdout, /confirmed/);
  await b.getByText("Received secrets (2)").waitFor();
  await click(b, "Copy login.example");
  await b.waitForFunction(() => window.testCopy === "synthetic login secret");
  await b.getByRole("button", { name: "Delete", exact: true }).first().click();
  await click(b, "Confirm delete");
  await b.getByText("Received secrets (1)").waitFor();
  console.log("PASS password selection and individual deletion");
  const forward = await route(b, a);
  await b.getByLabel("What to send").selectOption({ label: "Received · " + label });
  await click(b, "Send secret");
  assert.match((await forward.result).stdout, /confirmed/);
  await click(a, "Copy " + label);
  await a.waitForFunction(value => window.testCopy === value, secret);
  console.log("PASS explicit copy and forwarding from the receiving profile");
  const { page: c } = await panel(null, "different");
  const wrong = await route(a, c);
  await a.getByText(/Cannot verify/).waitFor();
  assert.equal((await wrong.result).code, 1);
  assert.equal(await button(a, "Send secret").count(), 0);
  assert.equal(await c.evaluate(async () => (await chrome.storage.local.get("localTransferInboxV1")).localTransferInboxV1), undefined);
  console.log("PASS mismatched vault keys stop before selecting any secret");
  await cli("uninstall", "chromium");
  if (process.env.KEYVAULT_TEST_BRAVE) await cli("uninstall", "brave");
} catch (error) {
  for (const context of contexts) console.error((await context.pages()[0]?.locator("body").innerText())?.slice(0, 950));
  throw error;
} finally {
  await Promise.all(contexts.map(context => context.close()));
  rmSync(home, { force: true, recursive: true });
}
