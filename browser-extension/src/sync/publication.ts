import { encodeFunctionData, type Hex, type PublicClient } from "viem";
import { checkPrefix, prefixDigest, type ChainPoint } from "./finality";
import { keyvaultAbi } from "../keyvault.abi";
import type { Destination, SyncProtocol } from "./protocol";
import { parseEncryptedText } from "../utils/encryption";

export type Publication = Destination & {
  id: string;
  startIndex: number;
  entries: string[];
  sent?: boolean;
  hash?: Hex;
  intentId?: string;
  prefix?: string;
};
export type Outbox = { pending?: Publication; confirmed?: Record<string, ChainPoint> };
type Store = { update<T>(change: (state: Outbox) => T): Promise<T> };
type Send = (data: {
  address: string; chainId: number; startIndex: number; publicationId: string;
  resumeOnly: boolean; encrypteds: ReturnType<typeof parseEncryptedText>[];
}) => Promise<unknown>;

export async function fromIntent(protocol: SyncProtocol, id: string): Promise<Publication> {
  const { intent, entries } = await protocol.resume(id);
  if (intent.startIndex === undefined || intent.block) throw new Error("Expected an open intent with a frozen range");
  return { id, intentId: id, entries, startIndex: intent.startIndex, contract: intent.contract,
    wallet: intent.wallet, chainId: intent.chainId, hash: intent.hash as Hex | undefined };
}

