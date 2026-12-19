import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { preview } from "vite";

const tmp = mkdtempSync(join(tmpdir(), "keyvault-publication-"));
const extension = join(tmp, "browser-extension");
const dist = join(extension, "dist");
const contexts = new Set();
const hardhatRace = process.argv.includes("--hardhat-race");
const githubCadence = process.argv.includes("--hardhat-github");
const hosted = process.argv.includes("--turso");
const rpcUrl = "http://127.0.0.1:8545";
const site = "http://localhost:5173";
let node, server, cache, writes = 0;

async function rpc(method, params = []) {
  if (!node?.pid || node.exitCode !== null || node.signalCode) throw new Error("Local test node stopped");
  const result = await (await fetch(rpcUrl, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  if (result.error) throw new Error(method + " " + result.error.message);
  return result.result;
}

async function startChain() {
  execFileSync("bun", ["run", "hardhat", "compile"], { cwd: "contract" });
  const hardhat = hardhatRace || githubCadence;
  // Bun can hoist Hardhat to the workspace root. Resolve its declared CLI
  // from the contract workspace and keep the node as a direct child.
  const require = createRequire(resolve("contract/package.json"));
  const cli = () => resolve(dirname(require.resolve("hardhat/package.json")), require("hardhat/package.json").bin.hardhat);
  node = hardhat ? spawn(process.execPath,
    [cli(), "node", "--hostname", "127.0.0.1", "--port", "8545", "--chain-id", "31337"],
    { cwd: "contract", stdio: ["ignore", "pipe", "inherit"] }) : spawn("anvil", ["--host", "127.0.0.1", "--port", "8545", "--chain-id", "31337"], { stdio: ["ignore", "pipe", "ignore"] });
  // Require our own node's startup announcement. Never attach to an existing RPC.
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error("Local test node did not start")), 10000);
    node.on("error", fail);
    node.on("exit", () => { clearTimeout(timer); fail(new Error("Local test node exited. Check port 8545.")); });
    node.stdout.on("data", chunk => {
      if (chunk.toString().includes(hardhat ? rpcUrl : "Listening on 127.0.0.1:8545")) { clearTimeout(timer); ok(); }
    });
  });
  assert.equal(await rpc("eth_chainId"), "0x7a69");
  const [from] = await rpc("eth_accounts");
  const { bytecode } = JSON.parse(readFileSync("contract/artifacts/contracts/Keyvault.sol/Keyvault.json"));
  // The repo's localhost deployment uses nonce 1.
  await rpc("eth_sendTransaction", [{ from, to: from, value: "0x0" }]);
  const hash = await rpc("eth_sendTransaction", [{ from, data: bytecode, gas: "0x500000" }]);
  const receipt = await rpc("eth_getTransactionReceipt", [hash]);
  assert.equal(receipt.status, "0x1");
  assert.equal(receipt.contractAddress, "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512");
  return from;
}

async function prepareApps() {
  for (const name of ["src", "manifests", "public", "side_panel", "vite.config.ts", "solid-plugin.ts", "tsconfig.json", "tsconfig.node.json", "postcss.config.js", "tailwind.config.js", "package.json"]) {
    cpSync(join("browser-extension", name), join(extension, name), { recursive: true });
  }
  cpSync("shared", join(tmp, "shared"), { recursive: true });
  cpSync("frontend/src/lib/wire.ts", join(tmp, "frontend/src/lib/wire.ts"));
  // Reproduce workspace resolution for both hoisted and local dependencies.
  symlinkSync(resolve("node_modules"), join(tmp, "node_modules"));
  symlinkSync(resolve("browser-extension/node_modules"), join(extension, "node_modules"));
  cpSync("frontend/test/e2e/profile.ts", join(extension, "profile.ts"));
  writeFileSync(join(extension, "profile.html"), '<script type="module" src="./profile.ts"></script>');
  const config = join(extension, "vite.config.ts");
  writeFileSync(config, readFileSync(config, "utf8").replace("input: {", 'input: { profile: path.resolve(__dirname, "profile.html"),'));
  execFileSync("bun", ["run", "vite", "build", "--mode", "chrome-local", "--logLevel", "error"], { cwd: extension });
  const options = { root: resolve("frontend"), logLevel: "error", build: { outDir: join(tmp, "website"), emptyOutDir: true } };
  execFileSync("bun", ["run", "vite", "build", "--outDir", options.build.outDir, "--emptyOutDir", "--logLevel", "error"], { cwd: "frontend" });
  server = await preview({ ...options, preview: { host: "127.0.0.1", port: 5173, strictPort: true } });
}

