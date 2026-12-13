import { afterEach, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cacheHandler } from "./http";
import { SQLiteCache } from "./sqlite";
import { httpCache } from "../browser-extension/src/sync/httpCache";
import { SyncProtocol, emptyJournal, serialize, type Journal } from "../browser-extension/src/sync/protocol";
import { generateKey } from "../browser-extension/src/utils/encryption";
import { basePasswordCred } from "../browser-extension/src/utils/credentials";

const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });
const cred = { ...basePasswordCred, id: 42, url: "https://synthetic.example", password: "synthetic-secret" };
async function setup() {
  const path = mkdtempSync(join(tmpdir(), "kv-cache-"));
  cleanup.push(() => rmSync(path, { recursive: true, force: true }));
  const open = () => {
    const db = new Database(join(path, "cache.sqlite"));
    cleanup.push(() => db.close());
    return db;
  };
  const db = open();
  const scope = { vault: crypto.randomUUID(), epoch: 1 };
  const grant = { ...scope, tenant: "first" };
  const cache = new SQLiteCache(db, 1);
  const handler = cacheHandler(cache, "https://example.test", token =>
    token === "first" || token === "second" ? { ...grant, tenant: token } : null);
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handler, maxRequestBodySize: 1024 * 1024 });
  cleanup.push(() => server.stop(true));
  const endpoint = new URL("/sync", server.url).href;
  const client = (token = "first") => httpCache(endpoint, async () => token);
  const key = await generateKey();
  const device = () => {
    let journal = emptyJournal(scope);
    return new SyncProtocol(scope, key, { async update<T>(fn: (state: Journal) => T) {
      const next = structuredClone(journal);
      const result = fn(next);
      journal = next;
      return result;
    } });
  };
  return { db, open, scope, grant, endpoint, cache, client, a: device(), b: device() };
}

it("scopes access by token, vault, epoch and origin, including cursors", async () => {
  const { a, scope, client, endpoint } = await setup();
  const row = await a.save(cred);
  await a.push(client(), row.item);
  expect((await client("second").read(scope, null)).records).toHaveLength(0);
  await expect(client("second").read(scope, row.id)).rejects.toThrow("400");
  await expect(client("bad").read(scope, null)).rejects.toThrow("401");
  await expect(client().read({ ...scope, epoch: 2 }, null)).rejects.toThrow("403");
  await expect(client().append({ ...scope, vault: crypto.randomUUID() }, [row])).rejects.toThrow("403");
  expect((await fetch(endpoint, { method: "OPTIONS", headers: { Origin: "https://wrong.test" } })).status).toBe(403);
  expect(() => httpCache("http://example.test/sync", async () => "bad")).toThrow("HTTPS");
});

it("durably stores encrypted revisions once, pages across restart and leaves publication pending", async () => {
  const { a, b, open, db, grant, scope, client } = await setup();
  const first = await a.save(cred);
  const second = await a.save({ ...cred, password: "new" }, (await a.status()).items[0]);
  await a.push(client(), first.item);
  expect(await client().append(scope, [first, second])).toBe("stored");
  const rows = db.query("SELECT * FROM operations").all();
  expect(rows).toHaveLength(2);
  expect(JSON.stringify(rows)).not.toContain(cred.password);
  expect(JSON.stringify(rows)).not.toContain(cred.url);
  db.close();
  const restarted = new SQLiteCache(open(), 1);
  expect(restarted.read(grant, null)).toMatchObject({ more: true, cursor: first.id });
  expect(restarted.read(grant, first.id).records).toEqual([serialize(second)]);
  expect((await a.status()).pending).toEqual([first.id, second.id]);
  expect((await b.status()).items).toHaveLength(0);
});

it("serializes competing updates, retains both branches and converges after resolution", async () => {
  const { a, b, client } = await setup();
  const first = await a.save(cred);
  await a.push(client(), first.item);
  await b.pull(client());
  const base = (await a.status()).items[0];
  const left = await a.save({ ...cred, password: "left" }, base);
  const right = await b.save({ ...cred, password: "right" }, base);
  const result = await Promise.all([a.push(client(), first.item), b.push(client(), first.item)]);
  expect([...result].sort()).toEqual(["conflict", "stored"]);
  const [winner, loser] = result[0] === "stored" ? [a, b] : [b, a];
  const conflict = (await loser.status()).items[0];
  expect(new Set(conflict.heads)).toEqual(new Set([left.id, right.id]));
  const resolved = await loser.save({ ...cred, password: "resolved" }, conflict);
  await loser.push(client(), first.item);
  await winner.pull(client());
  expect((await winner.status()).items[0].heads).toEqual([resolved.id]);
  expect(await winner.credential(resolved.id)).toMatchObject({ password: "resolved" });
});

it("rolls back partial branches and rejects ID reuse and substituted cache data", async () => {
  const { a, b, db, scope, client } = await setup();
  const row = await a.save(cred);
  const child = await a.save(cred, (await a.status()).items[0]);
  expect(await client().append(scope, [row, { ...child, parents: [row.id, crypto.randomUUID()] }])).toBe("conflict");
  expect((await client().read(scope, null)).records).toEqual([]);
  await a.push(client(), row.item);
  const altered = { ...row, ciphertext: child.ciphertext };
  await expect(client().append(scope, [altered])).rejects.toThrow("400");
  db.query("UPDATE operations SET wire = ? WHERE id = ?").run(serialize(altered), row.id);
  await expect(b.pull(client())).rejects.toThrow();
  expect((await b.status()).items).toEqual([]);
  db.query("UPDATE operations SET wire = ? WHERE id = ?").run(serialize(row), row.id);
  await b.pull(client());
  expect(await b.credential(row.id)).toEqual(cred);
});
