import { local, storage } from "./vaultFixture";
import { beforeEach, expect, it, vi } from "vitest";
import { CREDS_BY_URL, ENCRYPTEDS, PENDING_CREDS, PUBKEY, STEP } from "@/constants/hookVariables";
import { DASHBOARD } from "@/constants/steps";
import { loadHistory } from "@/side_panel/walletHistory";
import { deletePasswordCred, encryptEntries } from "@/utils/credentials";
import { generateKey } from "@/utils/encryption";
import type { Encrypted } from "@/utils/encryption";
import { protect, reveal } from "@/utils/localVault";
import { readLatest, readPending } from "@/utils/loginIndex";
import { alice, bob, startVault } from "./panelFixture";

const getEntries = vi.fn<() => Promise<Encrypted[]>>();
let count: number;
vi.mock("@/config", () => ({
  createChainClient: () => ({
    getChainId: async () => input.chain,
    getBlock: async () => ({ number: 123n, hash: "canonical" }),
    readContract: async ({ functionName }: { functionName: string }) => functionName === "numEntries"
      ? BigInt(count) : (await getEntries()).map(row => row.iv + row.ciphertext),
  }),
}));
const input = { wallet: "0xabc", chain: 8453, count: 1, automatic: false, cached: [] };
let key: CryptoKey;
beforeEach(async () => {
  await startVault([alice]);
  key = await generateKey();
  local[STEP] = JSON.stringify(DASHBOARD);
  local[PUBKEY] = JSON.stringify(input.wallet);
  count = 1;
  getEntries.mockReset();
});

it("keeps a concurrent edit and acknowledges only the revision read from the chain", async () => {
  const entry = await encryptEntries(key, [alice]);
  getEntries.mockImplementationOnce(async () => {
    await storage.local.set({ [PENDING_CREDS]: await protect(PENDING_CREDS, JSON.stringify([alice, bob])) });
    return [entry];
  });
  await loadHistory({ ...input, key }, () => true);
  expect(await readPending()).toEqual([bob]);
  expect(JSON.parse(String(local[ENCRYPTEDS]))).toEqual([entry]);
  expect(await reveal(CREDS_BY_URL, local[CREDS_BY_URL])).toContain(alice.username);
});

it("rebuilds the displayed logins from cached history without acknowledging pending changes", async () => {
  const cached = [await encryptEntries(key, [alice])];
  local[ENCRYPTEDS] = JSON.stringify(cached);
  getEntries.mockResolvedValueOnce(cached);
  await loadHistory({ ...input, key, cached }, () => true);
  expect(await readPending()).toEqual([alice]);
  expect(await reveal(CREDS_BY_URL, local[CREDS_BY_URL])).toContain(alice.username);
});

it.each(["wallet", "history", "unmount"])("ignores a late read after a change to %s", async change => {
  let active = true;
  const entry = await encryptEntries(key, [alice]);
  getEntries.mockImplementationOnce(async () => {
    if (change === "wallet") local[PUBKEY] = JSON.stringify("0xdef");
    if (change === "history") local[ENCRYPTEDS] = JSON.stringify([entry]);
    if (change === "unmount") active = false;
    return [entry];
  });
  const original = local[CREDS_BY_URL];
  await loadHistory({ ...input, key }, () => active);
  expect(local[CREDS_BY_URL]).toBe(original);
  expect(await readPending()).toEqual([alice]);
});

// Manual wallet history has no causal conflict resolution. Characterize the
// current projection separately from what counts as a confirmed local write.
it.each([
  { deletedAt: 2, editedAt: 3, deletionFirst: true, deleted: false },
  { deletedAt: 2, editedAt: 3, deletionFirst: false, deleted: false },
  { deletedAt: 3, editedAt: 2, deletionFirst: true, deleted: true },
  { deletedAt: 3, editedAt: 2, deletionFirst: false, deleted: true },
  { deletedAt: 2, editedAt: 2, deletionFirst: true, deleted: false },
  { deletedAt: 2, editedAt: 2, deletionFirst: false, deleted: true },
])("projects a delete at $deletedAt vs edit at $editedAt (deletion first = $deletionFirst)",
  async ({ deletedAt, editedAt, deletionFirst, deleted }) => {
    const removal = { ...deletePasswordCred(alice), timestamp: deletedAt };
    const edit = { ...alice, timestamp: editedAt, username: "edited" };
    const [first, second] = deletionFirst ? [removal, edit] : [edit, removal];
    const other = { ...bob, timestamp: 2, username: "unrelated" };
    local[PENDING_CREDS] = await protect(PENDING_CREDS, JSON.stringify([second, other]));
    const cached = [await encryptEntries(key, [alice, bob])];
    local[ENCRYPTEDS] = JSON.stringify(cached);
    const remote = await encryptEntries(key, [first]);
    count = 2;
    getEntries.mockResolvedValueOnce([...cached, remote]);
    await loadHistory({ ...input, key, count: 2, cached }, () => true);
    expect(await readPending()).toEqual([second, other]);
    count = 3;
    getEntries.mockResolvedValueOnce([...cached, remote, await encryptEntries(key, [second, other])]);
    await loadHistory({ ...input, key, count: 3, cached: [...cached, remote] }, () => true);
    expect(await readPending()).toEqual([]);
    expect(await readLatest()).toEqual(expect.arrayContaining([deleted ? removal : edit, other]));
  });

it("keeps edits pending when the matching batch cannot be opened and accepts a separate valid batch", async () => {
  local[PENDING_CREDS] = await protect(PENDING_CREDS, JSON.stringify([alice, bob]));
  const foreign = await encryptEntries(await generateKey(), [alice]);
  count = 2;
  getEntries.mockResolvedValueOnce([foreign, await encryptEntries(key, [bob])]);
  const errors = await loadHistory({ ...input, key, count: 2 }, () => true);
  expect(errors?.map(error => error.entryIndex)).toEqual([0]);
  expect(await readPending()).toEqual([alice]);
});

it("never acknowledges a matching edit from a partial read", async () => {
  count = 2;
  getEntries.mockResolvedValueOnce([await encryptEntries(key, [alice])]);
  await expect(loadHistory({ ...input, key, count: 2 }, () => true)).rejects.toThrow();
  expect(await readPending()).toEqual([alice]);
  expect(local[ENCRYPTEDS]).toBeUndefined();
});

it("keeps the queue and cache intact across a network switch to a different prefix", async () => {
  const cached = [await encryptEntries(key, [bob])];
  local[ENCRYPTEDS] = JSON.stringify(cached);
  count = 2;
  // Same login encrypted separately is still a different chain prefix.
  getEntries.mockResolvedValueOnce([await encryptEntries(key, [bob]), await encryptEntries(key, [alice])]);
  await expect(loadHistory({ ...input, key, cached, count }, () => true)).rejects.toThrow("Different chain history");
  expect(await readPending()).toEqual([alice]);
  expect(local[ENCRYPTEDS]).toBe(JSON.stringify(cached));
});

it("waits for finality before accepting new edits", async () => {
  await expect(loadHistory({ ...input, key, count: 2 }, () => true)).rejects.toThrow("not finalized");
  expect(getEntries).not.toHaveBeenCalled();
  expect(await readPending()).toEqual([alice]);
});
