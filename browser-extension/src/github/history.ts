import { mappingKey } from "../../../shared/formFields";
import { resolveContact } from "../utils/contacts";
import { verify } from "../../../shared/signing";
import { parseVersioned } from "../../../shared/wire";
import type { Otp } from "../utils/otp";
import type { Keys } from "../sync/browserSync";
import { validateCredential } from "../sync/protocol";
import { credentialRevisionKey, decryptEntry, type Cred } from "../utils/credentials";
import { decrypt, encrypt, hash } from "../utils/encryption";
import type { Api } from "./api";
import { StorageError, type VaultStorage, snapshotFile, vaultFile, type Head, type Repository } from "../storage/types";
import { validateCloudRow, planAppend, readCatalog, sameCatalog, rowsDigest, type Catalog } from "./batches";

const format = "keyvault-github-v1";
export type Checkpoint = { count: number; digest: string; verified?: Record<string, string> };
type Side = "local" | "remote";
export type Conflict = { id: string; local: Cred; remote: Cred; raisedCounter?: Partial<Record<Side, string>> };
export type Resolution = { version: string; keep: Record<string, Side> };
export type SyncResult = { rows: Cred[]; point: Checkpoint } | { conflicts: Conflict[]; version: string };

function validate(rows: unknown): asserts rows is Cred[] {
  if (!Array.isArray(rows)) throw new StorageError("Invalid vault history.");
  for (const row of rows) validateCloudRow(row);
}
const signingText = (repo: Repository, keys: Keys, iv: string, ciphertext: string) =>
  JSON.stringify([format, repo.id, keys.scope.vault, iv, ciphertext]);

// One authenticated snapshot of the complete revision log, including deletions.
// A fresh IV prevents a public hash of a guessed password from matching the file.
export async function sealHistory(repo: Repository, keys: Keys, rows: Cred[]) {
  validate(rows);
  const { iv, ciphertext } = await encrypt(keys.key, { history: JSON.stringify(rows) });
  const signature = await keys.signing.sign(signingText(repo, keys, iv, ciphertext));
  return JSON.stringify({ format, iv, ciphertext, signature });
}

export async function openHistory(repo: Repository, keys: Keys, text: string) {
  try {
    const file = JSON.parse(text);
    if (file.format !== format || typeof file.iv !== "string" || typeof file.ciphertext !== "string" ||
        Object.keys(file).length !== 4) throw new Error();
    await verify(keys.signing.publicKey, file.signature, signingText(repo, keys, file.iv, file.ciphertext));
    const plain = await decrypt(keys.key, file) as { history: string };
    const rows: unknown = JSON.parse(plain.history);
    validate(rows);
    return rows;
  } catch {
    throw new StorageError("Could not verify this GitHub vault. Check the repository and original vault backup. Nothing was imported.");
  }
}

export async function readLegacy(api: Api, repo: Repository, keys: Keys) {
  const rows = new Map<string, Cred>();
  for (const wire of await api.legacy(repo)) {
    try {
      const entry = wire.startsWith("[") ? parseVersioned(wire) :
        { iv: wire.slice(0, 16), ciphertext: wire.slice(16) };
      const result = await decryptEntry(keys.key, entry, 0, keys.scope, true);
      if (!result.success || !result.creds.length) throw new Error();
      for (const row of result.creds) {
        validateCredential(row);
        // Pending snapshots can precede the same revisions in chain order.
        // Keep the last position so equal timestamps resolve as published.
        const revision = credentialRevisionKey(row);
        rows.delete(revision);
        rows.set(revision, row);
      }
    } catch { throw new StorageError("A backup file failed verification. Check your vault backup. Nothing was imported."); }
  }
  return [...rows.values()];
}

export async function checkpoint(rows: Cred[]): Promise<Checkpoint> {
  return { count: rows.length, digest: await hash(JSON.stringify(rows)) };
}

export async function verifyPrefix(point: Checkpoint, rows: Cred[]) {
  const prefix = rows.slice(0, point.count);
  const digest = point.verified ? await rowsDigest(prefix) : (await checkpoint(prefix)).digest;
  if (rows.length < point.count || digest !== point.digest)
    throw new StorageError("History is missing or has been rewritten. Sync stopped. Keep a local export and check your storage.");
}

const item = (row: Cred) => row.type + "/" + row.id;
function latest(rows: Cred[]) {
  const result = new Map<string, Cred>();
  for (const row of rows) {
    const prior = result.get(item(row));
    if (!prior || prior.timestamp <= row.timestamp) result.set(item(row), row);
  }
  return result;
}

