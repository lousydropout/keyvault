// Exercise the packaged panel with two independent, intercepted RPCs.
// No transaction provider or public RPC is reachable from this profile.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { encodeAbiParameters, toFunctionSelector, toHex } from "viem";
import { extensionProfile } from "./extension-profile.mjs";
import { cloudFixture } from "./cloud-fixture.mjs";
import { expandLogin } from "./login-card.mjs";

const { encode } = createRequire(new URL("../../../browser-extension/package.json", import.meta.url))("@msgpack/msgpack");
const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
async function bundle(id, username, ...extra) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const login = [1, 0, id, 1500, false, "https://" + username + ".test", username, "synthetic", ""];
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encode([login, ...extra]));
  return Buffer.from(iv).toString("base64") + Buffer.from(encrypted).toString("base64");
}

const legacy = await bundle(1, "original",
  [1, 1, 11, 1500, "synthetic-public", "synthetic-private"],
  [1, 2, 12, 1500, "synthetic-share", "test", "title", "details"],
  [1, 3, 13, 1500, "synthetic-contact", "a".repeat(40), "openpgp-v1",
    JSON.stringify({ certificate: "-----BEGIN PGP PUBLIC KEY BLOCK-----\nsynthetic", trust: "unverified" })]);
const astar = { id: 592, entries: [legacy] };
const base = { id: 8453, entries: [] };
const requests = [];
let offline = true;
function rpc(chain, { id, method, params }) {
  requests.push([chain.id, method]);
  if (offline) return { jsonrpc: "2.0", id, error: { code: -32603, message: "Offline fixture" } };
  const reply = result => ({ jsonrpc: "2.0", id, result });
  if (method === "eth_chainId") return reply(toHex(chain.id));
  if (method === "eth_getBlockByNumber") return reply({ number: "0x7", hash: "0x" + "7".repeat(64), transactions: [] });
  if (method === "eth_call") {
    const { data } = params[0];
    if (data.startsWith(toFunctionSelector("numEntries(address)"))) return reply(toHex(chain.entries.length, { size: 32 }));
    if (data.startsWith(toFunctionSelector("getEntries(address,uint256,uint256)"))) {
      const start = Number(BigInt("0x" + data.slice(-128, -64)));
      const count = Number(BigInt("0x" + data.slice(-64)));
      return reply(encodeAbiParameters([{ type: "string[]" }], [chain.entries.slice(start, start + count)]));
    }
  }
  throw Error("Unexpected RPC method " + method);
}

const { ctx, extensionId } = await extensionProfile();
try {
  await ctx.route(/^https?:/, route => {
    const req = route.request();
    const chain = { "evm.astar.network": astar, "mainnet.base.org": base }[new URL(req.url()).hostname];
    if (!chain || req.method() !== "POST") return route.abort();
    const body = req.postDataJSON();
    return route.fulfill({ json: Array.isArray(body) ? body.map(call => rpc(chain, call)) : rpc(chain, body) });
  });
  const page = ctx.pages()[0];
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const history = () => page.evaluate(async () => JSON.parse((await chrome.storage.local.get("encrypteds")).encrypteds)
    .map(row => row.iv + row.ciphertext));
  await page.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  await page.getByRole("checkbox").check();
  for (const name of ["password", "confirm"]) await page.locator("[name=" + name + "]").fill("synthetic-profile-passphrase");
  await click("Encrypt local vault");
  await page.getByLabel("Wallet address").fill("0x" + "1".repeat(40));
  await click("Confirm");
  await click("Continue");
  await page.getByText(/networks were unavailable/).waitFor();
  assert.equal(await page.getByText("Generate new vault key").count(), 0);
  assert.equal(await page.getByText("No account was detected").count(), 0);
  offline = false;
  await click("Retry");
  await page.getByText("Using Astar").waitFor();
  console.log("PASS discovery failure offered retry and found the original account after reconnect");
  await click("Import vault backup");
  await page.locator("#backupInput").fill(JSON.stringify(await crypto.subtle.exportKey("jwk", key)));
  await click("Import key");
  await expandLogin(page, "original.test");
  assert.deepEqual(await history(), [legacy]);
  const saved = await page.evaluate(() => chrome.storage.local.get(null));
  assert.equal(saved.keypairs.sealed, 1);
  assert.equal(saved.secretShares.sealed, 1);
  assert(!JSON.stringify(saved).includes("synthetic-private"));
  assert.equal(await page.getByText(/messaging|open contacts/i).count(), 0);
  console.log("PASS legacy key and mixed encrypted wallet bundle restored without messaging tools");

  await click("Settings");
  await click("Wallet and storage");
  await page.getByRole("switch", { name: "Enable Base chain" }).click();
  await page.getByRole("switch", { name: "Enable Astar chain" }).click();
  await page.waitForFunction(async () => (await chrome.storage.local.get("enabledChainIds")).enabledChainIds === "[8453]");
  await click("Vault");
  requests.length = 0;
  base.entries = [legacy, await bundle(2, "second")];
  await click("Refresh from chain");
  await page.getByText("Chain checked").waitFor();
  assert.deepEqual([...new Set(requests.map(([id]) => id))], [base.id], "Refresh must only use enabled networks");
  await expandLogin(page, "second.test");
  assert.deepEqual(await history(), base.entries);
  console.log("PASS refreshed a previously empty network without querying the disabled setup chain");

  const before = [...base.entries];
  base.entries = [await bundle(3, "different"), before[1], await bundle(4, "unrelated")];
  await click("Refresh from chain");
  await page.getByText(/Could not load wallet history/).waitFor();
  assert.deepEqual(await history(), before);
  base.entries = [...before, await bundle(5, "recovered")];
  await click("Refresh from chain");
  await expandLogin(page, "recovered.test");
  assert.deepEqual(await history(), base.entries);
  console.log("PASS rejected a divergent prefix and retried with compatible history at the same count");

  await click("New login");
  await page.locator("#URL").fill("https://waiting.test");
  await page.locator("#username").fill("unpublished");
  await click("Add credential");
  await expandLogin(page, "waiting.test");
  await click("Settings");
  await click("Wallet and storage");
  await click("Move to S3");
  await click("Back");
  await click("Sync");
  await page.getByText(/1 change awaiting blockchain confirmation/).waitFor();
  await click("Settings");
  await click("Wallet and storage");
  await click("Move to S3");
  const errors = [];
  const { objects, access } = await cloudFixture(ctx, page, errors);
  const download = page.waitForEvent("download");
  await click("Download vault backup");
  await page.getByLabel("Local vault passphrase", { exact: true }).fill("synthetic-profile-passphrase");
  await click("Confirm download");
  assert.equal(await (await download).failure(), null);
  await access("S3");
  await click("Move to S3");
  await page.getByText("Verified on S3", { exact: true }).first().waitFor();
  assert(objects.size > 0);
  await click("Vault");
  await expandLogin(page, "original.test");
  await expandLogin(page, "waiting.test");
  assert.equal(await page.getByRole("button", { name: "Refresh from chain" }).count(), 0);
  await click("Sync");
  assert.equal(await page.getByText("Manual uploads", { exact: true }).count(), 0);
  assert.deepEqual(await history(), base.entries);
  assert.deepEqual(errors, []);
  console.log("PASS cancelled and completed S3 migration with retained ciphertext, pending login and no wallet controls");
} finally {
  await ctx.close();
}
