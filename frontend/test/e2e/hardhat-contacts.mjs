// Run from repo root, alone or with the in-memory GitHub API fixture.
// The browser can only read from this test's loopback node.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { createPublicClient, createWalletClient, http } from "viem";
import { hardhat } from "viem/chains";
import { identity, addContact, send, receive, removeTrust } from "./contact-scenarios.mjs";

function localBuild(tmp) {
  const extension = join(tmp, "browser-extension");
  for (const name of ["src", "manifests", "public", "side_panel", "vite.config.ts", "solid-plugin.ts", "tsconfig.json",
    "tsconfig.node.json", "postcss.config.js", "tailwind.config.js", "package.json"]) {
    cpSync(join("browser-extension", name), join(extension, name), { recursive: true });
  }
  cpSync("shared", join(tmp, "shared"), { recursive: true });
  cpSync("frontend/src/lib/wire.ts", join(tmp, "frontend/src/lib/wire.ts"));
  symlinkSync(resolve("node_modules"), join(tmp, "node_modules"));
  symlinkSync(resolve("browser-extension/node_modules"), join(extension, "node_modules"));
  execFileSync("bun", ["run", "vite", "build", "--mode", "chrome-local", "--logLevel", "error"], { cwd: extension });
  return join(extension, "dist");
}

async function start(node, endpoint) {
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error("Hardhat startup timeout")), 15000);
    node.once("error", fail);
    node.once("exit", () => { clearTimeout(timer); fail(new Error("Hardhat startup failed. Check the local test port.")); });
    node.stderr.resume();
    node.stdout.on("data", chunk => {
      if (chunk.toString().includes(endpoint)) { clearTimeout(timer); ok(); }
    });
  });
  const options = { chain: hardhat, transport: http(endpoint, { retryCount: 0 }) };
  const rpc = createPublicClient(options);
  const wallet = createWalletClient(options);
  assert.equal(await rpc.getChainId(), 31337);
  const accounts = await wallet.getAddresses();
  const account = accounts[0];
  // The extension's local deployment uses the second nonce.
  await wallet.sendTransaction({ account, to: account, value: 0n });
  const { abi, bytecode } = JSON.parse(readFileSync("contract/artifacts/contracts/Keyvault.sol/Keyvault.json"));
  const hash = await wallet.deployContract({ account, abi, bytecode });
  const { contractAddress: address } = await rpc.waitForTransactionReceipt({ hash });
  assert.equal(address.toLowerCase(), "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512");
  return {
    accounts,
    async publish(account, key) {
      const hash = await wallet.writeContract({ address, abi, account, functionName: "storePubkey", args: [key] });
      assert.equal((await rpc.waitForTransactionReceipt({ hash })).status, "success");
      assert.equal(await rpc.readContract({ address, abi, functionName: "pubKey", args: [account] }), key);
    },
    entries: account => rpc.readContract({ address, abi, functionName: "numEntries", args: [account] }),
  };
}

