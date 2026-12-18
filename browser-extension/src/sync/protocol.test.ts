import { expect, it } from "bun:test";
import { generateKey } from "../utils/encryption";
import { basePasswordCred } from "../utils/credentials";
import { MemoryCache } from "./memoryCache";
import { SyncProtocol, emptyJournal, decodeEntry, serialize, type Journal, type Store } from "./protocol";

const scope = { vault: crypto.randomUUID(), epoch: 1 };
const target = { chainId: 592, wallet: "0x" + "a".repeat(40), contract: "0x" + "b".repeat(40) };
const hash = "0x" + "1".repeat(64);
const block = "0x" + "2".repeat(64);
const cred = { ...basePasswordCred, id: 17, url: "https://private.example", password: "synthetic-secret" };
class Disk implements Store {
  state = emptyJournal(scope);
  fail = false;
  async update<T>(change: (journal: Journal) => T) {
    const next = structuredClone(this.state);
    const result = change(next);
    if (this.fail) throw new Error("quota");
    this.state = next;
    return result;
  }
}
async function setup() {
  const key = await generateKey();
  const disk = new Disk();
  const cache = new MemoryCache(1);
  const device = (storage = new Disk()) => new SyncProtocol(scope, key, storage);
  return { a: device(disk), b: device(), cache, device, disk, key };
}

it("saves offline and transfers only encrypted revisions through paginated reads", async () => {
  const { a, b, cache, disk } = await setup();
  const first = await a.save(cred);
  const second = await a.save({ ...cred, password: "next" }, { item: first.item, heads: [first.id] });
  expect(JSON.stringify(disk.state)).not.toContain(cred.password);
  expect(JSON.stringify(disk.state)).not.toContain(cred.url);
  await a.push(cache, first.item);
  await b.pull(cache);
  await b.pull(cache);
  expect((await b.status()).pending).toEqual([first.id, second.id]);
  expect((await a.status()).pending).toEqual([first.id, second.id]);
  expect(await b.credential(second.id)).toEqual({ ...cred, password: "next" });
});

it("keeps concurrent edit and deletion across restart and publishes an explicit resolution", async () => {
  const { a, cache, device, disk: firstDisk } = await setup();
  const disk = new Disk();
  const b = device(disk);
  const original = await a.save(cred);
  await a.push(cache, original.item);
  await b.pull(cache);
  const base = { item: original.item, heads: [original.id] };
  const edit = await a.save({ ...cred, password: "changed" }, base);
  const deletion = await b.save({ id: cred.id, timestamp: 5, type: 0, version: 1,
    isDeleted: true, url: cred.url }, base);
  // Either encryption check can complete first. Restart the device that
  // observed the conflict and verify the resolution on its peer.
  const outcomes = await Promise.all([a.push(cache, base.item), b.push(cache, base.item)]);
  expect([...outcomes].sort()).toEqual(["conflict", "stored"]);
  const firstWon = outcomes[0] === "stored";
  const restarted = device(firstWon ? disk : firstDisk);
  const winner = firstWon ? a : b;
  const conflict = (await restarted.status()).items[0];
  expect(new Set(conflict.heads)).toEqual(new Set([edit.id, deletion.id]));
  await expect(restarted.save(cred, base)).rejects.toThrow("Stale");
  await expect(restarted.prepare(target, [deletion.id])).rejects.toThrow("Conflicting");
  const resolved = await restarted.save(cred, conflict);
  expect(await restarted.push(cache, base.item)).toBe("stored");
  await winner.pull(cache);
  expect((await winner.status()).items[0].heads).toEqual([resolved.id]);
  expect(await winner.credential(deletion.id)).toMatchObject({ isDeleted: true });
  expect(await winner.credential(edit.id)).toMatchObject({ password: "changed" });
});