// Local only. The remote checkpoint always counts the full append-only log.
// Never compact the unsent tail, including repeated edits to the same ID.
export type Compact = { count: number; digest: string };
export function currentRows(rows: Cred[]) {
  const keep = new Map<string, number>();
  rows.forEach((row, i) => {
    const prior = keep.get(item(row));
    if (prior === undefined || rows[prior].timestamp <= row.timestamp) keep.set(item(row), i);
  });
  // Legacy keys and shares are collections, not replaceable login revisions.
  return rows.filter((row, i) => row.type === 1 || row.type === 2 || keep.get(item(row)) === i);
}

export async function compactHistory(rows: Cred[], point: Checkpoint) {
  if (rows.length !== point.count) throw missing();
  await verifyPrefix(point, rows);
  const kept = point.verified ? currentRows(rows) : rows;
  const compact = kept.length < rows.length
    ? { count: kept.length, digest: await rowsDigest(kept) } : undefined;
  return { rows: kept, compact };
}

export async function verifyLocal(point: Checkpoint, rows: Cred[], compact?: Compact) {
  if (!compact) return verifyPrefix(point, rows);
  if (!point.verified || !Number.isSafeInteger(compact.count) || compact.count < 1 ||
      compact.count >= point.count || rows.length < compact.count ||
      await rowsDigest(rows.slice(0, compact.count)) !== compact.digest) throw missing();
}

const login = (row: Cred) => row.type === 0 && !row.isDeleted ? row : undefined;
function sameFactor(a: Otp, b: Otp) {
  return a.type === b.type && a.secret === b.secret && a.digits === b.digits && a.algorithm === b.algorithm &&
    (a.type !== "totp" || (b.type === "totp" && a.period === b.period));
}

// Scan both verified histories once. A counter can be higher in an earlier
// revision than in either tip. Only the new resolution row may be changed.
function protectCounters(conflicts: Conflict[], rows: Cred[]) {
  const byId = new Map(conflicts.map(c => [c.id, c]));
  for (const row of rows) {
    const otp = login(row)?.otp;
    if (otp?.type !== "hotp") continue;
    const conflict = byId.get(item(row));
    if (!conflict) continue;
    for (const side of ["local", "remote"] as const) {
      const chosen = login(conflict[side])?.otp;
      if (chosen?.type !== "hotp" || !sameFactor(otp, chosen)) continue;
      if (BigInt(otp.counter) > BigInt(conflict.raisedCounter?.[side] ?? chosen.counter)) {
        (conflict.raisedCounter ??= {})[side] = otp.counter;
      }
    }
  }
}

export function factorWarnings(conflict: Conflict, side: Side) {
  const chosen = login(conflict[side]);
  const other = login(conflict[side === "local" ? "remote" : "local"]);
  const warnings: string[] = [];
  const counter = conflict.raisedCounter?.[side];
  if (counter) warnings.push("HOTP will use the highest known next counter (" + counter + "). A lower counter cannot reset it here.");
  if (other?.otp) {
    const type = other.otp.type.toUpperCase();
    if (!chosen?.otp) warnings.push("Removes the other version’s " + type + " authenticator.");
    else if (!sameFactor(other.otp, chosen.otp)) warnings.push("Replaces the other version’s " + type + " authenticator. The keys or settings differ.");
  }
  if (other?.formFields && JSON.stringify(mappingKey(chosen?.formFields)) !== JSON.stringify(mappingKey(other.formFields)))
    warnings.push("Changes or removes the other version’s sign-in fields.");
  for (const site of other?.linkedSites ?? []) {
    if (!chosen?.linkedSites?.includes(site)) warnings.push("Removes additional website " + site + ".");
  }
  for (const key of other?.passkeys ?? []) {
    if (!chosen?.passkeys?.some(p => p.id === key.id && p.rpId === key.rpId && p.privateKey === key.privateKey))
      warnings.push("Removes passkey for " + key.rpId + " · " + key.id.slice(0, 8) + ".");
  }
  return warnings;
}

const empty = (): Catalog => ({ parts: [], rows: [], verified: {}, repairs: new Map() });
const missing = () => new StorageError("History is missing or has been rewritten. Sync stopped. Keep a local export and check your storage.");
const bootstrap = JSON.stringify({ format: "keyvault-setup-incomplete" });

async function saved(catalog: Catalog) {
  const { rows, verified } = catalog;
  return { rows, point: { count: rows.length, digest: await rowsDigest(rows), verified } as Checkpoint };
}

