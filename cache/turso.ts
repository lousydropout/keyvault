import type { Client } from "@libsql/client/web";
import { InvalidRequest, additions, branch, namespace, schema, type Grant, type CacheStore } from "./branch";

export class TursoCache implements CacheStore {
  constructor(private db: Client, private pageSize = 32) {
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 32) throw new Error("Invalid page size");
  }

  async initialize() {
    await this.db.batch(schema, "write");
  }

  async append(grant: Grant, wires: string[]): Promise<"stored" | "conflict"> {
    const batch = branch(grant, wires);
    const { scope, rows, tip } = batch;
    const ids = [...new Set(rows.flatMap(row => [row.id, ...row.parents]))];
    // A write transaction serializes competing decisions at the primary.
    // Fetch all dependencies at once instead of one remote query per parent.
    const tx = await this.db.transaction("write");
    try {
      const [head, existing] = await tx.batch([
        { sql: "SELECT id FROM operations WHERE scope = ? AND item = ? ORDER BY seq DESC LIMIT 1",
          args: [scope, tip.item] },
        { sql: `SELECT id, item, wire FROM operations
                WHERE scope = ? AND id IN (SELECT value FROM json_each(?))`,
          args: [scope, JSON.stringify(ids)] },
      ]);
      const known = new Map(existing.rows.map(row => [String(row.id), { item: String(row.item), wire: String(row.wire) }]));
      const pending = additions(batch, head.rows[0]?.id as string | undefined, id => known.get(id));
      if (!pending) {
        await tx.rollback();
        return "conflict";
      }
      if (pending.length) await tx.batch(pending.map(row => ({
        sql: "INSERT INTO operations(scope,item,id,wire) VALUES (?,?,?,?)",
        args: [scope, row.item, row.id, row.wire],
      })));
      await tx.commit();
      return "stored";
    } finally {
      tx.close();
    }
  }

  async read(grant: Grant, after: string | null) {
    const scope = namespace(grant);
    // A missing cursor must be distinguishable from a valid empty page.
    const [anchor, result] = await this.db.batch([
      { sql: "SELECT 1 FROM operations WHERE scope = ? AND id = ?", args: [scope, after] },
      { sql: `SELECT id, wire FROM operations WHERE scope = ? AND seq >
              CASE WHEN ? IS NULL THEN 0 ELSE (SELECT seq FROM operations WHERE scope = ? AND id = ?) END
              ORDER BY seq LIMIT ?`, args: [scope, after, scope, after, this.pageSize + 1] },
    ], "read");
    if (after !== null && !anchor.rows.length) throw new InvalidRequest("Unknown cursor");
    const page = result.rows.slice(0, this.pageSize);
    return { records: page.map(row => String(row.wire)), cursor: page.length ? String(page.at(-1)!.id) : after,
      more: result.rows.length > page.length };
  }
}