export async function hardhatContacts(github) {
  const tmp = mkdtempSync(join(tmpdir(), "keyvault-test-wallet-"));
  const contexts = [], errors = [], requests = [];
  const port = 18545;
  const endpoint = "http://127.0.0.1:" + port;
  let node;
  try {
    const dist = localBuild(tmp);
    execFileSync("bun", ["run", "hardhat", "compile"], { cwd: "contract" });
    node = spawn(process.execPath, ["node_modules/hardhat/dist/src/cli.js", "node", "--hostname", "127.0.0.1",
      "--port", String(port), "--chain-id", "31337"], { cwd: "contract", stdio: ["ignore", "pipe", "pipe"] });
    const chain = await start(node, endpoint);

    async function profile(account) {
      const ctx = await chromium.launchPersistentContext("", {
        channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
        args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
      });
      contexts.push(ctx);
      ctx.setDefaultTimeout(12000);
      const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
      const panel = ctx.pages()[0];
      panel.on("pageerror", e => errors.push(e.message));
      await ctx.route(/^https?:/, async route => {
        const req = route.request();
        if (node.exitCode !== null || new URL(req.url()).origin !== "http://localhost:8545" || req.method() !== "POST") {
          errors.push("Unexpected request to " + new URL(req.url()).origin);
          return route.abort();
        }
        const requestsInCall = [req.postDataJSON()].flat();
        if (requestsInCall.some(r => !["eth_call", "eth_chainId", "eth_blockNumber"].includes(r.method))) {
          errors.push("Unexpected RPC method");
          return route.abort();
        }
        requests.push(req.postData());
        const response = await fetch(endpoint, { method: "POST", body: req.postData(), headers: { "Content-Type": "application/json" } });
        return route.fulfill({ json: await response.json() });
      });
      await worker.evaluate(async account => {
        const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt","decrypt"]);
        await chrome.storage.local.set({ step: "3", devMode: "true", pubkey: JSON.stringify(account),
          chainId: "31337", enabledChainIds: "[31337]", jwk: JSON.stringify(await crypto.subtle.exportKey("jwk", key)) });
      }, account);
      await panel.setViewportSize({ width: 320, height: 780 });
      await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
      const button = name => panel.getByRole("button", { name, exact: true });
      const click = name => button(name).click();
      const visible = text => panel.getByText(text, { exact: true }).first().waitFor();
      await panel.getByRole("checkbox").check();
      for (const field of ["password", "confirm"]) await panel.locator("[name=" + field + "]").fill("synthetic test passphrase");
      await click("Encrypt local vault");
      await visible("Credentials");
      return { worker, panel, button, visible, click };
    }
    const bob = await profile(chain.accounts[1]);
    await bob.click("Sync");
    await bob.visible("Manual uploads");
    const row = bob.panel.locator('[data-chain-id="31337"]');
    await row.getByText("Count only · unverified").waitFor();
    assert.equal(await row.getByRole("button", { name: "Push" }).isDisabled(), true);
    const beforeRefresh = requests.length;
    await bob.click("Refresh status");
    await row.getByText("Count only · unverified").waitFor();
    assert.ok(requests.length > beforeRefresh);
    await bob.click("Blockchain");
    await row.waitFor({ state: "detached" });
    await bob.click("Blockchain");
    await row.getByText("Count only · unverified").waitFor();
    const alice = github ?? await profile(chain.accounts[2]);
    const bobKey = await identity(bob, "Bob");
    const aliceKey = await identity(alice, "Alice");
    await chain.publish(chain.accounts[1], bobKey);
    if (!github) await chain.publish(chain.accounts[2], aliceKey);
    await bob.click("My message keys");
    await bob.visible("Published and verified");
    await bob.click("Open contacts");
    await addContact(bob, "Private Alice", aliceKey);
    await addContact(alice, "Private Bob", bobKey);
    const text = "Synthetic signed text 42891";
    const cipher = await send(alice, text);
    await receive(bob, cipher, text);
    await bob.click("Encrypt");
    await receive(alice, await send(bob, text), text);
    await removeTrust(bob);
    await receive(bob, cipher, text, false);
    if (!github) {
      await bob.click("Tools");
      await bob.panel.getByRole("menuitem", { name: "Encrypt / decrypt", exact: true }).click();
      await bob.panel.getByLabel(/Recipient’s address/).fill(chain.accounts[2]);
      await bob.panel.getByLabel("Message to encrypt").fill(text);
      await bob.panel.locator("form").getByRole("button", { name: "Encrypt", exact: true }).click();
      await bob.panel.getByText(/This key is not trusted/).waitFor();
      assert.equal(await bob.panel.locator("pre").count(), 0);
    }
    const stored = await bob.worker.evaluate(() => chrome.storage.local.get(null));
    assert.equal(stored.localContactsV1.sealed, 1);
    for (const marker of ["Private Alice", "Private Bob", text, "BEGIN PGP PRIVATE"])
      assert(!JSON.stringify([stored, requests]).includes(marker));
    assert.equal(await chain.entries(chain.accounts[1]), 0n);
    assert(requests.length > 0);
    assert.deepEqual(errors, []);
    console.log("PASS", github ? "GitHub fixture + Hardhat" : "Hardhat only", "local contract publication, lookup, two-way signatures and removal of trust");
  } catch (error) {
    console.error(errors.slice(0, 4));
    throw error;
  } finally {
    node?.kill();
    for (const ctx of contexts) await ctx.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await hardhatContacts();