async function upload(api: VaultStorage, repo: Repository, keys: Keys, head: Head | null, previous: Catalog, additions: Cred[]) {
  const { index, changes } = await planAppend(api, repo, keys, head, previous, additions);
  // GitHub's Git Database API needs an initial commit. Never expose a partial
  // import as a restorable vault if this first write is interrupted.
  if (!head && changes.size) {
    if (!api.write) throw missing();
    await api.write(repo, bootstrap);
    head = await api.head(repo);
    if (!head?.index || head.snapshot || head.files.size ||
        (await api.read(repo, vaultFile, head.sha)).text !== bootstrap) throw missing();
  }
  let commit: string | undefined;
  if (head) commit = await api.publish(repo, head, index, changes);
  else if (api.write) await api.write(repo, index);
  else throw missing();
  const after = await api.head(repo);
  if (!after || (commit && after.sha !== commit)) throw new StorageError("The upload could not be confirmed. Retry sync.");
  const result = await readCatalog(api, repo, keys, after, previous, index);
  return saved(result);
}

export async function initialize(api: VaultStorage, repo: Repository, keys: Keys, rows: Cred[]) {
  await api.verify(repo);
  const head = await api.head(repo);
  const exists = new StorageError("A vault already exists. Use Restore or a different storage location.", 409);
  if (head?.snapshot || (head && !head.index && head.files.size)) throw exists;
  if (head?.index) {
    const file = await api.read(repo, vaultFile, head.sha);
    if (file.text !== bootstrap || head.files.size) {
      // Lost creation response: accept only the exact intended vault.
      const previous = await readCatalog(api, repo, keys, head);
      if (await rowsDigest(previous.rows) !== await rowsDigest(rows)) throw exists;
      return saved(previous);
    }
  }
  return upload(api, repo, keys, head, empty(), rows);
}

// A backup can only follow the primary's verified history. Never merge a
// remote edit into the source or replace a different, longer or rolled-back log.
export async function appendBackup(api: VaultStorage, repo: Repository, keys: Keys,
  rows: Cred[], prior?: Checkpoint, fullCheck = false): Promise<Checkpoint> {
  validate(rows);
  if (!repo.destination) throw new StorageError("Select a cloud backup destination.");
  if (prior) await verifyPrefix(prior, rows);
  await api.verify(repo);
  const head = await api.head(repo);
  if (!head || head.snapshot) throw missing();
  if (!head.index) {
    if (prior || head.files.size) throw missing();
    return (await upload(api, repo, keys, head, empty(), rows)).point;
  }
  // A readable group can mask a missing numbered object. Manual backup and
  // access renewal must check the originals before advancing the checkpoint.
  const cached = !fullCheck && prior?.verified
    ? { rows: rows.slice(0, prior.count), verified: prior.verified } : undefined;
  const previous = await readCatalog(api, repo, keys, head, cached, undefined, fullCheck);
  if (prior) await verifyPrefix(prior, previous.rows);
  const { point } = await saved(previous);
  if (point.count > rows.length || point.digest !== await rowsDigest(rows.slice(0, point.count)))
    throw new StorageError("This backup contains different or newer changes. Nothing was overwritten. Check the original vault.");
  if (point.count === rows.length && !previous.repairs.size) return point;
  return (await upload(api, repo, keys, head, previous, rows.slice(point.count))).point;
}

async function snapshot(api: VaultStorage, repo: Repository, keys: Keys, head: Head) {
  if (head.index || head.files.size || !head.snapshot) throw missing();
  const file = await api.read(repo, snapshotFile, head.sha);
  if (file.sha !== head.snapshot) throw missing();
  return openHistory(repo, keys, file.text);
}

// This receipt is meaningful only when kept independently of the repository.
// Encrypt the digest too: a public digest could confirm guesses about login data.
const receiptFormat = "keyvault-checkpoint-v1";
const receiptText = (repo: Repository, keys: Keys, iv: string, ciphertext: string) =>
  JSON.stringify([receiptFormat, keys.scope.vault, repo.id, repo.branch, iv, ciphertext]);

export async function createReceipt(repo: Repository, keys: Keys, rows: Cred[], point: Checkpoint) {
  if (!point.count || rows.length !== point.count) throw new StorageError("Sync your edits before saving a checkpoint.");
  await verifyPrefix(point, rows);
  return signReceipt(repo, keys, point.count, await rowsDigest(rows));
}

// A verified v2 checkpoint already has the canonical full-history digest.
// Receipts remain available offline even when the local snapshot is compact.
export async function verifiedReceipt(repo: Repository, keys: Keys, point: Checkpoint) {
  if (!point.verified || !point.count) throw missing();
  return signReceipt(repo, keys, point.count, point.digest);
}

async function signReceipt(repo: Repository, keys: Keys, count: number, digest: string) {
  const { iv, ciphertext } = await encrypt(keys.key, { count, digest });
  const signature = await keys.signing.sign(receiptText(repo, keys, iv, ciphertext));
  return { format: receiptFormat, vault: keys.scope.vault, repository: repo.id, branch: repo.branch, iv, ciphertext, signature };
}

