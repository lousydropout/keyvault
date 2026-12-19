import { prefixDigest } from "./finality";
import { expect, it } from "bun:test";
import { encodeFunctionData, type PublicClient } from "viem";
import { keyvaultAbi } from "../keyvault.abi";
import { generateKey } from "../utils/encryption";
import { basePasswordCred } from "../utils/credentials";
import { SyncProtocol, emptyJournal, type Journal } from "./protocol";
import { fromIntent, publishFrozen, type Outbox, type Publication } from "./publication";

const target = { chainId: 592, wallet: "0x" + "a".repeat(40), contract: "0x" + "b".repeat(40) };
const hash = `0x${"1".repeat(64)}` as const;
const blockHash = "0x" + "2".repeat(64);
const entry = "1234567890123456encoded";
const original = Array.from({ length: 7 }, (_, i) => entry + i);
const request: Publication = { ...target, prefix: await prefixDigest(original), id: crypto.randomUUID(), entries: [entry], startIndex: 7 };

function harness() {
  const state: Outbox = {};
  const store = { async update<T>(change: (state: Outbox) => T) { return change(state); } };
  const rpc = { history: [...original], final: true, wrong: false, entries: [entry], stored: [entry], canonical: true };
  const client = {
    getChainId: async () => target.chainId,
    getTransaction: async () => ({
      hash, blockHash, from: target.wallet, to: target.contract,
      input: rpc.wrong ? "0x" : encodeFunctionData({ abi: keyvaultAbi, functionName: "storeEntries", args: [rpc.entries] }),
    }),
    waitForTransactionReceipt: async () => ({ transactionHash: hash, blockHash, from: target.wallet,
      to: target.contract, blockNumber: 8n, status: "success" }),
    getBlock: async () => ({ hash: rpc.canonical ? blockHash : "stale", number: rpc.final ? 8n : 7n }),
    readContract: async ({ functionName, args, address }: { functionName: string; args: [string, bigint, bigint]; address: string }) => {
      expect(args[0]).toBe(target.wallet);
      expect(address).toBe(target.contract);
      if (functionName === "numEntries") return BigInt(rpc.history.length);
      const start = Number(args[1]);
      return start === rpc.history.length ? rpc.stored : rpc.history.slice(start, start + Number(args[2]));
    },
  } as unknown as PublicClient;
  return { rpc, client, state, store };
}
const noSend = async () => { throw new Error("Unexpected wallet request"); };

it("freezes a lost response and retries exactly the original bytes in recovery mode", async () => {
  const { client, state, store, rpc } = harness();
  await expect(publishFrozen(store, client, async data => {
    expect(state.pending?.entries).toEqual([entry]);
    expect(data.resumeOnly).toBe(false);
    return undefined;
  }, request)).rejects.toThrow("hash");
  await expect(publishFrozen(store, client, noSend, { ...request, entries: [entry + "new"] })).rejects.toThrow("Resume");
  await publishFrozen(store, client, async data => {
    expect(data.resumeOnly).toBe(true);
    expect(data.startIndex).toBe(7);
    expect(data.encrypteds[0].ciphertext).toBe("encoded");
    rpc.history.push(entry);
    return hash;
  }, structuredClone(state.pending!));
  expect(state.pending).toBeUndefined();
});

it("rejects a page-supplied unrelated transaction and keeps the batch through read-back failures", async () => {
  const { client, rpc, state, store } = harness();
  rpc.wrong = true;
  await expect(publishFrozen(store, client, async () => hash, request)).rejects.toThrow("does not match");
  expect(state.pending?.hash).toBeUndefined();
  rpc.wrong = false;
  rpc.stored = [];
  await expect(publishFrozen(store, client, async () => hash, state.pending!)).rejects.toThrow("history changed");
  expect(state.pending?.hash).toBe(hash);
  rpc.stored = [entry];
  rpc.history.push(entry);
  rpc.canonical = false;
  await expect(publishFrozen(store, client, noSend, state.pending!)).rejects.toThrow("canonical");
  rpc.canonical = true;
  await publishFrozen(store, client, noSend, state.pending!);
  expect(state.pending).toBeUndefined();
});

it("advances the frozen range only after each batch of twenty is verified", async () => {
  const { client, rpc, state, store } = harness();
  const entries = Array.from({ length: 21 }, (_, i) => entry + i);
  const starts: number[] = [];
  await publishFrozen(store, client, async data => {
    starts.push(data.startIndex);
    rpc.stored = rpc.entries = state.pending!.entries.slice(0, 20);
    rpc.history.push(...rpc.stored);
    return hash;
  }, { ...request, entries });
  expect(starts).toEqual([7, 27]);
  expect(state.pending).toBeUndefined();
});

