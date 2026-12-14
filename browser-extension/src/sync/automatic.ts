import type { Signer } from "../../../shared/signing";
import { credentialRevisionKey, type Cred } from "../utils/credentials";
import type { Cache, SyncProtocol } from "./protocol";

export type Conflict = { item: string; heads: string[]; choices: Cred[] };
const identity = (cred: Cred) => cred.type + "/" + cred.id;

// Two offline browsers editing the same legacy ID need the same opaque item,
// even when neither has previously connected to the service.
async function itemId(signing: Signer, cred: Cred) {
  const id = await signing.sign("keyvault/cache-item/v1/" + identity(cred));
  return [id.slice(0, 8), id.slice(8, 12), "4" + id.slice(13, 16),
    "8" + id.slice(17, 20), id.slice(20, 32)].join("-");
}

export async function exchange(protocol: SyncProtocol, cache: Cache, signing: Signer,
  pending: Cred[], visibleChain: Cred[]) {
  const revisions = await protocol.revisions();
  const known = new Set(revisions.map(({ credential }) => credentialRevisionKey(credential)));
  const visible = new Set([...pending, ...visibleChain].map(credentialRevisionKey));
  const items = new Map(revisions.map(({ row, credential }) => [identity(credential), row.item]));
  // Journal edits before downloading. A remote head discovered during this
  // round cannot silently become the parent of a local offline edit.
  for (const cred of pending) {
    const revision = credentialRevisionKey(cred);
    if (known.has(revision)) continue;
    const item = items.get(identity(cred)) ?? await itemId(signing, cred);
    const base = (await protocol.status()).items.find(value => value.item === item);
    if (base && (base.heads.length !== 1 ||
        !visible.has(credentialRevisionKey(await protocol.credential(base.heads[0]))))) {
      await protocol.competingEdit(cred, item);
    } else await protocol.save(cred, base, item);
    items.set(identity(cred), item);
    known.add(revision);
  }
  let offline = false;
  try {
    await protocol.pull(cache);
    const status = await protocol.status();
    const copied = new Set(status.copied);
    for (const { item, heads } of status.items) {
      if (heads.length === 1 && !copied.has(heads[0])) await protocol.push(cache, item);
    }
  } catch {
    // Even an unavailable service must not stop independent chain checks.
    offline = true;
  }
  return { offline };
}

export async function projection(protocol: SyncProtocol) {
  const { pending, items } = await protocol.status();
  const outstanding = new Set(pending);
  const conflicts: Conflict[] = [];
  const revisions = await protocol.revisions();
  const byId = new Map(revisions.map(({ row, credential }) => [row.id, credential]));
  const disputed = new Set<string>();
  for (const item of items) {
    if (item.heads.length < 2) continue;
    disputed.add(item.item);
    conflicts.push({ ...item, choices: item.heads.map(id => byId.get(id)!) });
  }
  const confirmed = new Set<string>();
  const incoming = new Map<string, Cred>();
  for (const { row, credential } of revisions) {
    const revision = credentialRevisionKey(credential);
    if (!outstanding.has(row.id)) confirmed.add(revision);
    else if (!disputed.has(row.item)) incoming.set(revision, credential);
  }
  return { conflicts, merge(current: Cred[]) {
    const result = current.filter(cred => !confirmed.has(credentialRevisionKey(cred)));
    const present = new Set(result.map(credentialRevisionKey));
    for (const [revision, cred] of incoming) {
      if (!present.has(revision) && !confirmed.has(revision)) result.push(cred);
    }
    return result;
  } };
}

export async function resolveConflict(protocol: SyncProtocol, conflict: Conflict, index: number) {
  const choices = await Promise.all(conflict.heads.map(id => protocol.credential(id)));
  if (!choices[index]) throw new Error("Invalid selection");
  await protocol.save({ ...choices[index], timestamp: Math.max(Date.now(), ...choices.map(c => c.timestamp + 1)) }, conflict);
}
