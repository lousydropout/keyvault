import { expect, it, vi } from "vitest";
import { local, session, storage, permission } from "./vaultFixture";
import {
  HEADER, TIMED_ACCESS, changeProtection, closeVault, hasVault, lockVault, logoutVault, newRecoveryCode,
  protect, remainingTime, resumeVault, reveal, sameVault, saveVaultData, sessionExpired, unlockVault,
  exportSensitive, sessionId, vaultFrequency, verifyPassphrase,
} from "@/utils/localVault";
import { clearRememberedKeys, recall } from "@/utils/rememberedKey";
import { generateKey, parseEncryptedText } from "@/utils/encryption";
import { basePasswordCred, decryptEntry } from "@/utils/credentials";
import { browserJournal, journalField } from "@/sync/browserJournal";
import { SyncProtocol, serialize } from "@/sync/protocol";
import { browserGrant, screenGrant, duration, idleTimeout, type Frequency } from "@/utils/unlockPolicy";

const password = "example local passphrase";
const header = () => local[HEADER] as { id: string; password: string; recovery: string; frequency: Frequency };
const create = (choice: Frequency, code = newRecoveryCode()) => unlockVault("create", password, code, choice);

it("rejects accidental plaintext, forged boxes and unclassified writes before persisting any field", async () => {
  await create("device");
  for (const field of ["credentials", "pendingCreds", "localContactsV1", "githubPrimaryV1", "keypairs", "jwk"]) {
    await expect(saveVaultData("local", { step: "3", [field]: "secret" })).rejects.toThrow("protected");
    expect(local[field]).toBeUndefined();
  }
  expect(local.step).toBeUndefined();
  await expect(saveVaultData("local", { futureLogins: "secret" })).rejects.toThrow("Unclassified");
  await expect(saveVaultData("session", { credToBeEdited: "secret" })).rejects.toThrow("protected");
  await expect(saveVaultData("local", { jwk: { sealed: 1, data: "secret" } })).rejects.toThrow("protected");
});

it("accepts only boxes for the same field and unlock, even when the vault key has not changed", async () => {
  await create("device");
  const box = await protect("localContactsV1", "private phonebook");
  await expect(saveVaultData("local", { pendingCreds: box })).rejects.toThrow("protected");
  await saveVaultData("local", { localContactsV1: box });
  expect(JSON.stringify(local)).not.toContain("private phonebook");
  closeVault();
  expect(await resumeVault()).toBe("open");
  expect(await reveal("localContactsV1", local.localContactsV1)).toBe("private phonebook");
  await expect(saveVaultData("local", { localContactsV1: box })).rejects.toThrow("protected");
});

it("offers setup only for an empty profile and refuses to replace an existing vault", async () => {
  expect(await hasVault()).toBe(false);
  expect(await resumeVault()).toBe("create");
  await create("device");
  const saved = header();
  expect(await hasVault()).toBe(true);
  await expect(create("idle")).rejects.toThrow("already exists");
  expect(header()).toEqual(saved);
  await expect(unlockVault("recover", password, newRecoveryCode(), "idle", newRecoveryCode())).rejects.toThrow();
});

it("rejects invalid setup before writing headers or changing legacy data", async () => {
  local.pendingCreds = "legacy";
  await expect(unlockVault("create", "short", newRecoveryCode())).rejects.toThrow("longer");
  await expect(create("idle", "bad code")).rejects.toThrow("recovery code");
  await expect(create("constructor" as Frequency)).rejects.toThrow("frequency");
  expect(local).toEqual({ pendingCreds: "legacy" });
});

it("does not treat ciphertext without its header as unprotected legacy data", async () => {
  local.jwk = { sealed: 1, iv: "", data: "" };
  await expect(create("device")).rejects.toThrow("Missing vault header");
  expect(await hasVault()).toBe(false);
});

