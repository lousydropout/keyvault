import browser from "webextension-polyfill";
import { CREDS_BY_URL, ENCRYPTEDS, KEYPAIRS, PENDING_CREDS, SECRET_SHARES, STEP } from "../constants/hookVariables";
import { DASHBOARD, GITHUB_DASHBOARD, WELCOME } from "../constants/steps";
import { cacheField, type Keys } from "../sync/browserSync";
import { openVaultKeys, type VaultBackup } from "../sync/vaultKeys";
import { protect, reveal, saveVaultData, sessionId } from "../utils/localVault";
import { credentialRevisionKey, decryptEntry, isKeypairCred, isSecretShareCred, type Cred, type CredsByUrl } from "../utils/credentials";
import type { Encrypted } from "../utils/encryption";
import { GitHubError, github, type Repository } from "./api";
import { checkpoint, initialize, openHistory, readLegacy, synchronize, type Checkpoint, type Resolution } from "./history";

export const primaryField = "githubPrimaryV1";
export type Primary = {
  repo: Repository; vault: string; token: string | null; point: Checkpoint; checked: number;
};
export type SetupMode = "create" | "restore" | "legacy" | "move";
const lock = "keyvault:github-primary";
function guard(alive: () => boolean) {
  const started = sessionId();
  return () => started === sessionId() && alive();
}
async function decode<T>(data: Record<string, unknown>, field: string, fallback: T): Promise<T> {
  const raw = await reveal(field, data[field]);
  return raw === undefined ? fallback : typeof raw === "string" ? JSON.parse(raw) : raw as T;
}
async function box(field: string, data: unknown) {
  return protect(field, JSON.stringify(data));
}
function stepOf(data: Record<string, unknown>) {
  return Number(data[STEP] ?? WELCOME);
}
const changed = () => new GitHubError("The local vault changed during sync. Retry to include the latest edits.");

async function source(moving: boolean, keys: Keys) {
  const data = await browser.storage.local.get([STEP, primaryField, "jwk", ENCRYPTEDS, CREDS_BY_URL,
    PENDING_CREDS, KEYPAIRS, SECRET_SHARES, cacheField]);
  if (data[primaryField] || stepOf(data) !== (moving ? DASHBOARD : WELCOME)) throw changed();
  if (await decode(data, cacheField, null))
    throw new GitHubError("Turn off automatic server sync before switching to GitHub.");
  const backup = await decode<VaultBackup | null>(data, "jwk", null);
  const pending = await decode<Cred[]>(data, PENDING_CREDS, []);
  const byUrl = await decode<CredsByUrl>(data, CREDS_BY_URL, {});
  const pairs = await decode<Cred[]>(data, KEYPAIRS, []);
  const shares = await decode<Cred[]>(data, SECRET_SHARES, []);
  const encrypted: Encrypted[] = typeof data[ENCRYPTEDS] === "string"
    ? JSON.parse(data[ENCRYPTEDS] as string) : data[ENCRYPTEDS] ?? [];
  if (!moving && (backup || pending.length || encrypted.length || Object.keys(byUrl).length || pairs.length || shares.length))
    throw new GitHubError("This profile already has local vault data. Restore in a new browser profile.");
  if (moving && (!backup || (await openVaultKeys(backup)).scope.vault !== keys.scope.vault)) throw changed();
  const history = new Map<string, Cred>();
  for (const [i, entry] of encrypted.entries()) {
    const result = await decryptEntry(keys.key, entry, i, keys.scope, true);
    if (!result.success) throw new GitHubError("Cannot read all local records. Resolve decryption errors before switching.");
    for (const row of result.creds) history.set(credentialRevisionKey(row), row);
  }
  for (const row of [...Object.values(byUrl).flat(2), ...pairs, ...shares, ...pending])
    history.set(credentialRevisionKey(row), row);
  return { history: [...history.values()], fingerprint: JSON.stringify(Object.entries(data).sort(([a], [b]) => a.localeCompare(b))) };
}