it("resumes a versioned journal intent after restart without contacting the page", async () => {
  const { client, rpc, state, store } = harness();
  const scope = { vault: crypto.randomUUID(), epoch: 1 };
  const journal = emptyJournal(scope);
  const disk = { async update<T>(change: (state: Journal) => T) { return change(journal); } };
  const key = await generateKey();
  const protocol = new SyncProtocol(scope, key, disk);
  const row = await protocol.save({ ...basePasswordCred, id: 10, url: "https://example.test" });
  const { intent, entries } = await protocol.prepare(target, [row.id], 9);
  rpc.history.push("8", "9");
  rpc.stored = rpc.entries = entries;
  rpc.final = false;
  await expect(publishFrozen(store, client, async data => {
    expect(data.encrypteds[0].wire).toBe(entries[0]);
    return hash;
  }, await fromIntent(protocol, intent.id), protocol)).rejects.toThrow("finality");
  expect(state.pending).toBeUndefined();
  const restored = new SyncProtocol(scope, key, disk);
  const saved = await fromIntent(restored, intent.id);
  expect(saved).toMatchObject({ hash, startIndex: 9, entries });
  rpc.final = true;
  // Even a matching getEntries response is insufficient when this block
  // reports fewer entries than the journal intent would require.
  await expect(publishFrozen(store, client, noSend, saved, restored)).rejects.toThrow(/count/);
  expect((await restored.status()).pending).toEqual([row.id]);
  rpc.history.push(...entries);
  await publishFrozen(store, client, noSend, saved, restored);
  expect((await restored.status()).pending).toEqual([]);
});

it("blocks equal-length divergence, resets and unavailable evidence before any wallet request", async () => {
  for (const history of [["other", ...original.slice(1)], original.slice(1), [], [...original, "other"]]) {
    const { client, rpc, store, state } = harness();
    rpc.history = history;
    await expect(publishFrozen(store, client, noSend, request)).rejects.toThrow(/history|count/);
    expect(state.pending).toBeUndefined();
  }
  const { client, store, state } = harness();
  client.readContract = async () => { throw new Error("RPC unavailable"); };
  await expect(publishFrozen(store, client, noSend, request)).rejects.toThrow("unavailable");
  expect(state.pending).toBeUndefined();
});

it("blocks a previously confirmed chain reset even after refreshing to a smaller count", async () => {
  const { client, store, rpc, state } = harness();
  await publishFrozen(store, client, async () => { rpc.history.push(entry); return hash; }, request);
  rpc.history = [];
  await expect(publishFrozen(store, client, noSend, {
    ...request, startIndex: 0, prefix: await prefixDigest([]),
  })).rejects.toThrow("reset");
  expect(state.pending).toBeUndefined();
});

it("checks the prior prefix again at the receipt even if the appended range matches", async () => {
  const { client, store, rpc, state } = harness();
  await expect(publishFrozen(store, client, async () => {
    rpc.history[0] = "other";
    rpc.history.push(entry);
    return hash;
  }, request)).rejects.toThrow("Different chain history");
  expect(state.pending?.hash).toBe(hash);
});

it("checks a newer unfinalized head for same-count replacement before requesting a signature", async () => {
  const { client, store, state } = harness();
  const moving = {
    ...client,
    getBlock: async ({ blockTag, blockNumber }: { blockTag?: string; blockNumber?: bigint }) => {
      const number = blockNumber ?? (blockTag === "latest" ? 9n : 8n);
      return { number, hash: "block-" + number };
    },
    readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber: bigint }) => {
      if (functionName === "numEntries") return BigInt(original.length);
      return blockNumber === 8n ? original : [...original.slice(0, -1), "replacement"];
    },
  } as unknown as PublicClient;
  await expect(publishFrozen(store, moving, noSend, request)).rejects.toThrow("Different chain history");
  expect(state.pending).toBeUndefined();
});

it("does not close a publication if the receipt block count omits the reported batch", async () => {
  const { client, state, store, rpc } = harness();
  // The RPC returns the expected bytes for getEntries, but numEntries
  // still reports the old length at the very same block.
  await expect(publishFrozen(store, client, async () => hash, request)).rejects.toThrow(/count/);
  expect(state.pending?.hash).toBe(hash);
  rpc.history.push(entry);
  await publishFrozen(store, client, noSend, state.pending!);
  expect(state.pending).toBeUndefined();
});