it("preserves a pre-0.5 password header until the user changes the schedule", async () => {
  local.pendingCreds = "synthetic login";
  await create("idle");
  const { password: wrapped, recovery } = header();
  local[HEADER] = { version: 1, password: wrapped, recovery };
  closeVault();
  expect(await resumeVault()).toBe("unlock");
  await unlockVault("unlock", password);
  expect(vaultFrequency()).toBe("idle");
  await changeProtection("browser", password);
  expect(header().recovery).toBe(recovery);
  expect(await reveal("pendingCreds", local.pendingCreds)).toBe("synthetic login");
});

it("keeps a no-passphrase vault encrypted and refuses to open it without its profile key", async () => {
  local.githubPrimaryV1 = "test token";
  await create("device");
  expect(header()).toMatchObject({ version: 2, frequency: "device" });
  expect(header()).not.toHaveProperty("password");
  expect(header()).not.toHaveProperty("recovery");
  expect(JSON.stringify(local)).not.toContain("test token");
  closeVault();
  expect(await resumeVault()).toBe("open");
  expect(await reveal("githubPrimaryV1", local.githubPrimaryV1)).toBe("test token");
  closeVault();
  await clearRememberedKeys();
  await expect(resumeVault()).rejects.toThrow("No remembered key");
  expect(await hasVault()).toBe(true);
  await expect(protect("jwk", "value")).rejects.toThrow("locked");
});

it("rotates local data keys in both directions without changing saved contents", async () => {
  const original = { pendingCreds: "login", githubPrimaryV1: "token", jwk: "backup", syncJournalV1: "history" };
  Object.assign(local, original);
  await create("device");
  const old = header().id;
  const first = local.jwk;
  session.credToBeEdited = await protect("credToBeEdited", "selection");
  await changeProtection("idle", password, newRecoveryCode());
  expect(session.credToBeEdited).toBeUndefined();
  expect(await recall(old, "device")).toBeUndefined();
  await expect(reveal("jwk", first)).rejects.toThrow();
  const second = local.jwk;
  const recovery = header().recovery;
  await expect(changeProtection("device", "wrong")).rejects.toThrow();
  expect(header().recovery).toBe(recovery);
  expect(local.jwk).toEqual(second);
  await changeProtection("device", password);
  expect(header()).not.toHaveProperty("recovery");
  await expect(reveal("jwk", second)).rejects.toThrow();
  for (const [field, value] of Object.entries(original)) {
    expect(await reveal(field, local[field])).toBe(value);
  }
}, 10000);

it("reopens until the exact deadline and prevents reads, writes and verification once expired", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  local.jwk = "test key";
  await create("hour");
  closeVault();
  now.mockReturnValue(1000 + duration("hour") - 1);
  expect(await resumeVault()).toBe("open");
  expect(remainingTime()).toBe(1);
  await verifyPassphrase(password);
  expect(remainingTime()).toBe(1);
  now.mockReturnValue(1000 + duration("hour"));
  expect(sessionExpired()).toBe(true);
  await expect(reveal("jwk", local.jwk)).rejects.toThrow("locked");
  await expect(protect("jwk", "new")).rejects.toThrow("locked");
  await expect(saveVaultData("local", { step: "3" })).rejects.toThrow("ended");
  await expect(verifyPassphrase(password)).rejects.toThrow("locked");
  await lockVault(true);
  expect(await resumeVault()).toBe("unlock");
});

it("enforces the idle deadline during delayed timer delivery, including prepared downloads", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  local.pendingCreds = "synthetic login";
  await create("idle");
  now.mockReturnValue(1000 + idleTimeout - 1);
  expect(await reveal("pendingCreds", local.pendingCreds)).toBe("synthetic login");
  const release = vi.fn();
  const prepare = vi.fn(async () => {
    now.mockReturnValue(1000 + idleTimeout);
    return release;
  });
  await expect(exportSensitive(sessionId(), { password }, vi.fn(), prepare)).rejects.toThrow("session ended");
  expect(prepare).toHaveBeenCalledOnce();
  expect(release).not.toHaveBeenCalled();
  expect(sessionExpired()).toBe(true);
  await expect(reveal("pendingCreds", local.pendingCreds)).rejects.toThrow("locked");
  await expect(saveVaultData("local", { step: "3" })).rejects.toThrow("ended");
  await expect(verifyPassphrase(password)).rejects.toThrow("locked");
});

