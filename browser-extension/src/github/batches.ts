import { gitBlobId } from "./blob";
import { verify } from "../../../shared/signing";
import type { Keys } from "../sync/browserSync";
import { validateCredential } from "../sync/protocol";
import { isCloudItem, credentialRevisionKey, decryptEntry, encryptEntries, type Cred } from "../utils/credentials";
import { decrypt, encrypt, hash, parseEncryptedText } from "../utils/encryption";
import { directory, StorageError, InvalidVaultFile, maxFileBytes, vaultFile, type VaultStorage, type Head, type Repository } from "../storage/types";

export function validateCloudRow(value: unknown): asserts value is Cred {
  if (!isCloudItem(value)) validateCredential(value);
}

const format = "keyvault-github-v2";
const fanout = 5;
const maxGroupBytes = 256 * 1024;
const batchLimit = 50;
const allowedWidths = [1, fanout, fanout ** 2, fanout ** 3];
type Part = { first: number; last: number; count: number; size: number; digest: string; rows: string; numbered?: true };
export type Catalog = { parts: Part[]; rows: Cred[]; verified: Record<string, string>; repairs: Map<string, string> };
const pathOf = (part: Part) => directory + "/" + part.first +
  (part.first === part.last ? "" : "-" + part.last + ".group") + ".enc";
const span = (part: Part) => part.last - part.first + 1;
const numberedPath = (n: number) => directory + "/" + n + ".enc";
const invalid = () => new StorageError("Could not verify this vault. Check the backup and storage history. No changes were imported.");
const signingText = (repo: Repository, keys: Keys, iv: string, ciphertext: string) =>
  JSON.stringify([format, repo.id, repo.branch, keys.scope.vault, iv, ciphertext]);

// Property order can change when the chain's compact tuple codec restores a row.
export const rowsDigest = (rows: Cred[]) => hash(JSON.stringify(rows.map(credentialRevisionKey)));

async function encodeIndex(repo: Repository, keys: Keys, parts: Part[]) {
  const { iv, ciphertext } = await encrypt(keys.key, { parts });
  const signature = await keys.signing.sign(signingText(repo, keys, iv, ciphertext));
  const text = JSON.stringify({ format, iv, ciphertext, signature });
  if (text.length > maxFileBytes) throw new StorageError("The encrypted vault index is too large. Keep a local export.");
  return text;
}

async function decodeIndex(repo: Repository, keys: Keys, text: string, head: Head) {
  try {
    const file = JSON.parse(text);
    if (file.format !== format || Object.keys(file).length !== 4 ||
        typeof file.iv !== "string" || typeof file.ciphertext !== "string") throw invalid();
    await verify(keys.signing.publicKey, file.signature, signingText(repo, keys, file.iv, file.ciphertext));
    const { parts } = await decrypt(keys.key, file) as { parts: Part[] };
    if (!Array.isArray(parts)) throw invalid();
    const remaining = new Set(head.files.keys());
    let next = 1;
    for (const part of parts) {
      if (part.first !== next || !Number.isSafeInteger(part.last) || !allowedWidths.includes(span(part)) ||
          !Number.isSafeInteger(part.count) || part.count < span(part) || part.count > batchLimit * span(part) ||
          !Number.isSafeInteger(part.size) || part.size < 1 || part.size > maxFileBytes ||
          !/^[0-9a-f]{64}$/.test(part.digest) || !/^[0-9a-f]{64}$/.test(part.rows) ||
          (part.numbered !== undefined && (part.numbered !== true || span(part) === 1))) throw invalid();
      if (part.numbered) {
        // Checkpoints are optional. Every original entry is required.
        for (let i = part.first; i <= part.last; i++) if (!remaining.delete(numberedPath(i))) throw invalid();
        remaining.delete(pathOf(part));
      } else if (!remaining.delete(pathOf(part))) throw invalid();
      next = part.last + 1;
    }
    if (remaining.size) throw invalid();
    return parts;
  } catch { throw invalid(); }
}

