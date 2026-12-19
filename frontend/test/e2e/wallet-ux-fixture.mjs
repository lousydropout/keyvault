// Local in-memory providers for one disposable walkthrough. Requests never fall through.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { decodeFunctionData, encodeFunctionResult, parseAbi, encodeAbiParameters, toFunctionSelector, toHex } from "viem";

const { encode } = createRequire(new URL("../../../browser-extension/package.json", import.meta.url))("@msgpack/msgpack");
const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
export const backupJSON = JSON.stringify(await crypto.subtle.exportKey("jwk", key));
export const wallet = "0x" + "1".repeat(40);
export const login = (id, time, username, site = "demo") =>
  [1, 0, id, time, false, "https://" + site + ".test", username, "synthetic", ""];
export async function bundle(...rows) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encode(rows));
  return Buffer.from(iv).toString("base64") + Buffer.from(encrypted).toString("base64");
}

export const original = await bundle(login(1, 1500, "original"));
const chains = { "evm.astar.network": 592, "mainnet.base.org": 8453 };
export const entries = [original];
export const discovery = Promise.withResolvers();
export const fixture = { offline: true, privateRepo: false, available: false, receiptReads: 0 };

export const hashForBatch = "0x" + "3".repeat(64);

function rpc(chain, { id, method, params }) {
  if (fixture.offline) return { jsonrpc: "2.0", id, error: { code: -32603, message: "Offline fixture" } };
  const reply = result => ({ jsonrpc: "2.0", id, result });
  if (method === "eth_getTransactionByHash") {
    if (params[0] === "0x" + "4".repeat(64))
      return { jsonrpc: "2.0", id, error: { code: -32603, message: "synthetic RPC details" } };
    const same = params[0] === hashForBatch;
    return reply({ from: wallet, to: same ? fixture.batch.to : wallet, input: same ? fixture.batch.data : "0x",
      hash: params[0], type: "0x0", value: "0x0", blockHash: "0x" + "7".repeat(64) });
  }
  if (method === "eth_getTransactionReceipt") {
    fixture.receiptReads++;
    return reply({ from: wallet, to: wallet, transactionHash: params[0], blockHash: "0x" + "7".repeat(64),
      blockNumber: "0x7", status: "0x1", type: "0x0", logs: [] }); // deliberately wrong destination
  }
  if (method === "eth_blockNumber") return reply("0x7");
  if (method === "eth_chainId") return reply(toHex(chain));
  if (method === "eth_getBlockByNumber") return reply({ number: "0x7", hash: "0x" + "7".repeat(64), transactions: [] });
  if (method === "eth_call") {
    const { data } = params[0];
    if (data.startsWith("0x82ad56cb")) {
      const abi = parseAbi(["function aggregate3((address target, bool allowFailure, bytes callData)[] calls) returns ((bool success, bytes returnData)[])"]);
      const [calls] = decodeFunctionData({ abi, data }).args;
      const result = calls.map(call => ({
        success: true, returnData: rpc(chain, { id, method, params: [{ data: call.callData }] }).result,
      }));
      return reply(encodeFunctionResult({ abi, functionName: "aggregate3", result }));
    }
    if (data.startsWith(toFunctionSelector("numEntries(address)"))) return reply(toHex(entries.length, { size: 32 }));
    if (data.startsWith(toFunctionSelector("getEntries(address,uint256,uint256)"))) {
      const start = Number(BigInt("0x" + data.slice(-128, -64)));
      const count = Number(BigInt("0x" + data.slice(-64)));
      return reply(encodeAbiParameters([{ type: "string[]" }], [entries.slice(start, start + count)]));
    }
  }
  throw Error("Unexpected RPC method " + method + " " + params?.[0]?.data?.slice(0,10));
}

export const repo = "synthetic/periodic";
const root = "https://api.github.com/repos/" + repo;
export const sync = "https://sync.example.test/sync";
export const files = [];
export const mirror = new Map();
function mirrorPage(body) {
  if (body.action === "append") {
    for (const record of body.records) {
      const [, , wire] = JSON.parse(record);
      const [metadata] = JSON.parse(wire);
      const [, , , , , id] = JSON.parse(metadata);
      mirror.set(id, record);
    }
    return { result: "stored" };
  }
  assert.equal(body.action, "read");
  const ids = [...mirror.keys()];
  const rows = ids.slice(ids.indexOf(body.after) + 1);
  return { records: rows.map(id => mirror.get(id)), cursor: rows.at(-1) ?? body.after, more: false };
}

async function simulate(route) {
  const req = route.request();
  const url = new URL(req.url());
  if (url.origin === site && (url.pathname === "/" || /^\/assets\/[\w-]+\.(css|js)$/.test(url.pathname)))
    return route.fulfill({ path: join(process.env.KEYVAULT_UX_SITE, url.pathname === "/" ? "index.html" : url.pathname) });
  const chain = chains[url.hostname];
  if (chain && req.method() === "POST") {
    await discovery.promise;
    const body = req.postDataJSON();
    return route.fulfill({ json: Array.isArray(body) ? body.map(call => rpc(chain, call)) : rpc(chain, body) });
  }
  if (req.url() === sync && fixture.available && req.method() === "POST")
    return route.fulfill({ json: mirrorPage(req.postDataJSON()) });
  if (req.url() === root && req.method() === "GET")
    return route.fulfill({ json: { id: 12, private: fixture.privateRepo, visibility: fixture.privateRepo ? "private" : "public", full_name: repo, default_branch: "main" } });
  if (req.url() === root + "/contents/entries" && req.method() === "GET")
    return route.fulfill({ json: files.map((file, i) => ({ name: i + ".enc", type: "file",
      sha: createHash("sha1").update("blob " + Buffer.byteLength(file) + "\0" + file).digest("hex") })) });
  if (req.method() === "PUT" && req.url() === root + "/contents/entries/" + files.length + ".enc") {
    files.push(Buffer.from(req.postDataJSON().content, "base64").toString());
    return route.fulfill({ status: 201, json: {} });
  }
  return route.abort();
}

export const site = "https://dapp.blockchainkeyvault.com";
export async function installWallet(ctx) {
  await ctx.route(/^https?:/, simulate);
  assert(process.env.KEYVAULT_UX_SITE, "Set KEYVAULT_UX_SITE to the local frontend build");
  await ctx.addInitScript(({ site, wallet }) => {
    if (location.origin !== site) return;
    let authorized = false, network = "0x250";
    window.attempts = 0;
    const events = new EventTarget();
    const provider = {
      on(type, fn) { events.addEventListener(type, e => fn(e.detail)); },
      removeListener() {},
      async request({ method, params }) {
        if (method === "eth_accounts") return authorized ? [wallet] : [];
        if (method === "eth_requestAccounts") { authorized = true; return [wallet]; }
        if (method === "eth_chainId") return network;
        if (method === "wallet_switchEthereumChain") {
          network = params[0].chainId;
          events.dispatchEvent(new CustomEvent("chainChanged", { detail: network }));
          return null;
        }
        if (method === "eth_sendTransaction") {
          window.batch = params[0];
          if (++window.attempts === 1) throw Object.assign(Error("User rejected request"), { code: 4001 });
          throw Error("Lost reply");
        }
        throw Error("Unsupported method " + method);
      },
    };
    const info = { uuid: crypto.randomUUID(), rdns: "io.metamask", name: "Local test wallet", icon: "data:image/svg+xml,<svg/>" };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider, info } }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, { site, wallet });
}
