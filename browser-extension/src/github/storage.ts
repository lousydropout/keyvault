import { location } from "../storage/objects";
import { StorageError, type Destination, type CloudAccess } from "../storage/types";
import { provider, type Access } from "../storage/provider";
import browser from "webextension-polyfill";
import { CREDS_BY_URL, ENCRYPTEDS, KEYPAIRS, PENDING_CREDS, SECRET_SHARES, STEP } from "../constants/hookVariables";
import { DASHBOARD, GITHUB_DASHBOARD, WELCOME } from "../constants/steps";
import { cacheField, type Keys } from "../sync/browserSync";
import { openVaultKeys, type VaultBackup } from "../sync/vaultKeys";
import { protect, reveal, saveVaultData, sessionId } from "../utils/localVault";
import { credentialRevisionKey, decryptEntry, isKeypairCred, isSecretShareCred, type Cred, type CredsByUrl } from "../utils/credentials";
import type { Encrypted } from "../utils/encryption";
import { failure, GitHubError, github, type Repository } from "./api";
import { appendBackup, verifyPrefix, initialize, restore, readLegacy, synchronize, type Checkpoint, type Resolution } from "./history";

// Preserve the protected field, dashboard step and lock used by existing profiles.
export const primaryField = "githubPrimaryV1";
export type BackupCopy = {
  repo: Repository; access: CloudAccess; point: Checkpoint; checked: number; error?: string;
};
export type Primary = {
  backups?: BackupCopy[];
  repo: Repository; vault: string; token: Access | null; point: Checkpoint; checked: number;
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
  const switching = moving && stepOf(data) === GITHUB_DASHBOARD && !!data[primaryField];
  if (!switching && (data[primaryField] || stepOf(data) !== (moving ? DASHBOARD : WELCOME))) throw changed();
  if (await decode(data, cacheField, null))
    throw new GitHubError("Turn off automatic server sync before switching storage.");
  const backup = await decode<VaultBackup | null>(data, "jwk", null);
  const pending = await decode<Cred[]>(data, PENDING_CREDS, []);
  if (moving && (!backup || (await openVaultKeys(backup)).scope.vault !== keys.scope.vault)) throw changed();
  const fingerprint = JSON.stringify(Object.entries(data).sort(([a], [b]) => a.localeCompare(b)));
  if (switching) {
    const config = await decode<Primary | null>(data, primaryField, null);
    if (!config || config.vault !== keys.scope.vault || config.point.count !== pending.length) throw changed();
    await verifyPrefix(config.point, pending);
    return { history: pending, fingerprint, backups: config.backups };
  }
  const byUrl = await decode<CredsByUrl>(data, CREDS_BY_URL, {});
  const pairs = await decode<Cred[]>(data, KEYPAIRS, []);
  const shares = await decode<Cred[]>(data, SECRET_SHARES, []);
  const encrypted: Encrypted[] = typeof data[ENCRYPTEDS] === "string"
    ? JSON.parse(data[ENCRYPTEDS] as string) : data[ENCRYPTEDS] ?? [];
  if (!moving && (backup || pending.length || encrypted.length || Object.keys(byUrl).length || pairs.length || shares.length))
    throw new GitHubError("This profile already has local vault data. Restore in a new browser profile.");
  const history = new Map<string, Cred>();
  for (const [i, entry] of encrypted.entries()) {
    const result = await decryptEntry(keys.key, entry, i, keys.scope, true);
    if (!result.success) throw new GitHubError("Cannot read all local records. Resolve decryption errors before switching.");
    for (const row of result.creds) history.set(credentialRevisionKey(row), row);
  }
  for (const row of [...Object.values(byUrl).flat(2), ...pairs, ...shares, ...pending])
    history.set(credentialRevisionKey(row), row);
  return { history: [...history.values()], fingerprint };
}

