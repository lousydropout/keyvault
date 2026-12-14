import { unpack } from "../shared/signing";
import { parseEnvelope } from "../shared/wire";

export class InvalidRequest extends Error {}

export type Grant = { tenant: string; vault: string; epoch: number };
type Page = { records: string[]; cursor: string | null; more: boolean };
type Result = "conflict" | "stored";
export interface CacheStore {
  append(grant: Grant, wires: string[]): Result | Promise<Result>;
  read(grant: Grant, after: string | null): Page | Promise<Page>;
}

export const namespace = (grant: Grant) => JSON.stringify(["vault-signed-v2", grant.tenant, grant.vault, grant.epoch]);
export const schema = [
  `CREATE TABLE IF NOT EXISTS operations (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL, item TEXT NOT NULL, id TEXT NOT NULL, wire TEXT NOT NULL,
    UNIQUE(scope, id)
  )`,
  "CREATE INDEX IF NOT EXISTS by_item ON operations(scope, item, seq)",
  "CREATE INDEX IF NOT EXISTS by_scope ON operations(scope, seq)",
];

export function branch(grant: Grant, wires: string[]) {
  if (!Array.isArray(wires) || !wires.length || wires.length > 128) throw new InvalidRequest("Invalid batch");
  const rows = wires.map(wire => {
    if (typeof wire !== "string" || wire.length > 131072) throw new InvalidRequest("Invalid record");
    let envelope;
    try { envelope = parseEnvelope(unpack(wire).wire); }
    catch { throw new InvalidRequest("Invalid envelope"); }
    const { id, item, parents, vault, epoch } = envelope;
    if (vault !== grant.vault || epoch !== grant.epoch) throw new InvalidRequest("Invalid scope");
    return { id, item, parents, wire };
  });
  const tip = rows[rows.length - 1];
  if (new Set(rows.map(row => row.id)).size !== rows.length || rows.some(row => row.item !== tip.item))
    throw new InvalidRequest("Invalid batch");
  const ancestors = new Set([tip.id]);
  for (const row of [...rows].reverse()) {
    if (ancestors.has(row.id)) row.parents.forEach(id => ancestors.add(id));
  }
  return { scope: namespace(grant), rows, tip, ancestors };
}

// Both providers call this while holding the write transaction. Validate the
// entire branch before inserting any rows. Exact retries remain idempotent.
export function additions(batch: ReturnType<typeof branch>, head: string | undefined,
  lookup: (id: string) => { item: string; wire: string } | null | undefined) {
  const { rows, tip, ancestors } = batch;
  const pending = new Map<string, typeof tip>();
  for (const row of rows) {
    const prior = lookup(row.id);
    if (prior) {
      if (unpack(prior.wire).wire !== unpack(row.wire).wire) throw new InvalidRequest("Operation ID collision");
      if (pending.size && row.id === tip.id) return null;
      continue;
    }
    if (!ancestors.has(row.id) || row.parents.some(id => (pending.get(id) ?? lookup(id))?.item !== row.item))
      return null;
    pending.set(row.id, row);
  }
  if (pending.size && head && !ancestors.has(head)) return null;
  return [...pending.values()];
}