async function readPart(api: VaultStorage, repo: Repository, head: Head, part: Part, repairs: Map<string, string>, checkOriginals = false) {
  const path = pathOf(part);
  const valid = async (text: string) => text.length === part.size && await hash(text) === part.digest;
  let text: string | undefined;
  if (head.files.has(path)) {
    try {
      const file = await api.read(repo, path, head.sha);
      if (file.sha !== head.files.get(path)) throw invalid();
      if (await valid(file.text)) text = file.text;
    } catch (error) {
      // Do not turn network, session or permission failures into repair writes.
      if (!part.numbered || !(error instanceof InvalidVaultFile)) throw error;
    }
  }
  const fromGroup = text !== undefined;
  if (text === undefined) {
    if (!part.numbered) throw invalid();
    const originals: string[] = [];
    let size = span(part) - 1;
    for (let i = part.first; i <= part.last; i++) {
      const name = numberedPath(i);
      const file = await api.read(repo, name, head.sha);
      size += file.text.length;
      if (file.sha !== head.files.get(name) || size > part.size) throw invalid();
      originals.push(file.text);
    }
    text = originals.join("\n");
    if (!await valid(text)) throw invalid();
    repairs.set(path, text);
  }
  if (span(part) > 1) {
    const lines = text.split("\n");
    if (lines.length !== span(part)) throw invalid();
    for (const [offset, line] of lines.entries()) {
      const name = numberedPath(part.first + offset);
      if (!part.numbered) repairs.set(name, line); // 0.6.0 kept only the group.
      else {
        const id = head.files.get(name)!;
        if (await gitBlobId(line, id.length) !== id) throw invalid();
        // A healthy group can mask a missing object in a remote store.
        if (checkOriginals && fromGroup) {
          const file = await api.read(repo, name, head.sha);
          if (file.sha !== head.files.get(name) || file.text !== line) throw invalid();
        }
      }
    }
  }
  return text;
}

async function unpack(keys: Keys, text: string, expected: number) {
  const lines = text.split("\n");
  if (lines.length !== expected) throw invalid();
  const rows: Cred[] = [];
  for (const line of lines) {
    const result = await decryptEntry(keys.key, parseEncryptedText(line), 0, keys.scope, true, "cloud");
    if (!result.success || !result.creds.length || result.creds.length > batchLimit) throw invalid();
    for (const row of result.creds) { validateCloudRow(row); rows.push(row); }
  }
  return rows;
}

async function partIdentity(head: Head, part: Part) {
  const path = pathOf(part);
  const ids = [head.files.get(path)];
  if (part.numbered) {
    for (let i = part.first; i <= part.last; i++) ids.push(head.files.get(numberedPath(i)));
  }
  return hash(JSON.stringify([part.digest, part.rows, part.count, ...ids]));
}

// An idle poll still authenticates the manifest and checks every group and
// original object identity. Missing or changed parts require a full read.
export async function sameCatalog(api: VaultStorage, repo: Repository, keys: Keys, head: Head,
    verified: Record<string, string>, count: number) {
  if (!head.index || head.snapshot) throw invalid();
  const index = await api.read(repo, vaultFile, head.sha);
  if (index.sha !== head.index) throw invalid();
  const parts = await decodeIndex(repo, keys, index.text, head);
  if (parts.length !== Object.keys(verified).length || parts.reduce((n, p) => n + p.count, 0) !== count) return false;
  for (const part of parts) {
    if ((span(part) !== 1 && !part.numbered) || verified[pathOf(part)] !== await partIdentity(head, part)) return false;
  }
  return true;
}