async function checkReceipt(text: string, repo: Repository, keys: Keys, rows: Cred[]) {
  try {
    if (text.length > 16384) throw new Error();
    const file = JSON.parse(text);
    if (file.format !== receiptFormat || file.vault !== keys.scope.vault || file.repository !== repo.id ||
        file.branch !== repo.branch || typeof file.iv !== "string" || typeof file.ciphertext !== "string" ||
        Object.keys(file).length !== 7) throw new Error();
    await verify(keys.signing.publicKey, file.signature, receiptText(repo, keys, file.iv, file.ciphertext));
    const { count, digest } = await decrypt(keys.key, file) as { count: number; digest: string };
    if (!Number.isSafeInteger(count) || count <= 0 || count > rows.length ||
        digest !== await rowsDigest(rows.slice(0, count))) throw new Error();
  } catch {
    throw new StorageError("Checkpoint mismatch. Check the receipt and original storage location for missing or changed history. Nothing was restored.");
  }
}

export async function restore(api: VaultStorage, repo: Repository, keys: Keys, receipt?: string) {
  const head = await api.head(repo);
  if (!head) throw missing();
  const catalog = head.index ? await readCatalog(api, repo, keys, head) : undefined;
  const rows = catalog?.rows ?? await snapshot(api, repo, keys, head);
  if (receipt !== undefined) await checkReceipt(receipt, repo, keys, rows);
  return catalog ? saved(catalog) : { rows, point: await checkpoint(rows) };
}

export async function synchronize(api: VaultStorage, repo: Repository, keys: Keys,
  local: Cred[], point: Checkpoint, choice?: Resolution, compact?: Compact): Promise<SyncResult> {
  validate(local);
  await verifyLocal(point, local, compact);
  await api.verify(repo);
  const head = await api.head(repo);
  if (!head) throw missing();
  if (!head.index && (point.verified || !head.snapshot || head.files.size)) throw missing();
  if (compact && local.length === compact.count && point.verified &&
      await sameCatalog(api, repo, keys, head, point.verified, point.count)) return { rows: local, point };
  const previous = head.index ? await readCatalog(api, repo, keys, head,
    !compact && point.verified ? { rows: local.slice(0, point.count), verified: point.verified } : undefined) : empty();
  const remote = head.index ? previous.rows : await snapshot(api, repo, keys, head);
  if (!point.verified && head.index) {
    // A second browser upgraded the snapshot. Compare canonical revisions
    // because tuple decoding can change JSON object key order.
    if (await rowsDigest(remote.slice(0, point.count)) !== await rowsDigest(local.slice(0, point.count))) throw missing();
  } else await verifyPrefix(point, remote);

  // Recover from a successful write whose acknowledgement was lost. Compare
  // complete revisions so an in-flight edit of the same ID cannot be dropped.
  const unknown = remote.slice(point.count);
  const other = new Set(unknown.map(credentialRevisionKey));
  const changes = local.slice(compact?.count ?? point.count);
  const mine = new Set(changes.map(credentialRevisionKey));
  const additions = changes.filter(row => !other.has(credentialRevisionKey(row)));
  // A verified snapshot still needs its first index even when there are
  // no pending edits. Only an indexed vault can skip the write here.
  if (!additions.length && head.index && !previous.repairs.size) return saved(previous);
  const concurrent = latest(unknown.filter(row => !mine.has(credentialRevisionKey(row))));
  const conflicts: Conflict[] = [];
  for (const [id, row] of latest(additions)) {
    const theirs = concurrent.get(id);
    if (theirs) conflicts.push({ id, local: row, remote: theirs });
  }
  const merged = [...remote, ...additions];
  if (conflicts.length) {
    protectCounters(conflicts, merged);
    const version = head.sha + "/" + (await checkpoint(local)).digest;
    if (choice?.version !== version || conflicts.some(c => !["local", "remote"].includes(choice.keep[c.id])))
      return { conflicts, version };
    for (const c of conflicts) {
      const side = choice.keep[c.id];
      const selected = c[side];
      const counter = c.raisedCounter?.[side];
      const timestamp = Math.max(Date.now(), c.local.timestamp + 1, c.remote.timestamp + 1);
      if (counter && selected.type === 0 && !selected.isDeleted && selected.otp?.type === "hotp")
        merged.push({ ...selected, timestamp, otp: { ...selected.otp, counter } });
      else merged.push({ ...resolveContact(selected), timestamp });
    }
  }
  return upload(api, repo, keys, head, previous, merged.slice(previous.rows.length));
}
