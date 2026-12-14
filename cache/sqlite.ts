import { Database } from "bun:sqlite";
import { InvalidRequest, additions, branch, namespace, schema, type Grant, type CacheStore } from "./branch";

export class SQLiteCache implements CacheStore {
  constructor(private db: Database, private pageSize = 32) {
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 32) throw new Error("Invalid page size");
    db.exec("PRAGMA busy_timeout = 2500");
    for (const statement of schema) db.exec(statement);
  }

  append(grant: Grant, wires: string[]) {
    const batch = branch(grant, wires);
    const { scope, tip } = batch;
    const known = this.db.query<{ wire: string; item: string }, [string, string]>(
      "SELECT wire, item FROM operations WHERE scope = ? AND id = ?");
    const head = this.db.query<{ id: string }, [string, string]>(
      "SELECT id FROM operations WHERE scope = ? AND item = ? ORDER BY seq DESC LIMIT 1");
    const insert = this.db.query("INSERT INTO operations(scope,item,id,wire) VALUES (?,?,?,?)");
    // The last inserted row is the tip. Acquire SQLite's write lock before
    // checking the old head, and roll back the whole branch on any failure.
    const commit = this.db.transaction(() => {
      const previous = head.get(scope, tip.item);
      const rows = additions(batch, previous?.id, id => known.get(scope, id));
      if (!rows) return "conflict" as const;
      for (const row of rows) insert.run(scope, row.item, row.id, row.wire);
      return "stored" as const;
    });
    return commit.immediate();
  }

  read(grant: Grant, after: string | null) {
    const scope = namespace(grant);
    return this.db.transaction(() => {
      const start = after === null ? { seq: 0 } : this.db.query<{ seq: number }, [string, string]>(
        "SELECT seq FROM operations WHERE scope = ? AND id = ?").get(scope, after);
      if (!start) throw new InvalidRequest("Unknown cursor");
      const rows = this.db.query<{ id: string; wire: string }, [string, number, number]>(
        "SELECT id, wire FROM operations WHERE scope = ? AND seq > ? ORDER BY seq LIMIT ?")
        .all(scope, start.seq, this.pageSize + 1);
      const page = rows.slice(0, this.pageSize);
      return { records: page.map(row => row.wire), cursor: page.at(-1)?.id ?? after, more: rows.length > page.length };
    })();
  }
}