// A Git object ID is a cache hint only. Reuse a previously authenticated part
// only when both the signed ciphertext digest and the local rows still match.
export async function readCatalog(api: VaultStorage, repo: Repository, keys: Keys, head: Head,
  cached?: { rows: Cred[]; verified: Record<string, string> }, expectedIndex?: string, originals = false): Promise<Catalog> {
  if (!head.index || head.snapshot) throw invalid();
  const index = await api.read(repo, vaultFile, head.sha);
  if (index.sha !== head.index || (expectedIndex !== undefined && index.text !== expectedIndex))
    throw new StorageError("The upload could not be confirmed. Retry sync.");
  const parts = await decodeIndex(repo, keys, index.text, head);
  const rows: Cred[] = [];
  const verified: Record<string, string> = {};
  const repairs = new Map<string, string>();
  for (const part of parts) {
    const path = pathOf(part);
    const identity = await partIdentity(head, part);
    const reusable = !originals && (span(part) === 1 || part.numbered) && cached?.verified[path] === identity;
    const batch = reusable
      ? cached.rows.slice(rows.length, rows.length + part.count)
      : await unpack(keys, await readPart(api, repo, head, part, repairs, originals), span(part));
    if (batch.length !== part.count || await rowsDigest(batch) !== part.rows) throw invalid();
    rows.push(...batch);
    // A failed checkpoint must be reconsidered on the next sync after restore.
    if (!repairs.has(path)) verified[path] = identity;
  }
  if (expectedIndex !== undefined && repairs.size) throw invalid();
  return { parts, rows, verified, repairs };
}

// Repack only complete, equally sized ranges at the tail. The original AES-GCM
// envelopes remain byte-for-byte intact, including their IVs and tags.
export async function planAppend(api: VaultStorage, repo: Repository, keys: Keys, head: Head | null,
  previous: Catalog, additions: Cred[]) {
  const parts = previous.parts.slice();
  const changes = new Map<string, string | null>(previous.repairs);
  const rows = previous.rows.slice();
  let next = (parts.at(-1)?.last ?? 0) + 1;
  async function append(batch: Cred[]) {
    for (const row of batch) validateCloudRow(row);
    const entry = await encryptEntries(keys.key, batch, "cloud");
    const text = entry.iv + entry.ciphertext;
    if (text.length > maxGroupBytes && batch.length > 1) {
      const mid = Math.floor(batch.length / 2);
      await append(batch.slice(0, mid));
      await append(batch.slice(mid));
      return;
    }
    if (text.length > maxFileBytes) throw new StorageError("One credential exceeds the encrypted file limit.");
    const digest = await rowsDigest(batch);
    if (await rowsDigest(await unpack(keys, text, 1)) !== digest)
      throw new StorageError("A credential cannot be encoded without losing data. Sync stopped.");
    const part = { first: next, last: next, count: batch.length, size: text.length, digest: await hash(text), rows: digest };
    next++;
    parts.push(part);
    changes.set(pathOf(part), text);
    rows.push(...batch);
    while (parts.length >= fanout) {
      const tail = parts.slice(-fanout);
      const width = span(tail[0]);
      if (!allowedWidths.includes(width * fanout) || tail.some(p => span(p) !== width) ||
          tail.reduce((n, p) => n + p.size, fanout - 1) > maxGroupBytes) break;
      const chunks: string[] = [];
      for (const p of tail) {
        const path = pathOf(p);
        const fresh = changes.get(path);
        if (fresh) chunks.push(fresh);
        else {
          if (!head) throw invalid();
          chunks.push(await readPart(api, repo, head, p, previous.repairs));
        }
        // Retire only superseded checkpoints. Never delete a numbered entry.
        if (span(p) > 1) {
          if (head?.files.has(path)) changes.set(path, null);
          else changes.delete(path);
        }
      }
      const group = chunks.join("\n");
      const count = tail.reduce((n, p) => n + p.count, 0);
      const packed: Part = { numbered: true, first: tail[0].first, last: part.last, count, size: group.length,
        digest: await hash(group), rows: await rowsDigest(rows.slice(-count)) };
      parts.splice(-fanout, fanout, packed);
      changes.set(pathOf(packed), group);
    }
  }
  for (let i = 0; i < additions.length; i += batchLimit) await append(additions.slice(i, i + batchLimit));
  const indexed = parts.map(part => span(part) === 1 ? part : { ...part, numbered: true as const });
  return { index: await encodeIndex(repo, keys, indexed), changes };
}
