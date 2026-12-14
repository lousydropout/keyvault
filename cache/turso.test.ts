import { afterEach, expect, it } from "bun:test";
import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TursoCache } from "./turso";
import { approve, generateSigningKey, pinPolicy, signer, signRecord, signRequest } from "../shared/signing";
import { cacheHandler } from "./http";
import { encrypt, generateKey } from "../browser-extension/src/utils/encryption";

const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "keyvault-libsql-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const db = createClient({ url: "file:" + join(dir, "staging.db") });
  cleanup.push(() => db.close());
  const store = new TursoCache(db, 1);
  await store.initialize();
  const owner = await signer(await generateSigningKey());
  const writer = await signer(await generateSigningKey());
  const pin = { tenant: "test", vault: crypto.randomUUID(), epoch: 1, owner: owner.publicKey, revision: 1 };
  const grant = await pinPolicy(pin, await approve(owner, { ...pin, publicRead: false,
    devices: [writer.publicKey], retained: [] }));
  const item = crypto.randomUUID();
  const key = await generateKey();
  async function operation(parents: string[] = [], id = crypto.randomUUID()) {
    const binding = JSON.stringify(["keyvault-sync", 1, grant.vault, grant.epoch, item, id, parents]);
    const { iv, ciphertext } = await encrypt(key, { binding, test: true });
    return { id, wire: await signRecord(grant, writer, JSON.stringify([binding, iv, ciphertext])) };
  }
  return { store, grant, operation, db, writer };
}

it("pages scoped history and treats exact retries as idempotent even after a later edit", async () => {
  const { store, grant, operation } = await setup();
  const a = await operation();
  const b = await operation([a.id]);
  expect(await store.append(grant, [a.wire, b.wire])).toBe("stored");
  expect(await store.append(grant, [a.wire])).toBe("stored");
  expect(await store.read(grant, null)).toEqual({ records: [a.wire], cursor: a.id, more: true });
  expect(await store.read(grant, a.id)).toEqual({ records: [b.wire], cursor: b.id, more: false });
  expect(await store.read(grant, b.id)).toEqual({ records: [], cursor: b.id, more: false });
  await expect(store.read({ ...grant, tenant: "other" }, b.id)).rejects.toThrow("cursor");
  await expect(store.append({ ...grant, epoch: 2 }, [a.wire])).rejects.toThrow("scope");
});

it("rejects stale heads, missing ancestors and ID reuse before merging both branches", async () => {
  const { store, grant, operation } = await setup();
  const a = await operation();
  const b = await operation([a.id]);
  const c = await operation([a.id]);
  const d = await operation([b.id, c.id]);
  await store.append(grant, [a.wire, b.wire]);
  expect(await store.append(grant, [c.wire])).toBe("conflict");
  expect(await store.append(grant, [d.wire])).toBe("conflict");
  const collision = await operation([a.id], b.id);
  await expect(store.append(grant, [collision.wire])).rejects.toThrow("collision");
  expect((await store.read(grant, b.id)).records).toEqual([]);
  expect(await store.append(grant, [c.wire, d.wire])).toBe("stored");
  expect((await store.read(grant, c.id)).records).toEqual([d.wire]);
});

it("rolls back a failed multi-row insert and allows a later retry", async () => {
  const { store, grant, operation, db } = await setup();
  const a = await operation();
  const b = await operation([a.id]);
  await db.execute(`CREATE TRIGGER fail_second BEFORE INSERT ON operations
    WHEN (SELECT COUNT(*) FROM operations) > 0 BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END`);
  await expect(store.append(grant, [a.wire, b.wire])).rejects.toThrow();
  expect((await store.read(grant, null)).records).toEqual([]);
  await db.execute("DROP TRIGGER fail_second");
  expect(await store.append(grant, [a.wire, b.wire])).toBe("stored");
});

it("does not acknowledge a provider failure or expose its error to the browser", async () => {
  const { grant, operation, writer } = await setup();
  const db = { async transaction() { throw new Error("provider details"); } } as unknown as Client;
  const handler = cacheHandler(new TursoCache(db), "https://example.test", () => grant);
  const body = { action: "append" as const, tenant: grant.tenant, vault: grant.vault, epoch: grant.epoch,
    records: [(await operation()).wire] };
  const response = await handler(new Request("https://example.test/sync", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, proof: await signRequest(grant, writer, body) }),
  }));
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("");
});
