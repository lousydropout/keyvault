import { expect, it } from "bun:test";
import { appendPasswordChange, basePasswordCred, deletePasswordCred, encryptEntries, getCredsByUrl } from "../utils/credentials";
import { exchange, projection, resolveConflict } from "./automatic";
import { finalizedHistory } from "./finality";
import { MemoryCache } from "./memoryCache";
import { emptyJournal, serialize, SyncProtocol } from "./protocol";
import { createVaultBackup, openVaultKeys } from "./vaultKeys";
import type { PublicClient } from "viem";

const first = { ...basePasswordCred, id: 900, url: "https://example.test", password: "initial", timestamp: 1 };
const edit = { ...first, timestamp: 2, password: "changed" };
const target = { chainId: 8453, wallet: "0x" + "1".repeat(40), contract: "0x" + "2".repeat(40) };

async function setup() {
  const { scope, key, signing } = await openVaultKeys(await createVaultBackup());
  function device() {
    const state = emptyJournal(scope);
    return new SyncProtocol(scope, key, { async update(change) { return change(state); } });
  }
  return { a: device(), b: device(), key, signing, cache: new MemoryCache(1) };
}

it("mirrors edits once, keeps in-flight work and prunes only exact bundled revisions", async () => {
  const { a, b, key, signing, cache } = await setup();
  await exchange(a, cache, signing, [first, edit], []);
  await exchange(b, cache, signing, [], []);
  expect((await projection(b)).merge([])).toEqual([first, edit]);
  await exchange(b, cache, signing, [first, edit], []);
  const encrypted = await encryptEntries(key, [first, { ...edit, password: "different" }]);
  await b.observeChain(target, [encrypted.iv + encrypted.ciphertext]);
  const next = { ...edit, timestamp: 3 };
  expect((await projection(b)).merge([first, edit, next])).toEqual([edit, next]);
  expect((await b.status()).pending).toHaveLength(1);
  await b.observeChain(target, []);
  expect((await b.status()).pending).toHaveLength(2);
});

it("separates competing first edits from two offline devices and resolves against both heads", async () => {
  const { a, b, signing, cache } = await setup();
  const deletion = deletePasswordCred(first);
  await exchange(a, cache, signing, [edit], [first]);
  await exchange(b, cache, signing, [deletion], [first]);
  const { conflicts, merge } = await projection(b);
  expect(merge([deletion])).toEqual([deletion]);
  expect(conflicts[0].choices).toEqual([deletion, edit]);
  await resolveConflict(b, conflicts[0], 1);
  await expect(resolveConflict(b, conflicts[0], 0)).rejects.toThrow("Stale");
  await exchange(b, cache, signing, [deletion], [first]);
  await exchange(a, cache, signing, [edit], [first]);
  const result = await projection(a);
  expect(result.conflicts).toHaveLength(0);
  expect(result.merge([edit]).at(-1)).toMatchObject({ password: "changed" });
  expect((await a.status()).pending).toHaveLength(3);
});

it("retains a competing edit when a remote parent has not reached the local view", async () => {
  const { a, b, signing, cache } = await setup();
  await exchange(a, cache, signing, [edit], []);
  await b.pull(cache);
  await exchange(b, cache, signing, [first], []);
  expect((await projection(b)).conflicts[0].choices).toEqual([edit, first]);
});

it("rejects stale password edits and deletions even after the newer edit reaches chain", () => {
  expect(() => appendPasswordChange([edit], first, deletePasswordCred(first), {})).toThrow("changed");
  expect(() => appendPasswordChange([], first, edit, getCredsByUrl([edit]))).toThrow("changed");
  expect(appendPasswordChange([first], first, edit, {})).toEqual([first, edit]);
});

it("retries after service failure without losing a local revision or reusing another endpoint's cursor", async () => {
  const { a, b, signing, cache } = await setup();
  await a.bindMirror("one");
  const offline = { ...cache, async read(): Promise<never> { throw new Error(); }, append: cache.append.bind(cache) };
  expect((await exchange(a, offline, signing, [first], [])).offline).toBe(true);
  expect((await a.status()).copied).toHaveLength(0);
  await exchange(a, cache, signing, [first], []);
  await expect(a.bindMirror("two")).rejects.toThrow("destination");
  await b.pull(cache);
  expect((await projection(b)).merge([])).toEqual([first]);
});

it("requires exact versioned bytes and refuses incomplete or unauthenticated snapshots", async () => {
  const { a, b } = await setup();
  const row = await a.save(first);
  const different = await b.save(first);
  await a.observeChain(target, [serialize(different)]);
  expect((await a.status()).pending).toEqual([row.id]);
  await expect(a.observeChain(target, [serialize(row), "invalid"])).rejects.toThrow();
  expect((await a.status()).pending).toEqual([row.id]);
  await a.observeChain(target, [serialize(row)]);
  expect((await a.status()).pending).toEqual([]);
});

it("pins every page to one finalized block and rejects mismatches or reorgs", async () => {
  const entries = Array.from({ length: 22 }, (_, i) => String(i));
  let canonical = true;
  const client = {
    getChainId: async () => 8453,
    getBlock: async ({ blockTag }: { blockTag?: string }) => {
      if (blockTag) expect(blockTag).toBe("finalized");
      return { number: 10n, hash: blockTag || canonical ? "a" : "b" };
    },
    readContract: async ({ args, blockNumber }: { args: [string] | [string, bigint, bigint]; blockNumber: bigint }) => {
      expect(blockNumber).toBe(10n);
      expect(args[0]).toBe(target.wallet);
      return args.length === 1 ? 22n : entries.slice(Number(args[1]), Number(args[1] + args[2]));
    },
  } as unknown as PublicClient;
  expect((await finalizedHistory(client, target, [])).entries).toBeNull();
  expect((await finalizedHistory(client, target, entries)).entries).toEqual(entries);
  await expect(finalizedHistory(client, target, [...entries.slice(0, 21), "wrong"])).rejects.toThrow("Different");
  canonical = false;
  await expect(finalizedHistory(client, target, entries)).rejects.toThrow("changed");
  await expect(finalizedHistory(client, { ...target, chainId: 1 }, entries)).rejects.toThrow("network");
});
