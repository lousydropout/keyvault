import { location } from "../storage/objects";
import { connectionId, validateConnections, type ConnectionDraft, type ConnectionTransfer } from "../storage/connectionTransfer";
import { StorageError, type Destination, type CloudAccess } from "../storage/types";
import { provider, type Access } from "../storage/provider";
import browser from "webextension-polyfill";
import { CREDS_BY_URL, ENCRYPTEDS, KEYPAIRS, PENDING_CREDS, SECRET_SHARES, STEP } from "../constants/hookVariables";
import { DASHBOARD, GITHUB_DASHBOARD, WELCOME } from "../constants/steps";
import { cacheField, type Keys } from "../sync/browserSync";
import { openVaultKeys, type VaultBackup } from "../sync/vaultKeys";
import { incomingConnectionsField, protect, reveal, saveVaultData, sessionId } from "../utils/localVault";
import { credentialRevisionKey, decryptEntry, isKeypairCred, isSecretShareCred, type Cred, type CredsByUrl } from "../utils/credentials";
import type { Encrypted } from "../utils/encryption";
import { failure, GitHubError, github, type Repository } from "./api";
import { currentRows, compactHistory, type Compact, verifyLocal, appendBackup, verifyPrefix, initialize, restore, readLegacy, synchronize, type Checkpoint, type Resolution } from "./history";

// Preserve the protected field, dashboard step and lock used by existing profiles.
export const primaryField = "githubPrimaryV1";
export type BackupCopy = {
  repo: Repository; access: CloudAccess; point: Checkpoint; checked: number; error?: string;
};
export type Primary = {
  compact?: Compact;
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
    if (!config || config.vault !== keys.scope.vault || (config.compact?.count ?? config.point.count) !== pending.length) throw changed();
    await verifyLocal(config.point, pending, config.compact);
    return { history: pending, fingerprint, backups: config.backups, config };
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

// Moves and backups require every revision. Rebuild only the pinned prefix,
// even if a second browser has published newer edits since our last sync.
async function confirmedHistory(config: Primary, rows: Cred[], keys: Keys, active: () => boolean) {
  await verifyLocal(config.point, rows, config.compact);
  if (!config.compact) return rows.slice(0, config.point.count);
  const source = config.token ? { repo: config.repo, access: config.token } :
    config.backups?.find(copy => copy.point.digest === config.point.digest);
  if (!source) throw new StorageError("Reconnect the primary to read the full vault history.");
  const api = await provider(source.repo, source.access, keys, active);
  const remote = await restore(api, source.repo, keys);
  await verifyPrefix(config.point, remote.rows);
  return remote.rows.slice(0, config.point.count);
}

// Install the protected snapshot, queue boundary and checkpoint atomically.
async function commit(config: Primary, rows: Cred[], active: () => boolean, backup?: VaultBackup, clearTransfer = false) {
  const snapshot = await compactHistory(rows, config.point);
  const updates: Record<string, unknown> = {
    [primaryField]: await box(primaryField, { ...config, compact: snapshot.compact }),
    [PENDING_CREDS]: await box(PENDING_CREDS, snapshot.rows),
    [KEYPAIRS]: await box(KEYPAIRS, rows.filter(isKeypairCred)),
    [SECRET_SHARES]: await box(SECRET_SHARES, rows.filter(isSecretShareCred)),
  };
  if (backup) {
    updates.jwk = await box("jwk", backup);
    updates[STEP] = JSON.stringify(GITHUB_DASHBOARD);
  }
  if (clearTransfer) updates[incomingConnectionsField] = await box(incomingConnectionsField, {});
  if (!active()) throw changed();
  await saveVaultData("local", updates);
}

// Read and authenticate every destination before changing any settings. The
// receiver rebuilds its verified batch cache from remote data, never the sender.
async function verifyConnections(keys: Keys, item: ConnectionTransfer, active: () => boolean,
  local?: { config: Primary; rows: Cred[] }) {
  const { connections } = validateConnections(item);
  const config = local?.config;
  let history = local?.rows;
  let next = config && { ...config, backups: [...(config.backups ?? [])] };
  if (local) {
    if ((local.config.compact?.count ?? local.config.point.count) !== local.rows.length || !local.config.point.verified)
      throw new StorageError("Finish syncing this vault before applying connections.");
    await verifyLocal(local.config.point, local.rows, local.config.compact);
    if (!connections.some(c => c.role === "primary"))
      history = await confirmedHistory(local.config, local.rows, keys, active);
  }
  for (const { role, repo, access, count, digest } of connections) {
    if (!active()) throw changed();
    if (repo.destination && (await location(repo.destination)).branch !== repo.branch) throw changed();
    if (typeof access === "string" && (await github(access, active).account()).toLowerCase() !== repo.owner.toLowerCase())
      throw new StorageError("The GitHub account does not match the transferred repository.");
    const api = await provider(repo, access, keys, active);
    await api.verify(repo);
    const remote = await restore(api, repo, keys);
    if (!remote.point.verified) throw new StorageError("Sync the original vault before transferring its connections.");
    await verifyPrefix({ count, digest, verified: {} }, remote.rows);
    const old = config?.backups?.find(b => connectionId(b.repo) === connectionId(repo));
    if (old) await verifyPrefix(old.point, remote.rows);
    const backups = next?.backups.filter(b => connectionId(b.repo) !== connectionId(repo)) ?? [];
    if (role === "primary") {
      if (config) await verifyPrefix(config.point, remote.rows);
      history = remote.rows;
      next = { vault: keys.scope.vault, repo, token: access, point: remote.point, checked: Date.now(), backups };
    } else {
      if (!next || !history || connectionId(next.repo) === connectionId(repo) || typeof access === "string")
        throw new StorageError("A backup needs a separate primary connection.");
      await verifyPrefix(remote.point, history);
      backups.push({ repo, access, point: remote.point, checked: Date.now() });
      next.backups = backups;
    }
  }
  if (!next || !history) throw changed();
  return { next, history };
}

export async function restoreConnections(keys: Keys, backup: VaultBackup, item: ConnectionTransfer, alive: () => boolean) {
  const active = guard(alive);
  const before = await source(false, keys);
  const { next, history } = await verifyConnections(keys, item, active);
  await navigator.locks.request(lock, () => navigator.locks.request(queueLock, async () => {
    if ((await source(false, keys)).fingerprint !== before.fingerprint) throw changed();
    await commit(next, history, active, backup);
  }));
}

export async function applyConnections(keys: Keys, id: string, expectedPrimary: string, alive: () => boolean) {
  const active = guard(alive);
  const field = incomingConnectionsField;
  const raw = await browser.storage.local.get([field]);
  const { pending } = await decode<ConnectionDraft>(raw, field, {});
  if (!pending || pending.id !== id || pending.vault !== keys.scope.vault || !active()) throw changed();
  const local = await current();
  if (local.config.vault !== keys.scope.vault || connectionId(local.config.repo) !== expectedPrimary) throw changed();
  const { next, history } = await verifyConnections(keys, pending.item, active, local);
  // Serialize with in-flight backup writes so an old token cannot be saved
  // after its replacement. Acquire destination locks before the primary lock.
  const copies = pending.item.connections.filter(c => c.repo.destination).map(c => c.repo.branch).sort();
  const save = async (i: number): Promise<void> => {
    if (i < copies.length) return navigator.locks.request(copyLock(copies[i]), () => save(i + 1));
    await navigator.locks.request(lock, () => navigator.locks.request(queueLock, async () => {
      const latest = await current();
      const draft = await browser.storage.local.get([field]);
      if (!active() || JSON.stringify(draft) !== JSON.stringify(raw) ||
          JSON.stringify(latest) !== JSON.stringify(local)) throw changed();
      await commit(next, history, active, undefined, true);
    }));
  };
  await navigator.locks.request("keyvault:storage:local:" + field, () => save(0));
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
    const history = before.config ? await confirmedHistory(before.config, before.history, keys, active) : before.history;
    const { rows, point } = mode === "restore" ? await restore(api, repo, keys, receipt)
      : await initialize(api, repo, keys, mode === "legacy" && typeof token === "string" ? await readLegacy(github(token, active), repo, keys) : history);
    const config: Primary = { repo, token, vault: keys.scope.vault, point, checked: Date.now() };
    if (before.backups) config.backups = before.backups.filter(copy => copy.repo.branch !== repo.branch);
    await navigator.locks.request(queueLock, async () => {
      if ((await source(mode === "move", keys)).fingerprint !== before.fingerprint) throw changed();
      await commit(config, rows, active, backup);
    });
  });
}