it("discards an in-flight protected read when the same profile reopens", async () => {
  local.pendingCreds = "synthetic login";
  await create("device");
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  let resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  vi.spyOn(crypto.subtle, "decrypt").mockImplementationOnce(async (...args) => {
    const result = await decrypt(...args);
    await held;
    return result;
  });
  const pending = reveal("pendingCreds", local.pendingCreds);
  closeVault();
  expect(await resumeVault()).toBe("open");
  resume();
  await expect(pending).rejects.toThrow("session ended");
  expect(await reveal("pendingCreds", local.pendingCreds)).toBe("synthetic login");
});

it("honors a manual lock even if key cleanup was interrupted by panel closure", async () => {
  await create("month");
  const id = header().id;
  closeVault();
  delete local[TIMED_ACCESS];
  expect(await resumeVault()).toBe("unlock");
  expect(await recall(id, "month")).toBeUndefined();
});

it("invalidates remembered access on manual lock and requires a fresh passphrase", async () => {
  await create("day");
  const id = header().id;
  await lockVault();
  expect(local[TIMED_ACCESS]).toBeUndefined();
  expect(await recall(id, "day")).toBeUndefined();
  expect(await resumeVault()).toBe("unlock");
  await unlockVault("unlock", password);
  closeVault();
  expect(await resumeVault()).toBe("open");
});

it("drops a newly cached key when renewing timed access fails", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  await create("hour");
  const id = header().id;
  clock.mockReturnValue(1000 + duration("hour"));
  await lockVault(true);
  expect(await resumeVault()).toBe("unlock");
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  await expect(unlockVault("unlock", password)).rejects.toThrow("quota");
  expect(await recall(id, "hour")).toBeUndefined();
  expect(await resumeVault()).toBe("unlock");
});

it("cannot use an old access marker for a renewed key after an interrupted write", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  await create("day");
  const previous = local[TIMED_ACCESS];
  clock.mockReturnValue(1000 + duration("day"));
  await lockVault(true);
  await unlockVault("unlock", password);
  closeVault();
  local[TIMED_ACCESS] = previous;
  expect(await resumeVault()).toBe("unlock");
  expect(await recall(header().id, "day")).toBeUndefined();
});

it("does not leave an automatic key behind if the header write fails", async () => {
  const write = vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  await expect(create("device")).rejects.toThrow("quota");
  const attempted = write.mock.calls[0][0][HEADER] as { id: string };
  expect(await recall(attempted.id, "device")).toBeUndefined();
  expect(await resumeVault()).toBe("create");
});

it("rotates the recovery code, revokes earlier remembered access and returns to the default", async () => {
  const code = newRecoveryCode();
  await create("week", code);
  const previous = header();
  closeVault();
  await unlockVault("recover", "replacement passphrase", code, "idle", newRecoveryCode());
  expect(vaultFrequency()).toBe("idle");
  expect(header().recovery).not.toBe(previous.recovery);
  expect(sameVault(previous)).toBe(false);
  expect(await recall(previous.id, "week")).toBeUndefined();
  closeVault();
  expect(await resumeVault()).toBe("unlock");
  await expect(unlockVault("unlock", password)).rejects.toThrow();
  await unlockVault("unlock", "replacement passphrase");
}, 15000);

it("discards restart-only access after session storage clears", async () => {
  await create("browser");
  closeVault();
  expect(await resumeVault()).toBe("open");
  await lockVault();
  expect(session[browserGrant]).toBeUndefined();
  await unlockVault("unlock", password);
  await storage.session.clear();
  closeVault();
  expect(await resumeVault()).toBe("unlock");
});

