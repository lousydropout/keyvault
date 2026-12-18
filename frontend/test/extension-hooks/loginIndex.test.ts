import { expect, it, vi } from "vitest";
import { local } from "./vaultFixture";
import { basePasswordCred, deletePasswordCred, getCredsByUrl } from "@/utils/credentials";
import { buildIndex, indexLogin, matchingNotes, openLogin, openOtp, preparePending } from "@/utils/loginIndex";
import { closeVault, exportSensitive, resumeVault, sessionId, unlockVault } from "@/utils/localVault";
import { parseOtp } from "@/utils/otp";

const login = { ...basePasswordCred, id: 1, timestamp: 1, url: "https://example.com",
  username: "alice", password: "test-password", description: "Private Memo" };
const create = () => unlockVault("create", "", "", "device");

it("keeps only display metadata and authenticated ciphertext in login summaries", async () => {
  await create();
  const seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const full = { ...login, otp: parseOtp(seed, "totp"), extra: "future-secret",
    passkeys: [{ id: "public", rpId: "example.com", createdAt: 1, username: "alice",
      privateKey: "private-material", userHandle: "hidden-handle" }] };
  const disk = structuredClone(local);
  const entry = await indexLogin(full);
  for (const value of [seed, login.password, login.description, "future-secret", "private-material", "hidden-handle"])
    expect(JSON.stringify(entry)).not.toContain(value);
  expect(entry.passkeys).toEqual([{ id: "public", rpId: "example.com", createdAt: 1, username: "alice" }]);
  expect(await openLogin(entry)).toEqual(full);
  expect(await openOtp(entry)).toEqual(full.otp);
  expect(local).toEqual(disk);
});

it("rejects swapped records, fields and stale panel sessions", async () => {
  await create();
  const entry = await indexLogin(login);
  await expect(openLogin({ ...entry, id: 2 })).rejects.toThrow();
  await expect(openLogin({ ...entry, timestamp: 2 })).rejects.toThrow();
  await expect(openLogin({ ...entry, sealed: entry.note! })).rejects.toThrow();
  closeVault();
  expect(await resumeVault()).toBe("open");
  await expect(openLogin(entry)).rejects.toThrow("session ended");
});

it("drops prior versions and deletions and searches notes without indexing their text", async () => {
  const deleted = { ...login, id: 2 };
  local.credsByUrl = JSON.stringify(getCredsByUrl([login, deleted]));
  local.pendingCreds = JSON.stringify([{ ...login, timestamp: 2, description: "Updated Note" }, deletePasswordCred(deleted)]);
  await create();
  const entries = await buildIndex(() => true);
  expect(entries.map(row => row.id)).toEqual([1]);
  expect(await matchingNotes(entries, "updated", () => true)).toEqual(new Set([1]));
  expect(await matchingNotes(entries, "private", () => true)).toEqual(new Set());
  expect(await matchingNotes(entries, "updated", () => false)).toEqual(new Set());
  await expect(buildIndex(() => false)).rejects.toThrow("cancelled");
  await expect(preparePending(null, 1)).rejects.toThrow("updated");
});

it("requires authorization before preparing plaintext and cancels release on lock", async () => {
  await create();
  const download = vi.fn();
  const prepare = vi.fn(async () => { closeVault(); return download; });
  await expect(exportSensitive(sessionId(), { password: "invalid" }, download, prepare)).rejects.toThrow();
  expect(prepare).not.toHaveBeenCalled();
  await expect(exportSensitive(sessionId(), { deviceConfirmed: true }, download, prepare)).rejects.toThrow();
  expect(prepare).toHaveBeenCalledOnce();
  expect(download).not.toHaveBeenCalled();
});
