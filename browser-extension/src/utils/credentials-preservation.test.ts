import { describe, expect, it } from "bun:test";
import {
  CURRENT_VERSION, type Cred, PasswordCred, decryptAndCategorizeEntries, flattenCredsByUrl, isPasswordAdditionCred,
  encryptEntries, reconcileChainRead, prunePendingCreds, getCredsByUrl, mergeCredsByUrl,
} from "./credentials";
import { generateKey } from "./encryption";

const saved: PasswordCred = {
  version: CURRENT_VERSION, type: 0, id: 101, timestamp: 1,
  url: "https://example.com", username: "synthetic-user",
  password: "synthetic-password", description: "test only", isDeleted: false,
};
const edit: PasswordCred = { ...saved, timestamp: 2, password: "synthetic-edit" };
const deletion: PasswordCred = {
  version: CURRENT_VERSION, type: 0, id: saved.id, timestamp: 3,
  url: saved.url, isDeleted: true,
};
const unrelated: PasswordCred = { ...saved, id: 202 };

describe("pending revision preservation", () => {
  it("reopening cached history leaves every pending revision intact", async () => {
    const key = await generateKey();
    const read = await reconcileChainRead(key, [await encryptEntries(key, [edit])], []);
    expect(read.credentials).toEqual([edit]);
    expect(read.reconcilePending([edit])).toEqual([edit]);
  });

  it("only fresh chain records can acknowledge work, preserving later edits", async () => {
    const key = await generateKey();
    const read = await reconcileChainRead(key,
      [await encryptEntries(key, [unrelated])], [await encryptEntries(key, [edit])]);
    expect(read.reconcilePending([unrelated, edit, deletion])).toEqual([unrelated, deletion]);
  });

  it("merges a pending URL change into the confirmed history without changing confirmed input", () => {
    const moved = { ...edit, url: "https://moved.example.com" };
    const confirmed = getCredsByUrl([saved]);
    const merged = mergeCredsByUrl(confirmed, getCredsByUrl([moved]));
    expect(merged[saved.url]).toBeUndefined();
    expect(merged[moved.url]).toEqual([[saved, moved]]);
    expect(confirmed).toEqual(getCredsByUrl([saved]));
  });

  it("keeps a pending tombstone as the latest revision in the displayed history", () => {
    const merged = mergeCredsByUrl(getCredsByUrl([saved]), getCredsByUrl([edit, deletion]));
    expect(merged[saved.url]).toEqual([[saved, edit, deletion]]);
  });

  it("does not discard conflicting content with the same ID and timestamp when merging", () => {
    const conflicting = { ...saved, password: "different" };
    const merged = mergeCredsByUrl(getCredsByUrl([saved]), getCredsByUrl([saved, conflicting]));
    expect(merged[saved.url]).toEqual([[saved, conflicting]]);
  });

  it.each([
    ["newer edit", edit], ["deletion", deletion],
    ["same-timestamp conflicting content", { ...saved, password: "conflict" }],
  ] as const)("an old saved record cannot acknowledge a %s", (_, pending) => {
    expect(prunePendingCreds([saved], [pending])).toEqual([pending]);
  });

  it("acknowledges an exact revision but preserves a different credential", () => {
    expect(prunePendingCreds([{ ...edit }], [edit, unrelated])).toEqual([unrelated]);
  });

  it("acknowledges an exact saved tombstone", () => {
    expect(prunePendingCreds([{ ...deletion }], [deletion])).toEqual([]);
  });

  it.each([
    ["empty remote", [], [edit]],
    ["unrelated remote", [unrelated], [edit]],
    ["old revision", [saved], [edit]],
    ["old revision before deletion", [saved], [deletion]],
    ["partial acknowledgement", [edit], [edit, unrelated]],
  ] as const)("refresh preserves unconfirmed work: %s", async (_, remote, pending) => {
    const key = await generateKey();
    const encrypted = await encryptEntries(key, [...remote]);
    const result = await decryptAndCategorizeEntries(key, remote.length ? [encrypted] : [], [...pending]);
    const expected = remote[0] === edit ? [unrelated] : [...pending];
    expect(result.errors).toEqual([]);
    expect(result.pendings).toEqual(expected);
  });

  it("rejects modified ciphertext without acknowledging the pending revision", async () => {
    const key = await generateKey();
    const encrypted = await encryptEntries(key, [edit]);
    const bytes = Buffer.from(encrypted.ciphertext, "base64");
    bytes[0] ^= 1;
    const result = await decryptAndCategorizeEntries(key, [
      { ...encrypted, ciphertext: bytes.toString("base64") },
    ], [edit]);
    expect(result.errors).toHaveLength(1);
    expect(result.pendings).toEqual([edit]);
  });

  it("clears pending only after the exact encrypted revision is read back", async () => {
    const key = await generateKey();
    const result = await decryptAndCategorizeEntries(
      key, [await encryptEntries(key, [edit])], [edit],
    );
    expect(result.errors).toEqual([]);
    expect(result.pendings).toEqual([]);
  });
});

