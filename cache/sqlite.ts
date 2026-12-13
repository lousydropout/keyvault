import { Database } from "bun:sqlite";
import { parseEnvelope } from "../shared/wire";

export type Grant = { tenant: string; vault: string; epoch: number };
const conflict = Symbol("stale branch");
const namespace = (grant: Grant) => JSON.stringify([grant.tenant, grant.vault, grant.epoch]);

export class SQLiteCache {
  constructor(private db: Database, private pageSize = 32) {
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 32) throw new Error("Invalid page size");
    db.exec(`
      PRAGMA busy_timeout = 2500;
      CREATE TABLE IF NOT EXISTS operations (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL, item TEXT NOT NULL, id TEXT NOT NULL, wire TEXT NOT NULL,
        UNIQUE(scope, id)
      );
      CREATE INDEX IF NOT EXISTS by_item ON operations(scope, item, seq);
      CREATE INDEX IF NOT EXISTS by_scope ON operations(scope, seq);
    `);
  }

  append(grant: Grant, wires: string[]) {
    if (!Array.isArray(wires) || !wires.length || wires.length > 128) throw new Error("Invalid batch");
    const scope = namespace(grant);
    const rows = wires.map(wire => {
      if (typeof wire !== "string" || wire.length > 65536) throw new Error("Invalid record");
      return parseEnvelope(wire);
    });
    const tip = rows[rows.length - 1];
    if (new Set(rows.map(row => row.id)).size !== rows.length ||
        rows.some(row => row.vault !== grant.vault || row.epoch !== grant.epoch || row.item !== tip.item))
      throw new Error("Invalid scope or batch");
    const ancestors = new Set([tip.id]);
    for (const row of [...rows].reverse()) {
      if (ancestors.has(row.id)) row.parents.forEach(id => ancestors.add(id));
    }
    const known = this.db.query<{ wire: string; item: string }, [string, string]>(
      "SELECT wire, item FROM operations WHERE scope = ? AND id = ?");
    const head = this.db.query<{ id: string }, [string, string]>(
      "SELECT id FROM operations WHERE scope = ? AND item = ? ORDER BY seq DESC LIMIT 1");
    const insert = this.db.query("INSERT INTO operations(scope,item,id,wire) VALUES (?,?,?,?)");
    // The last inserted row is the tip. Acquire SQLite's write lock before
    // checking the old head, and roll back the whole branch on any failure.
    const commit = this.db.transaction(() => {
      const previous = head.get(scope, tip.item);
      let added = false;
      for (const [index, row] of rows.entries()) {
        const prior = known.get(scope, row.id);
        if (prior) {
          if (prior.wire !== wires[index]) throw new Error("Operation ID collision");
          if (added && row.id === tip.id) throw conflict;
          continue;
        }
        if (!ancestors.has(row.id) || row.parents.some(id => known.get(scope, id)?.item !== row.item))
          throw conflict;
        insert.run(scope, row.item, row.id, wires[index]);
        added = true;
      }
      if (added && previous && !ancestors.has(previous.id)) throw conflict;
    });
    try { commit.immediate(); }
    catch (error) {
      if (error === conflict) return "conflict";
      throw error;
    }
    return "stored";
  }

  read(grant: Grant, after: string | null) {
    const scope = namespace(grant);
    return this.db.transaction(() => {
      const start = after === null ? { seq: 0 } : this.db.query<{ seq: number }, [string, string]>(
        "SELECT seq FROM operations WHERE scope = ? AND id = ?").get(scope, after);
      if (!start) throw new Error("Unknown cursor");
      const rows = this.db.query<{ id: string; wire: string }, [string, number, number]>(
        "SELECT id, wire FROM operations WHERE scope = ? AND seq > ? ORDER BY seq LIMIT ?")
        .all(scope, start.seq, this.pageSize + 1);
      const page = rows.slice(0, this.pageSize);
      return { records: page.map(row => row.wire), cursor: page.at(-1)?.id ?? after, more: rows.length > page.length };
    })();
  }
}