// In cloud mode the append-only local log includes the verified prefix as well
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
export async function install(mode: SetupMode, repo: Repository, token: Access, backup: VaultBackup,
  alive: () => boolean, receipt?: string) {
  const active = guard(alive);
  return navigator.locks.request(lock, async () => {
    const keys = await openVaultKeys(backup, active);
    const api = await provider(repo, token, keys, active);
    if (mode === "legacy" && typeof token !== "string") throw changed();
    const before = await source(mode === "move", keys);
    await api.verify(repo);
    const { rows, point } = mode === "restore" ? await restore(api, repo, keys, receipt)
      : await initialize(api, repo, keys, mode === "legacy" && typeof token === "string" ? await readLegacy(github(token, active), repo, keys) : before.history);
    const config: Primary = { repo, token, vault: keys.scope.vault, point, checked: Date.now() };
    if (before.backups) config.backups = before.backups.filter(copy => copy.repo.branch !== repo.branch);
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

export async function syncPrimary(keys: Keys, alive: () => boolean, choice?: Resolution,
  onVerified?: (pendingBackups: string[]) => void) {
  const active = guard(alive);
  return navigator.locks.request(lock, async () => {
    const { config, rows } = await current();
    if (!config.token || config.vault !== keys.scope.vault || !active()) throw changed();
    const result = await synchronize(await provider(config.repo, config.token, keys, active), config.repo, keys, rows, config.point, choice);
    if ("conflicts" in result) return result;
    await navigator.locks.request(queueLock, async () => {
      const latest = await current();
      if (JSON.stringify(latest.rows) !== JSON.stringify(rows)) throw changed();
      if (JSON.stringify(config.point) !== JSON.stringify(result.point))
        await commit({ ...config, point: result.point, checked: Date.now() }, result.rows, active);
    });
    if (active()) onVerified?.((config.backups ?? [])
      .filter(copy => copy.error || copy.point.digest !== result.point.digest)
      .map(copy => copy.repo.branch));
    return null;
  });
}

export async function changeAccess(token: Access | null, alive: () => boolean, keys?: Keys) {
  const active = guard(alive);
  await navigator.locks.request(lock, async () => {
    const { config } = await current();
    if (token && typeof token !== "string") {
      if (!keys || config.vault !== keys.scope.vault) throw changed();
      const api = await provider(config.repo, token, keys, active);
      const { rows } = await restore(api, config.repo, keys);
      await verifyPrefix(config.point, rows);
    } else if (token) {
      if (config.repo.destination) throw changed();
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


const copyLock = (id: string) => "keyvault:backup:" + id;

// Serialize writes to a destination, without holding the primary lock for
// network I/O. Re-read settings under the primary lock to preserve other copies,
// edits, disconnects and the primary's own checkpoint.
async function saveCopy(keys: Keys, id: string, copy: BackupCopy | null, active: () => boolean) {
  await navigator.locks.request(lock, async () => {
    const data = await browser.storage.local.get([STEP, primaryField]);
    const latest = await decode<Primary | null>(data, primaryField, null);
    if (!latest || stepOf(data) !== GITHUB_DASHBOARD || latest.vault !== keys.scope.vault ||
        (latest.repo.destination && latest.repo.branch === id)) throw changed();
    const backups = latest.backups ?? [];
    const index = backups.findIndex(item => item.repo.branch === id);
    if (index !== -1) backups.splice(index, 1, ...(copy ? [copy] : []));
    else if (copy) backups.push(copy);
    const payload = await box(primaryField, { ...latest, backups });
    if (!active()) throw changed();
    await saveVaultData("local", { [primaryField]: payload });
  });
}

export async function removeCopy(keys: Keys, id: string, alive: () => boolean) {
  const active = guard(alive);
  await navigator.locks.request(copyLock(id), () => saveCopy(keys, id, null, active));
}

type CopyRequest = { kind: "add"; target: Destination; access: CloudAccess }
  | { kind: "renew"; id: string; access: CloudAccess }
  | { kind: "manual" | "auto"; id: string };

export async function backUp(keys: Keys, request: CopyRequest, alive: () => boolean) {
  const active = guard(alive);
  const target = request.kind === "add" ? await location(request.target) : undefined;
  const id = "id" in request ? request.id : target!.branch;
  return navigator.locks.request(copyLock(id), async () => {
    if (!active()) throw changed();
    const { config, rows } = await current();
    const previous = config.backups?.find(copy => copy.repo.branch === id);
    if (config.vault !== keys.scope.vault || !config.point.verified || !active()) throw changed();
    if (config.repo.destination && config.repo.branch === id)
      throw new StorageError("This is already your primary storage. Choose another location.");
    if (target && previous) throw new StorageError("This backup is already connected.");
    const repo = target ?? previous?.repo;
    const access = "access" in request ? request.access : previous?.access;
    if (!repo || !access) throw changed();
    if (request.kind === "auto" && (!config.token ||
        (previous?.point.digest === config.point.digest && !previous.error))) return;
    // Never publish unsynced edits or unresolved conflicts to a backup.
    const source = rows.slice(0, config.point.count);
    await verifyPrefix(config.point, source);
    let point: Checkpoint;
    try {
      const api = await provider(repo, access, keys, active);
      point = await appendBackup(api, repo, keys, source, previous?.point, request.kind !== "auto");
    } catch (error) {
      if (previous && active() && request.kind !== "renew" && previous.error !== failure(error))
        await saveCopy(keys, id, { ...previous, error: failure(error) }, active);
      throw error;
    }
    await saveCopy(keys, id, { repo, access, point, checked: Date.now() }, active);
  });
}