it("retries the original bytes after a lost response and preserves an edit made during upload", async () => {
  const { a, disk, cache, device } = await setup();
  const first = await a.save(cred);
  const second = { ...cred, password: "during upload" };
  const lost = {
    read: cache.read.bind(cache),
    async append(...args: Parameters<MemoryCache["append"]>): Promise<never> {
      await cache.append(...args);
      await a.save(second, { item: first.item, heads: [first.id] });
      throw new Error("timeout");
    },
  };
  await expect(a.push(lost, first.item)).rejects.toThrow("timeout");
  const restart = device(disk);
  expect((await restart.status()).copied).toEqual([]);
  await restart.push(cache, first.item);
  const remote = await cache.read(scope, null);
  expect(serialize(remote.records[0])).toEqual(serialize(first));
  expect((await cache.read(scope, first.id)).more).toBe(false);
  expect((await restart.status()).pending).toHaveLength(2);
});

it("rejects a poisoned page without acknowledging its cursor or replacing valid state", async () => {
  const { a, b, cache } = await setup();
  const row = await a.save(cred);
  await a.push(cache, row.item);
  for (const patch of [{ epoch: 2 }, { vault: crypto.randomUUID() }, { item: crypto.randomUUID() },
    { id: crypto.randomUUID() }, { ciphertext: "AAAA" }, { version: 2 }, { parents: [crypto.randomUUID()] }]) {
    const bad = { ...row, ...patch } as typeof row;
    await expect(b.pull({ append: cache.append.bind(cache), read: async () =>
      ({ records: [row, bad], cursor: "bad", more: false }) })).rejects.toThrow();
    expect((await b.status()).pending).toEqual([]);
  }
  await b.pull(cache);
  expect(await b.credential(row.id)).toEqual(cred);
  await expect(cache.append(scope, [{ ...row, ciphertext: "AAAA" }])).rejects.toThrow("collision");
});

it("refuses a missing ancestor and keeps local changes recoverable after a failed write", async () => {
  const { a, b, cache, disk } = await setup();
  const first = await a.save(cred);
  const next = await a.save(cred, { item: first.item, heads: [first.id] });
  await expect(b.pull({ append: cache.append.bind(cache), read: async () =>
    ({ records: [next], cursor: next.id, more: false }) })).rejects.toThrow("parent");
  disk.fail = true;
  await expect(a.save(cred)).rejects.toThrow("quota");
  disk.fail = false;
  expect((await a.status()).pending).toEqual([first.id, next.id]);
});

it("binds confirmation to frozen bytes and destination, and reverses it on reorg", async () => {
  const { a, device, disk } = await setup();
  const first = await a.save(cred);
  const destination = { ...target };
  const { intent, entries } = await a.prepare(destination, [first.id]);
  destination.chainId = 8453;
  const later = await a.save(cred, { item: first.item, heads: [first.id] });
  const restarted = device(disk);
  expect(await restarted.resume(intent.id)).toEqual({ intent, entries });
  await expect(restarted.prepare(target, [first.id])).rejects.toThrow("reserved");
  await restarted.submitted(intent.id, hash);
  const evidence = { ...target, entries, hash, block, finalized: true, success: true };
  for (const patch of [{ chainId: 8453 }, { wallet: target.contract }, { contract: target.wallet },
    { success: false, finalized: false }, { finalized: false }, { hash: block }, { entries: [serialize(later)] }]) {
    expect(await restarted.verify(intent.id, async () => ({ ...evidence, ...patch }))).toBe(false);
    expect((await restarted.status()).pending).toEqual([first.id, later.id]);
  }
  expect(await restarted.verify(intent.id, async () => evidence)).toBe(true);
  expect((await restarted.status()).pending).toEqual([later.id]);
  expect(await restarted.credential(first.id)).toEqual(cred);
  expect(await restarted.verify(intent.id, async () => null)).toBe(false);
  expect((await restarted.status()).pending).toEqual([first.id, later.id]);
});