it("falls back to the short timeout if screen permission is revoked", async () => {
  await create("screen");
  closeVault();
  permission.mockResolvedValueOnce(false);
  expect(await resumeVault()).toBe("unlock");
  expect(session[screenGrant]).toBeUndefined();
  permission.mockResolvedValueOnce(false);
  await unlockVault("unlock", password);
  expect(vaultFrequency()).toBe("idle");
  closeVault();
  expect(await resumeVault()).toBe("unlock");
});

it("does not auto-open a damaged protected vault or silently replace it", async () => {
  await create("browser");
  closeVault();
  local.pendingCreds = "unsealed";
  expect(await resumeVault()).toBe("unlock");
  await expect(unlockVault("unlock", password)).rejects.toThrow("protected record");
  expect(local.pendingCreds).toBe("unsealed");
});

it("clears browser data and the persistent key on explicit logout", async () => {
  await create("device");
  session.view = "Settings";
  const id = header().id;
  await logoutVault();
  expect(local).toEqual({});
  expect(session).toEqual({});
  expect(await recall(id, "device")).toBeUndefined();
  expect(await resumeVault()).toBe("create");
});

it("keeps a new protected vault locked when the panel closes during the header write", async () => {
  vi.spyOn(storage.local, "set").mockImplementationOnce(async changes => {
    Object.assign(local, changes);
    closeVault();
  });
  await expect(create("hour")).rejects.toThrow("cancelled");
  expect(await recall(header().id, "hour")).toBeUndefined();
  expect(await resumeVault()).toBe("unlock");
  await unlockVault("unlock", password);
  expect(vaultFrequency()).toBe("hour");
});

it("retains the only copy of the key when an automatic vault finishes setup as the panel closes", async () => {
  local.pendingCreds = "saved login";
  vi.spyOn(storage.local, "set").mockImplementationOnce(async changes => {
    Object.assign(local, changes);
    closeVault();
  });
  await expect(create("device")).rejects.toThrow("cancelled");
  expect(await resumeVault()).toBe("open");
  expect(await reveal("pendingCreds", local.pendingCreds)).toBe("saved login");
});

it("restores versioned credentials only with the matching trusted vault and epoch", async () => {
  await create("device");
  const scope = { vault: crypto.randomUUID(), epoch: 1 };
  const key = await generateKey();
  const sync = new SyncProtocol(scope, key, browserJournal(scope));
  const login = { ...basePasswordCred, id: 1, url: "example.org", password: "example password" };
  const wire = parseEncryptedText(serialize(await sync.save(login)));
  expect(JSON.stringify(local[journalField])).not.toContain(login.password);
  expect(await decryptEntry(key, wire)).toEqual({ success: true, creds: [login] });

  for (const mismatched of [{ ...scope, epoch: 2 }, { ...scope, vault: crypto.randomUUID() }]) {
    local[journalField] = await protect(journalField, JSON.stringify({ scope: mismatched }));
    expect((await decryptEntry(key, wire)).success).toBe(false);
  }
  delete local[journalField];
  expect((await decryptEntry(key, wire)).success).toBe(false);
  expect(await decryptEntry(key, wire, 0, scope)).toEqual({ success: true, creds: [login] });
});

it("requires fresh proof on every sensitive download even during a month-long unlock", async () => {
  await create("month");
  const download = vi.fn();
  const opened = sessionId();
  const grant = local[TIMED_ACCESS];
  await expect(exportSensitive(opened, { deviceConfirmed: true }, download)).rejects.toThrow();
  await expect(exportSensitive(opened, { password: "incorrect password" }, download)).rejects.toThrow();
  expect(download).not.toHaveBeenCalled();
  await exportSensitive(opened, { password }, download);
  await expect(exportSensitive(opened, { password: "" }, download)).rejects.toThrow();
  expect(download).toHaveBeenCalledTimes(1);
  expect(local[TIMED_ACCESS]).toBe(grant);
});