const localState = () => browser.storage.local.get([STEP, primaryField, PENDING_CREDS]);
async function current(snapshot?: Record<string, unknown>) {
  const data = snapshot ?? await localState();
  const config = await decode<Primary | null>(data, primaryField, null);
  if (stepOf(data) !== GITHUB_DASHBOARD || !config) throw changed();
  const rows = await decode<Cred[]>(data, PENDING_CREDS, []);
  return { config, rows };
}

// A concurrent edit, logout, token change or background sync invalidates the
// report. Compare the protected fields without opening a second plaintext copy.
export async function verificationSnapshot() {
  const data = await localState();
  const snapshot = await current(data);
  return { snapshot, unchanged: async () => {
    const latest = await localState();
    return [STEP, primaryField, PENDING_CREDS].every(field =>
      JSON.stringify(data[field]) === JSON.stringify(latest[field]));
  } };
}

export async function syncPrimary(keys: Keys, alive: () => boolean, choice?: Resolution,
  onVerified?: (pendingBackups: string[], hasBackups: boolean) => void) {
  const active = guard(alive);
  return navigator.locks.request(lock, async () => {
    const { config, rows } = await current();
    if (!config.token || config.vault !== keys.scope.vault || !active()) throw changed();
    const result = await synchronize(await provider(config.repo, config.token, keys, active), config.repo, keys, rows, config.point, choice, config.compact);
    if ("conflicts" in result) return result;
    await navigator.locks.request(queueLock, async () => {
      const latest = await current();
      if (JSON.stringify(latest.rows) !== JSON.stringify(rows)) throw changed();
      if (JSON.stringify(config.point) !== JSON.stringify(result.point) ||
          (!config.compact && result.point.verified && currentRows(result.rows).length < result.rows.length))
        await commit({ ...config, point: result.point, checked: Date.now() }, result.rows, active);
    });
    if (active()) onVerified?.((config.backups ?? [])
      .filter(copy => copy.error || copy.point.digest !== result.point.digest)
      .map(copy => copy.repo.branch), !!config.backups?.length);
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

    let point: Checkpoint;
    try {
      const source = await confirmedHistory(config, rows, keys, active);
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