it("releases a refused or definitively reverted batch but keeps uncertain submissions reserved", async () => {
  const { a } = await setup();
  const row = await a.save(cred);
  const first = await a.prepare(target, [row.id]);
  await a.rejectedBeforeBroadcast(first.intent.id);
  const retry = await a.prepare(target, [row.id]);
  expect(retry.entries).toEqual(first.entries);
  await a.submitted(retry.intent.id, hash);
  await expect(a.rejectedBeforeBroadcast(retry.intent.id)).rejects.toThrow("submitted");
  await a.verify(retry.intent.id, async () => null);
  await expect(a.prepare(target, [row.id])).rejects.toThrow("reserved");
  await a.verify(retry.intent.id, async () => ({
    ...target, entries: retry.entries, hash, block, finalized: true, success: false,
  }));
  expect((await a.prepare(target, [row.id])).entries).toEqual(first.entries);
});

it("keeps independent credentials separate even when legacy IDs coincide", async () => {
  const { a, b, cache } = await setup();
  const left = await a.save(cred);
  const right = await b.save(cred);
  await Promise.all([a.push(cache, left.item), b.push(cache, right.item)]);
  await a.pull(cache);
  expect((await a.status()).items).toHaveLength(2);
  await expect(a.save({ ...cred, id: 42 }, { item: left.item, heads: [left.id] }))
    .rejects.toThrow("Unrelated");
});

it("restores authenticated wire entries with the correct vault key only", async () => {
  const { a, key } = await setup();
  const row = await a.save(cred);
  const entry = serialize(row);
  expect(await decodeEntry(key, scope, entry)).toEqual({ row, credential: cred });
  await expect(decodeEntry(await generateKey(), scope, entry)).rejects.toThrow();
  await expect(decodeEntry(key, scope, serialize({ ...row, item: crypto.randomUUID() }))).rejects.toThrow();
});

it("migrates mixed histories once, preserving pending revisions and existing operation IDs", async () => {
  const { key, a, b } = await setup();
  const { encryptEntries, decryptEntry } = await import("../utils/credentials");
  const { parseEncryptedText } = await import("../utils/encryption");
  const legacy = await encryptEntries(key, [cred]);
  const modern = await a.save({ ...cred, id: 99 });
  const history = [legacy.iv + legacy.ciphertext, serialize(modern)];
  const pending = [{ ...cred, password: "offline change", timestamp: cred.timestamp + 1 }];
  await b.migrate(history, pending);
  const result = await b.status();
  expect(result.pending).toHaveLength(1);
  expect(await b.credential(result.pending[0])).toEqual(pending[0]);
  expect(await b.credential(modern.id)).toMatchObject({ id: 99 });
  expect(await decryptEntry(key, parseEncryptedText(history[1]), 1, scope))
    .toMatchObject({ success: true, creds: [{ id: 99 }] });
  await b.migrate(history, pending);
  expect(await b.status()).toEqual(result);
  await expect(b.migrate(history, [])).rejects.toThrow("empty journal");
  await expect(b.prepare(target, [modern.id])).rejects.toThrow("imported history");
  expect(result.items).toHaveLength(2);
});

it("does not partially migrate damaged history or an envelope from a different vault", async () => {
  const { a, b } = await setup();
  const row = await a.save(cred);
  await expect(b.migrate([serialize(row), "damaged"], [cred])).rejects.toThrow();
  await expect(b.migrate([serialize({ ...row, vault: crypto.randomUUID() })], [])).rejects.toThrow();
  expect((await b.status()).items).toEqual([]);
});

it("reconstructs legacy ancestors when another device restores a published edit", async () => {
  const { a, b, key } = await setup();
  const { encryptEntries } = await import("../utils/credentials");
  const old = await encryptEntries(key, [cred]);
  const entry = old.iv + old.ciphertext;
  await a.migrate([entry], [{ ...cred, password: "updated" }]);
  const publication = await a.prepare(target, (await a.status()).pending);
  await b.migrate([entry, ...publication.entries], []);
  expect((await b.status()).items).toEqual((await a.status()).items);
  expect((await b.status()).pending).toEqual([]);
});