// The caller holds a publication lock across network operations. Keep storage
// updates short so locking the vault can invalidate the session between steps.
export async function publishFrozen(store: Store, client: PublicClient, send: Send,
  request: Publication, protocol?: SyncProtocol) {
  const job = structuredClone(request);
  if (!Number.isSafeInteger(job.startIndex) || job.startIndex < 0 ||
      !job.entries.length || !Number.isSafeInteger(job.startIndex + job.entries.length))
    throw new Error("Invalid publication range");
  if (job.intentId) {
    if (!protocol) throw new Error("Unlock the sync journal first");
    const original = await fromIntent(protocol, job.intentId);
    if (original.id !== job.id || original.wallet !== job.wallet || original.chainId !== job.chainId ||
        original.contract !== job.contract || original.startIndex !== job.startIndex ||
        JSON.stringify(original.entries) !== JSON.stringify(job.entries)) throw new Error("Intent mismatch");
    job.hash = original.hash ?? job.hash;
  }
  if (await client.getChainId() !== job.chainId) throw new Error("RPC network mismatch");
  const wallet = job.wallet.toLowerCase() as Hex;
  const contract = job.contract.toLowerCase() as Hex;
  const destination = JSON.stringify([job.chainId, contract, wallet]);
  const previous = await store.update(state => {
    if (state.pending && JSON.stringify(state.pending) !== JSON.stringify(request))
      throw new Error("Resume the saved publication first");
    if (job.intentId) state.pending = structuredClone(job);
    return state.confirmed?.[destination];
  });
  const save = (done = false, point?: ChainPoint) => store.update(state => {
    if (state.pending && state.pending.id !== job.id) throw new Error("Publication changed");
    if (point) (state.confirmed ??= {})[destination] = point;
    if (done) delete state.pending;
    else state.pending = structuredClone(job);
  });

  while (job.entries.length) {
    const entries = job.entries.slice(0, 20);
    const data = encodeFunctionData({ abi: keyvaultAbi, functionName: "storeEntries", args: [entries] });
    let hash: unknown = job.hash;
    if (!hash) {
      const resumeOnly = !!job.sent;
      if (!job.intentId && !resumeOnly) {
        if (!job.prefix) throw new Error("Missing verified prefix. Prepare a new publication.");
        await checkPrefix(client, job, { count: job.startIndex, digest: job.prefix }, previous);
      }
      const encrypteds = entries.map(parseEncryptedText);
      job.sent = true;
      await save(false, !job.intentId && !resumeOnly && job.prefix ? { count: job.startIndex, digest: job.prefix } : undefined);
      hash = await send({ publicationId: crypto.randomUUID(), resumeOnly, chainId: job.chainId,
        address: wallet, startIndex: job.startIndex, encrypteds });
    }
    if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash))
      throw new Error("Waiting for a transaction hash. Resume with the Keyvault website open.");
    // A page message is a hint. Check the transaction on the extension's RPC
    // before pinning its hash, including when the website claims success.
    const tx = await client.getTransaction({ hash: hash as Hex });
    if (tx.hash !== hash || tx.from.toLowerCase() !== wallet || tx.to?.toLowerCase() !== contract || tx.input !== data)
      throw new Error("Transaction does not match the frozen batch");
    job.hash = tx.hash;
    await save();
    if (job.intentId) {
      // Once the journal owns the hash it can reconstruct the entire request.
      // Clear the temporary copy before verification closes the intent.
      await protocol!.submitted(job.intentId, tx.hash);
      await save(true);
    }
    const receipt = await client.waitForTransactionReceipt({ hash: tx.hash, timeout: 60000 });
    if (receipt.transactionHash !== tx.hash || receipt.from.toLowerCase() !== wallet ||
        receipt.to?.toLowerCase() !== contract || (tx.blockHash && tx.blockHash !== receipt.blockHash))
      throw new Error("Receipt mismatch");
    if (job.chainId !== 31337) {
      const finalized = await client.getBlock({ blockTag: "finalized" });
      if (finalized.number < receipt.blockNumber) throw new Error("Waiting for chain finality. Resume later.");
    }
    if (receipt.status === "success") {
      const stored = await client.readContract({ abi: keyvaultAbi, address: contract, functionName: "getEntries",
        args: [wallet, BigInt(job.startIndex), BigInt(entries.length)], blockNumber: receipt.blockNumber });
      if (stored.length !== entries.length || entries.some((entry, i) => entry !== stored[i]))
        throw new Error("Chain history changed. Reconcile the saved range before continuing.");
      // Ordinary batches check this count while re-reading the prefix below.
      // Journal intents finish at protocol.verify and need the same evidence.
      if (job.intentId) {
        const count = await client.readContract({ abi: keyvaultAbi, address: contract, functionName: "numEntries",
          args: [wallet], blockNumber: receipt.blockNumber });
        if (count < BigInt(job.startIndex + entries.length))
          throw new Error("Receipt block count does not include the published entries.");
      }
    } else if (receipt.status !== "reverted") throw new Error("Unknown transaction status");
    const block = await client.getBlock({ blockNumber: receipt.blockNumber });
    if (block.hash !== receipt.blockHash) throw new Error("Transaction is no longer canonical");
    if (job.intentId) {
      const confirmed = await protocol!.verify(job.intentId, async () => ({
        wallet, contract, chainId: job.chainId, hash: tx.hash, block: receipt.blockHash,
        success: receipt.status === "success", finalized: true, entries,
      }));
      if (!confirmed && receipt.status === "success") throw new Error("Journal verification failed");
    }
    if (receipt.status === "reverted") {
      if (!job.intentId) await save(true);
      throw new Error("Transaction reverted. Refresh before preparing another batch.");
    }
    if (job.intentId) return;
    if (!job.prefix) throw new Error("Older publication lacks a prefix. Verify chain history before continuing.");
    const prefix = await checkPrefix(client, job, { count: job.startIndex, digest: job.prefix }, previous,
      { blockNumber: receipt.blockNumber, blockHash: receipt.blockHash, appended: entries.length });
    job.prefix = await prefixDigest([...prefix, ...entries]);
    job.startIndex += entries.length;
    job.entries.splice(0, entries.length);
    delete job.hash;
    delete job.sent;
    await save(!job.entries.length, { count: job.startIndex, digest: job.prefix });
  }
}