// In GitHub mode the append-only local log includes the verified prefix as well
// as unsent edits. Existing login/OTP/passkey writers append with the same lock.
// Install the checkpoint, log and provider together, never across separate writes.
async function commit(config: Primary, rows: Cred[], active: () => boolean, backup?: VaultBackup) {
  const updates: Record<string, unknown> = {
    [primaryField]: await box(primaryField, config),
    [PENDING_CREDS]: await box(PENDING_CREDS, rows),
    [KEYPAIRS]: await box(KEYPAIRS, rows.filter(isKeypairCred)),
    [SECRET_SHARES]: await box(SECRET_SHARES, rows.filter(isSecretShareCred)),
  };
  if (backup) {
    updates.jwk = await box("jwk", backup);
    updates[STEP] = JSON.stringify(GITHUB_DASHBOARD);
  }
  if (!active()) throw changed();
  await saveVaultData("local", updates);
}

const queueLock = "keyvault:storage:local:" + PENDING_CREDS;
export async function install(mode: SetupMode, repo: Repository, token: string, backup: VaultBackup,
  alive: () => boolean) {
  const active = guard(alive);
  return navigator.locks.request(lock, async () => {
    const keys = await openVaultKeys(backup, active);
    const api = github(token, active);
    const before = await source(mode === "move", keys);
    await api.verify(repo);
    let rows: Cred[];
    if (mode === "restore") {
      rows = await openHistory(repo, keys, (await api.read(repo)).text);
    } else {
      rows = mode === "legacy" ? await readLegacy(api, repo, keys) : before.history;
      try { await initialize(api, repo, keys, rows); }
      catch (error) {
        if (error instanceof GitHubError && [409, 422].includes(error.status ?? 0))
          throw new GitHubError("A vault file may already exist. Use Restore with the original vault backup or select another private repository.");
        throw error;
      }
    }
    const config = { repo, token, vault: keys.scope.vault, point: await checkpoint(rows), checked: Date.now() };
    await navigator.locks.request(queueLock, async () => {
      if ((await source(mode === "move", keys)).fingerprint !== before.fingerprint) throw changed();
      await commit(config, rows, active, backup);
    });
  });
}

async function current() {
  const data = await browser.storage.local.get([STEP, primaryField, PENDING_CREDS]);
  const config = await decode<Primary | null>(data, primaryField, null);
  if (stepOf(data) !== GITHUB_DASHBOARD || !config) throw changed();
  const rows = await decode<Cred[]>(data, PENDING_CREDS, []);
  return { config, rows };
}

export async function syncPrimary(keys: Keys, alive: () => boolean, choice?: Resolution) {
  const active = guard(alive);
  return navigator.locks.request(lock, async () => {
    const { config, rows } = await current();
    if (!config.token || config.vault !== keys.scope.vault || !active()) throw changed();
    const result = await synchronize(github(config.token, active), config.repo, keys, rows, config.point, choice);
    if ("conflicts" in result) return result;
    await navigator.locks.request(queueLock, async () => {
      const latest = await current();
      if (JSON.stringify(latest.rows) !== JSON.stringify(rows)) throw changed();
      if (config.point.digest !== result.point.digest)
        await commit({ ...config, point: result.point, checked: Date.now() }, result.rows, active);
    });
    return null;
  });
}

export async function changeAccess(token: string | null, alive: () => boolean) {
  const active = guard(alive);
  await navigator.locks.request(lock, async () => {
    const { config } = await current();
    if (token) {
      const api = github(token, active);
      if ((await api.account()).toLowerCase() !== config.repo.owner.toLowerCase())
        throw new GitHubError("Reconnect the original GitHub account.");
      await api.verify(config.repo);
    }
    const payload = await box(primaryField, { ...config, token });
    if (!active()) throw changed();
    await saveVaultData("local", { [primaryField]: payload });
  });
}