// Port the pre-batching credentials2.test.ts cases (a7362c9). Published
// revisions are immutable. Only the pending queue loses acknowledged rows.
describe("encrypted entry replay across batch boundaries", () => {
  it("reconciles all 128 subsets of seven interleaved revisions like individual acknowledgements", async () => {
    const key = await generateKey();
    const surviving = { ...unrelated, timestamp: 6 };
    const pending = [saved, edit, { ...edit, timestamp: 3 }, { ...unrelated, timestamp: 4 },
      { ...edit, timestamp: 5 }, surviving, { ...deletion, timestamp: 7 }];
    const original = structuredClone(pending);
    for (let mask = 0; mask < 1 << pending.length; mask++) {
      const confirmed = pending.filter((_, i) => mask & (1 << i));
      const remaining = pending.filter((_, i) => !(mask & (1 << i)));
      const entries = confirmed.length ? [await encryptEntries(key, confirmed)] : [];
      const read = await reconcileChainRead(key, [], entries);
      expect(read.errors).toEqual([]);
      expect(read.credentials).toEqual(confirmed);
      const bulk = read.reconcilePending(pending);
      expect(bulk).toEqual(remaining);
      let individual: Cred[] = [...pending];
      for (const row of confirmed) individual = prunePendingCreds([row], individual);
      expect(bulk).toEqual(individual);
      expect(read.reconcilePending(bulk)).toEqual(remaining);
      const merged = mergeCredsByUrl(getCredsByUrl(read.credentials), getCredsByUrl(bulk));
      expect(merged).toEqual(getCredsByUrl(original));
      expect(flattenCredsByUrl(merged).filter(isPasswordAdditionCred)).toEqual([surviving]);
    }
    expect(pending).toEqual(original);
  });

  it("keeps the older offline edit in history without letting it roll back a newer on-chain edit", async () => {
    const key = await generateKey();
    const a = (timestamp: number) => ({ ...saved, timestamp, password: "a" + timestamp });
    const b = (timestamp: number) => ({ ...unrelated, timestamp, password: "b" + timestamp });
    const confirmed = [a(1), b(2), a(3), a(6)];
    const pending = [a(1), b(2), b(4), a(5)];
    const entries = await Promise.all([confirmed.slice(0, 2), confirmed.slice(2)].map(rows => encryptEntries(key, rows)));
    const result = await decryptAndCategorizeEntries(key, entries, pending);
    expect(result.errors).toEqual([]);
    expect(result.pendings).toEqual([b(4), a(5)]);
    expect(result.passwords[saved.url]).toEqual([[a(1), a(3), a(5), a(6)], [b(2), b(4)]]);
    expect(flattenCredsByUrl(result.passwords)).toEqual([a(6), b(4)]);
    const next = await decryptAndCategorizeEntries(key, [...entries, await encryptEntries(key, [a(7), b(8)])], pending);
    expect(next.passwords[saved.url]).toEqual([[b(2), b(4), b(8)], [a(1), a(3), a(5), a(6), a(7)]]);
    expect(flattenCredsByUrl(next.passwords)).toEqual([b(8), a(7)]);
  });
});
