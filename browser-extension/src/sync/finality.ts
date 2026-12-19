import type { Hex, PublicClient } from "viem";
import { keyvaultAbi } from "../keyvault.abi";
import type { Destination } from "./protocol";
import { hash } from "../utils/encryption";

export const prefixDigest = (entries: string[]) => hash(JSON.stringify(entries));
export type ChainPoint = { count: number; digest: string };

// Bound reads to the local verification range or the exact count requested
// by wallet discovery. Recheck the block after all pages have arrived.
async function readHistory(client: PublicClient, target: Destination, limit: number,
  block: { number: bigint; hash: string }, mode: "local" | "exact" | "prefix" = "local") {
  if (!block.hash || block.number == null) throw new Error("Missing finalized block");
  const read = { address: target.contract as Hex, abi: keyvaultAbi, blockNumber: block.number };
  const wallet = target.wallet as Hex;
  const count = Number(await client.readContract({ ...read, functionName: "numEntries", args: [wallet] }));
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid entry count");
  if ((mode === "exact" && count !== limit) || (mode === "prefix" && count < limit)) throw new Error("Chain count changed or is not finalized. Refresh before publishing.");
  if (count > limit && mode === "local") return { count, entries: null };
  const entries: string[] = [];
  for (let offset = 0; offset < Math.min(count, limit); offset += 20) {
    const length = Math.min(20, Math.min(count, limit) - offset);
    const rows = await client.readContract({ ...read, functionName: "getEntries",
      args: [wallet, BigInt(offset), BigInt(length)] });
    if (rows.length !== length) throw new Error("Incomplete chain history");
    entries.push(...rows);
  }
  if ((await client.getBlock({ blockNumber: block.number })).hash !== block.hash)
    throw new Error("Chain changed during verification");
  return { count, entries };
}

export async function finalizedHistory(client: PublicClient, target: Destination, local: string[], expectedCount?: number) {
  if (await client.getChainId() !== target.chainId) throw new Error("RPC network mismatch");
  const block = await client.getBlock({ blockTag: target.chainId === 31337 ? "latest" : "finalized" });
  const result = expectedCount === undefined
    ? await readHistory(client, target, local.length, block)
    : await readHistory(client, target, expectedCount, block, "exact");
  if (result.entries?.some((entry, i) => i < local.length && local[i] !== entry)) throw new Error("Different chain history");
  return result;
}

// Pin both ends. A reset or replacement can already be visible at the head
// before it reaches finality. Recheck the old prefix at the receipt as well.
export async function checkPrefix(client: PublicClient, target: Destination, expected: ChainPoint,
  previous?: ChainPoint, receipt?: { blockNumber: bigint; blockHash: string; appended: number }) {
  if (await client.getChainId() !== target.chainId) throw new Error("RPC network mismatch");
  const finalized = receipt ? { number: receipt.blockNumber, hash: receipt.blockHash } :
    await client.getBlock({ blockTag: target.chainId === 31337 ? "latest" : "finalized" });
  const check = async (block: typeof finalized) => {
    const limit = expected.count;
    // At the receipt the newly appended range exists too.
    const history = await readHistory(client, target, limit, block, receipt ? "prefix" : "exact");
    if (receipt && history.count < limit + receipt.appended)
      throw new Error("Receipt block count does not include the published entries.");
    const entries = history.entries;
    if (!entries || entries.length !== limit || await prefixDigest(entries) !== expected.digest)
      throw new Error("Different chain history. Check the wallet and network before syncing.");
    if (previous && (previous.count > limit || await prefixDigest(entries.slice(0, previous.count)) !== previous.digest))
      throw new Error("Chain history was reset or rewritten. Publication stopped.");
    return entries;
  };
  const entries = await check(finalized);
  if (!receipt && target.chainId !== 31337) {
    const latest = await client.getBlock({ blockTag: "latest" });
    if (latest.number < finalized.number) throw new Error("Inconsistent chain head");
    if (latest.hash !== finalized.hash) await check(latest);
  }
  return entries;
}
