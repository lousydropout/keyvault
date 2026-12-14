import type { Hex, PublicClient } from "viem";
import { keyvaultAbi } from "../keyvault.abi";
import type { Destination } from "./protocol";

export async function finalizedHistory(client: PublicClient, target: Destination, local: string[]) {
  if (await client.getChainId() !== target.chainId) throw new Error("RPC network mismatch");
  const block = await client.getBlock({ blockTag: target.chainId === 31337 ? "latest" : "finalized" });
  if (!block.hash || block.number == null) throw new Error("Missing finalized block");
  const read = { address: target.contract as Hex, abi: keyvaultAbi, blockNumber: block.number };
  const wallet = target.wallet as Hex;
  const count = Number(await client.readContract({ ...read, functionName: "numEntries", args: [wallet] }));
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid entry count");
  if (count > local.length) return { count, entries: null };
  // Check the entire prefix, including same-length histories on other chains.
  for (let offset = 0; offset < count; offset += 20) {
    const length = Math.min(20, count - offset);
    const rows = await client.readContract({ ...read, functionName: "getEntries",
      args: [wallet, BigInt(offset), BigInt(length)] });
    if (rows.length !== length || rows.some((entry, i) => local[offset + i] !== entry))
      throw new Error("Different chain history");
  }
  if ((await client.getBlock({ blockNumber: block.number })).hash !== block.hash)
    throw new Error("Chain changed during verification");
  return { count, entries: local.slice(0, count) };
}
