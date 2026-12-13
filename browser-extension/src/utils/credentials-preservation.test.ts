import { describe, expect, it } from "bun:test";
import {
  CURRENT_VERSION, PasswordCred, decryptAndCategorizeEntries,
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