async function openProfile(name, input, reopening = false) {
  const context = await chromium.launchPersistentContext(join(tmp, name), {
    channel: "chromium", headless: true, args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist,
      "--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  contexts.add(context);
  context.on("close", () => contexts.delete(context));
  context.setDefaultTimeout(12000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const page = await context.newPage();
  page.on("pageerror", error => console.error(name, error.message));
  await page.goto("chrome-extension://" + new URL(worker.url()).host + "/profile.html");
  const call = (method, arg) => page.evaluate(([method, arg]) => window.fixture[method](arg), [method, arg]);
  assert.equal(await call("open", input), reopening);
  return { context, page, call };
}

async function connect(context) {
  const web = await context.newPage();
  web.setDefaultTimeout(20000);
  web.on("pageerror", e => console.error(e.message));
  let authorized = false;
  await web.exposeFunction("localRpc", (method, params) => {
    if (method === "eth_accounts" && !authorized) return [];
    if (method === "eth_requestAccounts") authorized = true;
    if (method === "eth_sendTransaction") writes++;
    if (new URL(web.url()).origin !== site || (!method.startsWith("eth_") && method !== "net_version")) throw new Error("Unsupported method " + method);
    return rpc(method === "eth_requestAccounts" ? "eth_accounts" : method, params);
  });
  // An EIP-6963 provider simulates the wallet prompt. The local node signs and mines real local transactions.
  await web.addInitScript(() => {
    const provider = { request: ({ method, params }) => window.localRpc(method, params), on() {}, removeListener() {} };
    const info = { uuid: crypto.randomUUID(), rdns: "io.metamask", name: "Local test wallet", icon: "data:image/svg+xml,<svg/>" };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider, info } }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  });
  web.on("console", msg => { if (msg.type() === "error") console.error(msg.text().slice(0, 180)); });
  await web.goto(site + "/?chain=localhost_31337");
  await web.locator("#connect-wallet-modal").click();
  await web.getByText("Local test wallet", { exact: true }).click();
  await web.getByRole("button", { name: /Disconnect wallet/ }).waitFor();
  await web.locator('[aria-current="step"]').getByText("Send updates from Keyvault").waitFor();
  return web;
}

async function run() {
  const wallet = await startChain();
  console.log("Local contract deployed");
  await prepareApps();
  const a = await openProfile("first", { wallet, generate: true });
  const input = { wallet, backup: await a.call("exportBackup") };
  const web = await connect(a.context);
  assert.equal(await a.call("publishLegacy"), true);
  await web.getByText(/synced successfully/).waitFor();
  assert.equal(writes, 1);
  console.log("First profile published a legacy bundle");
  const b = await openProfile("second", input);
  assert.deepEqual(await b.call("restore"), { count: 1, password: "synthetic-original" });
  if (process.argv.includes("--wallet-recovery")) {
    const { walletRecovery } = await import("./wallet-race.mjs");
    const { transactions } = await rpc("eth_getBlockByNumber", ["latest", false]);
    await walletRecovery(a, web, () => writes, transactions[0]);
    return;
  }
  if (githubCadence) {
    const { githubBackups } = await import("./wallet-race.mjs");
    await githubBackups(a, b, web, () => writes, () => connect(b.context));
    return;
  }
  if (hardhatRace) {
    const { walletRace } = await import("./wallet-race.mjs");
    await walletRace(a, b, web, await connect(b.context), () => openProfile("restore-race", input));
    assert.equal(writes, 6, "Expected six batches with no duplicate wallet submissions");
    return;
  }
  const identity = await a.call("identity");
  assert.deepEqual(await b.call("identity"), identity);
  const id = await b.call("prepare");
  await connect(b.context);
  await rpc("evm_setAutomine", [false]);
  const pending = b.call("publish", id).catch(error => error);
  for (let attempt = 0; ; attempt++) {
    const status = await b.call("status");
    if (status.intents[0].hash) {
      assert.equal(status.intents[0].block, undefined);
      assert.equal(await rpc("eth_getTransactionReceipt", [status.intents[0].hash]), null);
      break;
    }
    if (attempt >= 100) throw new Error("No durable transaction hash");
    const error = await Promise.race([pending, delay(100, false)]);
    if (error !== false) throw error ?? new Error("Unexpected confirmation");
  }
  assert.equal(writes, 2);
  await b.context.close();
  await rpc("evm_mine");
  await rpc("evm_setAutomine", [true]);
  console.log("Restarting second profile after broadcast");
  const restarted = await openProfile("second", { wallet }, true);
  await restarted.call("publish", id);
  const status = await restarted.call("status");
  assert.ok(status.intents[0].block);
  assert.deepEqual(status.pending, []);
  assert.equal(writes, 2);
  assert.deepEqual(await a.call("restore"), { count: 2, password: "synthetic-updated" });
  console.log("PASS Two profiles restored mixed history with two wallet writes and no duplicate");

  const origin = "chrome-extension://" + new URL(a.page.url()).host;
  assert.deepEqual(await restarted.call("identity"), identity);
  const pin = { ...identity, tenant: "personal", revision: 1 };
  const signed = await a.call("policy");
  cache = spawn("bun", ["frontend/test/e2e/cache.ts"], { stdio: ["pipe", "pipe", "inherit"] });
  cache.stdin.end(JSON.stringify({ hosted, origin, pin, signed, path: join(tmp, "fixture.sqlite") }));
  const [line] = await Promise.race([once(cache.stdout, "data"),
    once(cache, "exit").then(() => { throw new Error("Cache exited before startup"); })]);
  const endpoint = line.toString().trim();
  assert.equal(new URL(endpoint).hostname, "127.0.0.1");
  const devices = [a, restarted];
  await Promise.all(devices.map(d => d.call("cache", { endpoint, signed })));
  assert.equal(await a.call("push"), "stored");
  await restarted.call("pull");
  const edits = await Promise.all(devices.map((d, i) => d.call("edit", "synthetic-edit-" + i)));
  const results = await Promise.all(devices.map(d => d.call("push")));
  assert.deepEqual([...results].sort(), ["conflict", "stored"]);
  const loser = devices[results.indexOf("conflict")];
  const winner = devices[results.indexOf("stored")];
  const conflict = await loser.call("status");
  assert.deepEqual(new Set(conflict.items[0].heads), new Set(edits));
  const merged = await loser.call("edit", "synthetic-resolution");
  assert.equal(await loser.call("push"), "stored");
  await winner.call("pull");
  for (const device of devices) {
    const state = await device.call("status");
    assert.deepEqual(state.items[0].heads, [merged]);
    assert.deepEqual(new Set(state.pending), new Set([...edits, merged]));
  }
  assert.equal(writes, 2);
  assert.equal(await rpc("eth_getTransactionCount", [wallet, "latest"]), "0x4");
  console.log("PASS", hosted ? "Turso" : "SQLite", "preserved competing edits and converged without further wallet writes");

  const clean = await openProfile("restore", input);
  await assert.rejects(clean.call("wrongSecret", { endpoint, signed }), /401/);
  assert.deepEqual(await clean.call("identity"), identity);
  await clean.call("cache", { endpoint, signed });
  console.log("PASS One backup restored the same signing identity without pairing and a different secret was rejected");

  const before = { offline: false, verified: true, count: 2, conflicts: [], pending: 3 };
  assert.deepEqual(await restarted.call("automatic", { endpoint }), before);
  assert.deepEqual(await restarted.call("automatic", { endpoint, add: true }), { ...before, pending: 4 });
  const fourth = await openProfile("automatic", input);
  await fourth.call("dashboard");
  const panel = await fourth.context.newPage();
  panel.on("pageerror", error => console.error("Dashboard", error.message));
  await panel.goto(origin + "/side_panel/index.html");
  await panel.locator("input[name=password]").fill("synthetic profile passphrase");
  await panel.getByRole("button", { name: "Unlock", exact: true }).click();
  await panel.getByRole("button", { name: "Automatic sync", exact: true }).click();
  await panel.getByRole("button", { name: "Set up automatic sync" }).click();
  await panel.getByRole("button", { name: "Existing server" }).click();
  await panel.getByLabel("Sync server URL").fill(endpoint);
  await panel.getByRole("button", { name: "Enable sync" }).click();
  await panel.getByText(/Last successful check/).waitFor({ timeout: 35000 });
  assert.equal(await fourth.call("pendingCount"), 4);
  await panel.getByRole("button", { name: "Lock vault" }).click();
  await panel.getByRole("button", { name: "Unlock", exact: true }).waitFor();
  await panel.close();
  console.log("PASS Automatic sync mirrored a pending edit to a new profile without a wallet write");
  cache.kill();
  await once(cache, "exit");
  await web.bringToFront();
  await a.call("publish", await a.call("preparePending"));
  assert.deepEqual((await a.call("status")).pending, []);
  assert.equal((await restarted.call("status")).pending.length, 4);
  assert.equal(writes, 3);
  assert.deepEqual(await clean.call("restore"), { count: 5, password: "synthetic-resolution" });
  const after = { offline: true, verified: true, count: 5, conflicts: [], pending: 1 };
  assert.deepEqual(await restarted.call("automatic", { endpoint }), after);
  assert.deepEqual((await restarted.call("status")).pending.length, 1);
  await web.bringToFront();
  assert.deepEqual(await a.call("automatic", { endpoint }), { ...after, pending: 0 });
  console.log("PASS Published all three revisions in one transaction with the cache offline and restored into a clean profile");
  await connect(fourth.context);
  assert.deepEqual(await fourth.call("automatic", { endpoint }), after);
  const beforeDivergence = writes;
  await assert.rejects(fourth.call("publishQueue", true), /Different chain history/);
  assert.equal(writes, beforeDivergence);
  console.log("PASS divergent chain history blocked before wallet submission");
  await fourth.call("publishQueue");
  assert.deepEqual(await restarted.call("automatic", { endpoint }), { ...after, count: 6, pending: 0 });
  assert.deepEqual((await restarted.call("status")).pending, []);
  assert.equal(writes, 4);
  console.log("PASS Another browser recognized exact versioned and bundled revisions with the cache offline");
}

try {
  await run();
} finally {
  await Promise.allSettled([...contexts].map(c => c.close()));
  await server?.close();
  for (const service of [cache, node]) {
    if (service?.pid && service.exitCode === null && !service.signalCode) {
      service.kill();
      await once(service, "exit");
    }
  }
  rmSync(tmp, { recursive: true, force: true });
}