it("reconciles independently wrapped ancestors and preserves divergent edits", async () => {
  const { a, b, key, cache } = await setup();
  const { encryptEntries } = await import("../utils/credentials");
  const old = await encryptEntries(key, [cred]);
  const history = [old.iv + old.ciphertext];
  await a.migrate(history, [{ ...cred, password: "left" }]);
  await b.migrate(history, [{ ...cred, password: "right" }]);
  const [{ item }] = (await a.status()).items;
  await a.push(cache, item);
  await b.pull(cache);
  expect((await b.status()).items[0].heads).toHaveLength(2);
  await expect(b.push(cache, item)).rejects.toThrow("resolution");
});

it("rejects a validly encrypted substitute for a synthetic ancestor", async () => {
  const { a, key, cache, disk } = await setup();
  const { encryptEntries } = await import("../utils/credentials");
  const { encrypt, decrypt } = await import("../utils/encryption");
  const old = await encryptEntries(key, [cred]);
  await a.migrate([old.iv + old.ciphertext], []);
  const row = disk.state.records[0];
  const payload = await decrypt(key, row) as { binding: string };
  const changed = await encrypt(key, { ...payload, credential: { ...cred, password: "different" } });
  await cache.append(scope, [{ ...row, ...changed }]);
  await expect(a.pull(cache)).rejects.toThrow("collision");
  expect(disk.state.cursor).toBeNull();
  expect(await a.credential(row.id)).toEqual(cred);
});

it("requires publication parents in order and on the same destination", async () => {
  const { a } = await setup();
  const first = await a.save(cred);
  const next = await a.save(cred, { item: first.item, heads: [first.id] });
  await expect(a.prepare(target, [next.id])).rejects.toThrow("parents");
  await expect(a.prepare(target, [next.id, first.id])).rejects.toThrow("parents");
  const { intent, entries } = await a.prepare(target, [first.id]);
  await a.submitted(intent.id, hash);
  await expect(a.prepare(target, [next.id])).rejects.toThrow("parents");
  await a.verify(intent.id, async () => ({ ...target, hash, block, entries, finalized: true, success: true }));
  await expect(a.prepare({ ...target, chainId: 8453 }, [next.id])).rejects.toThrow("parents");
  expect((await a.prepare(target, [next.id])).entries).toEqual([serialize(next)]);
});

it("restores OTP counters and usable passkeys from encrypted revisions on a second device", async () => {
  const { createPasskey, parsePasskeyRequest, signPasskey } = await import("../utils/passkeys");
  const { parseOtp, otpCode } = await import("../utils/otp");
  const { a, b, cache, disk } = await setup();
  const origin = "https://example.test";
  const options = { ids: [], challenge: "AQIDBAUGBwgJCgsMDQ4PEA", username: "alice", userHandle: "AQI", es256: true };
  const request = parsePasskeyRequest({ ...options, kind: "create" }, origin);
  if (request.kind !== "create") throw new Error();
  const { passkey } = await createPasskey(request);
  const otp = parseOtp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "hotp", "1");
  const login = { ...cred, url: origin, otp, passkeys: [passkey], linkedSites: ["https://second.example"] };
  const row = await a.save(login);
  await a.push(cache, row.item);
  await b.pull(cache);
  const restored = await b.credential(row.id);
  expect(restored).toEqual(login);
  expect(JSON.stringify(disk.state)).not.toContain(otp.secret);
  expect(JSON.stringify(disk.state)).not.toContain(passkey.privateKey);
  expect(JSON.stringify(disk.state)).not.toContain(login.linkedSites[0]);
  const get = parsePasskeyRequest({ ...options, kind: "get" }, origin);
  if (get.kind !== "get" || restored.type !== 0 || restored.isDeleted) throw new Error();
  expect((await signPasskey(get, restored.passkeys![0])).id).toBe(passkey.id);
  expect(await otpCode(restored.otp!)).toBe("287082");
});
