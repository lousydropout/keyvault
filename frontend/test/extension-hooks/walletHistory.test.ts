import { local, storage } from "./vaultFixture";
import { beforeEach, expect, it, vi } from "vitest";
import { CREDS_BY_URL, ENCRYPTEDS, PENDING_CREDS, PUBKEY, STEP } from "@/constants/hookVariables";
import { DASHBOARD } from "@/constants/steps";
import { loadHistory } from "@/side_panel/walletHistory";
import { deletePasswordCred, encryptEntries } from "@/utils/credentials";
import { generateKey } from "@/utils/encryption";
import { getEntries } from "@/utils/getEntries";
import { protect, reveal } from "@/utils/localVault";
import { readLatest, readPending } from "@/utils/loginIndex";
import { alice, bob, startVault } from "./panelFixture";

vi.mock("@/utils/getEntries", () => ({ getEntries: vi.fn() }));
const input = { wallet: "0xabc", chain: 8453, count: 1, automatic: false, cached: [] };
let key: CryptoKey;
beforeEach(async () => {
  await startVault([alice]);
  key = await generateKey();
  local[STEP] = JSON.stringify(DASHBOARD);
  local[PUBKEY] = JSON.stringify(input.wallet);
  vi.mocked(getEntries).mockReset();
});

it("keeps a concurrent edit and acknowledges only the revision read from the chain", async () => {
  const entry = await encryptEntries(key, [alice]);
  vi.mocked(getEntries).mockImplementationOnce(async () => {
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
  await loadHistory({ ...input, key, cached }, () => true);
  expect(getEntries).not.toHaveBeenCalled();
  expect(await readPending()).toEqual([alice]);
  expect(await reveal(CREDS_BY_URL, local[CREDS_BY_URL])).toContain(alice.username);
});

it.each(["wallet", "history", "unmount"])("ignores a late read after a change to %s", async change => {
  let active = true;
  const entry = await encryptEntries(key, [alice]);
  vi.mocked(getEntries).mockImplementationOnce(async () => {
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
    vi.mocked(getEntries).mockResolvedValueOnce([remote]);
    await loadHistory({ ...input, key, count: 2, cached }, () => true);
    expect(await readPending()).toEqual([second, other]);
    vi.mocked(getEntries).mockResolvedValueOnce([await encryptEntries(key, [second, other])]);
    await loadHistory({ ...input, key, count: 3, cached: [...cached, remote] }, () => true);
    expect(await readPending()).toEqual([]);
    expect(await readLatest()).toEqual(expect.arrayContaining([deleted ? removal : edit, other]));
  });

it("keeps edits pending when the matching batch cannot be opened and accepts a separate valid batch", async () => {
  local[PENDING_CREDS] = await protect(PENDING_CREDS, JSON.stringify([alice, bob]));
  const foreign = await encryptEntries(await generateKey(), [alice]);
  vi.mocked(getEntries).mockResolvedValueOnce([foreign, await encryptEntries(key, [bob])]);
  const errors = await loadHistory({ ...input, key, count: 2 }, () => true);
  expect(errors?.map(error => error.entryIndex)).toEqual([0]);
  expect(await readPending()).toEqual([alice]);
});