it("rejects downloads after locking during verification or reopening the same vault", async () => {
  await create("idle");
  const opened = sessionId();
  const download = vi.fn();
  const pending = exportSensitive(opened, { password }, download);
  await lockVault();
  await expect(pending).rejects.toThrow();
  await unlockVault("unlock", password);
  await expect(exportSensitive(opened, { password }, download)).rejects.toThrow();
  expect(download).not.toHaveBeenCalled();
});

it("checks the persisted header again after proof and before starting a download", async () => {
  await create("browser");
  const download = vi.fn();
  const read = storage.local.get;
  vi.spyOn(storage.local, "get").mockImplementationOnce(async keys => {
    const snapshot = await read(keys);
    header().id = crypto.randomUUID();
    return snapshot;
  });
  await expect(exportSensitive(sessionId(), { password }, download)).rejects.toThrow("session ended");
  expect(download).not.toHaveBeenCalled();
});

it("requires an explicit confirmation for a device vault and rejects a deleted header", async () => {
  await create("device");
  const download = vi.fn();
  await expect(exportSensitive(sessionId(), { password: "" }, download)).rejects.toThrow();
  await exportSensitive(sessionId(), { deviceConfirmed: true }, download);
  delete local[HEADER];
  await expect(exportSensitive(sessionId(), { deviceConfirmed: true }, download)).rejects.toThrow();
  expect(download).toHaveBeenCalledTimes(1);
});

it("rejects an export when timed access expires during proof", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  await create("hour");
  const download = vi.fn();
  const pending = exportSensitive(sessionId(), { password }, download);
  now.mockReturnValue(1000 + duration("hour"));
  await expect(pending).rejects.toThrow();
  expect(download).not.toHaveBeenCalled();
});

it("rotates the local key, revokes the old code and allows recovery with its replacement", async () => {
  const old = newRecoveryCode(), next = newRecoveryCode(), last = newRecoveryCode();
  local.jwk = "synthetic backup";
  await create("browser", old);
  const original = local.jwk;
  await changeProtection("browser", password, next);
  expect(local.jwk).not.toEqual(original);
  expect(await reveal("jwk", local.jwk)).toBe("synthetic backup");
  await expect(reveal("jwk", original)).rejects.toThrow();
  closeVault();
  await expect(unlockVault("recover", password, old, "idle", last)).rejects.toThrow();
  await expect(unlockVault("recover", password, next, "idle", next)).rejects.toThrow();
  await unlockVault("recover", password, next, "idle", last);
  expect(session[browserGrant]).toBeUndefined();
  expect(await reveal("jwk", local.jwk)).toBe("synthetic backup");
  closeVault();
  await expect(unlockVault("recover", password, next, "idle", newRecoveryCode())).rejects.toThrow();
  await unlockVault("recover", password, last, "idle", newRecoveryCode());
}, 20000);

it("keeps the old header and protected data on a failed rotation or reset", async () => {
  const code = newRecoveryCode();
  local.pendingCreds = "original";
  await create("idle", code);
  const before = structuredClone(local);
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  await expect(changeProtection("idle", password, newRecoveryCode())).rejects.toThrow("quota");
  expect(local).toEqual(before);
  closeVault();
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  await expect(unlockVault("recover", password, code, "idle", newRecoveryCode())).rejects.toThrow("quota");
  expect(local).toEqual(before);
  await unlockVault("unlock", password);
  expect(await reveal("pendingCreds", local.pendingCreds)).toBe("original");
}, 15000);

it.each(["lock", "reopen"])("withholds a prepared download after %s during export", async action => {
  await create("device");
  const download = vi.fn();
  const release = vi.fn();
  const prepare = vi.fn(async () => {
    closeVault();
    if (action === "reopen") expect(await resumeVault()).toBe("open");
    return release;
  });
  await expect(exportSensitive(sessionId(), { deviceConfirmed: true }, download, prepare)).rejects.toThrow("Vault session ended");
  expect(prepare).toHaveBeenCalledOnce();
  expect(download).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
});
