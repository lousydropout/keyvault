import { verify } from "../../../shared/signing";
import { parseVersioned } from "../../../shared/wire";
import type { Keys } from "../sync/browserSync";
import { validateCredential } from "../sync/protocol";
import { credentialRevisionKey, decryptEntry, type Cred } from "../utils/credentials";
import { decrypt, encrypt, hash } from "../utils/encryption";
import { GitHubError, type Api, type Repository } from "./api";

const format = "keyvault-github-v1";
export type Checkpoint = { count: number; digest: string };
export type Conflict = { id: string; local: Cred; remote: Cred };
export type Resolution = { version: string; keep: Record<string, "local" | "remote"> };
export type SyncResult = { rows: Cred[]; point: Checkpoint } | { conflicts: Conflict[]; version: string };

function validate(rows: unknown): asserts rows is Cred[] {
  if (!Array.isArray(rows)) throw new GitHubError("Invalid vault history.");
  for (const row of rows) validateCredential(row);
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
    throw new GitHubError("Could not verify this GitHub vault. Check the repository and original vault backup. Nothing was imported.");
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
        rows.set(credentialRevisionKey(row), row);
      }
    } catch { throw new GitHubError("A backup file failed verification. Check your vault backup. Nothing was imported."); }
  }
  return [...rows.values()];
}

export async function checkpoint(rows: Cred[]): Promise<Checkpoint> {
  return { count: rows.length, digest: await hash(JSON.stringify(rows)) };
}

async function verifyPrefix(point: Checkpoint, rows: Cred[]) {
  if (rows.length < point.count || (await checkpoint(rows.slice(0, point.count))).digest !== point.digest)
    throw new GitHubError("History is missing or has been rewritten. Sync stopped. Keep a local export and check the repository.");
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

async function upload(api: Api, repo: Repository, keys: Keys, rows: Cred[], sha?: string) {
  const contents = await sealHistory(repo, keys, rows);
  const expected = await api.write(repo, contents, sha);
  const readback = await api.read(repo);
  if (readback.sha !== expected || readback.text !== contents)
    throw new GitHubError("The upload could not be confirmed. Retry to check the latest revision.");
  return { rows, point: await checkpoint(rows) };
}

// Creating a file deliberately omits the SHA. GitHub rejects an existing file.
// A missing file in a linked vault is always an error, never an invitation to recreate it.
export async function initialize(api: Api, repo: Repository, keys: Keys, rows: Cred[]) {
  try {
    return await upload(api, repo, keys, rows);
  } catch (error) {
    // A previous attempt might have saved this file just before the panel
    // closed. Never replace an existing file, even on a retry.
    if (!(error instanceof GitHubError) || (error.status !== 409 && error.status !== 422)) throw error;
    try {
      await api.verify(repo);
      const previous = await openHistory(repo, keys, (await api.read(repo)).text);
      if (JSON.stringify(previous) === JSON.stringify(rows)) return { rows, point: await checkpoint(rows) };
    } catch { /* Keep the original create error for a different or unavailable vault. */ }
    throw error;
  }
}

export async function synchronize(api: Api, repo: Repository, keys: Keys,
  local: Cred[], point: Checkpoint, choice?: Resolution): Promise<SyncResult> {
  validate(local);
  await verifyPrefix(point, local);
  await api.verify(repo);
  const file = await api.read(repo);
  const remote = await openHistory(repo, keys, file.text);
  await verifyPrefix(point, remote);

  // Recover from a successful write whose acknowledgement was lost. Compare
  // complete revisions so an in-flight edit of the same ID cannot be dropped.
  const unknown = remote.slice(point.count);
  const other = new Set(unknown.map(credentialRevisionKey));
  const changes = local.slice(point.count);
  const mine = new Set(changes.map(credentialRevisionKey));
  const additions = changes.filter(row => !other.has(credentialRevisionKey(row)));
  if (!additions.length) return { rows: remote, point: await checkpoint(remote) };
  const concurrent = latest(unknown.filter(row => !mine.has(credentialRevisionKey(row))));
  const conflicts: Conflict[] = [];
  for (const [id, row] of latest(additions)) {
    const theirs = concurrent.get(id);
    if (theirs) conflicts.push({ id, local: row, remote: theirs });
  }
  const merged = [...remote, ...additions];
  if (conflicts.length) {
    const version = file.sha + "/" + (await checkpoint(local)).digest;
    if (choice?.version !== version || conflicts.some(c => !["local", "remote"].includes(choice.keep[c.id])))
      return { conflicts, version };
    for (const c of conflicts) {
      const selected = choice.keep[c.id] === "local" ? c.local : c.remote;
      merged.push({ ...selected, timestamp: Math.max(Date.now(), c.local.timestamp + 1, c.remote.timestamp + 1) });
    }
  }
  return upload(api, repo, keys, merged, file.sha);
}
