import { expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { approve, generateSigningKey, pinPolicy, signer, signRecord, signRequest, unpack,
  verifyRecord, type Policy, type RequestBody, type Signer } from "../shared/signing";
import { cacheHandler } from "./http";
import { SQLiteCache } from "./sqlite";
import { encrypt, generateKey } from "../browser-extension/src/utils/encryption";

const newSigner = async () => signer(await generateSigningKey());
async function fixture() {
  const [owner, a, b] = await Promise.all([newSigner(), newSigner(), newSigner()]);
  const scope = { tenant: "fixture", vault: crypto.randomUUID(), epoch: 1 };
  const pin = { ...scope, owner: owner.publicKey, revision: 1 };
  const enrollment = await approve(owner, { ...pin, devices: [a.publicKey], publicRead: false, retained: [] });
  let policy = await pinPolicy(pin, enrollment);
  const db = new Database(":memory:");
  const store = new SQLiteCache(db);
  const dispatch = () => cacheHandler(store, "https://example.test", () => policy);
  const handle = dispatch();
  const key = await generateKey();
  const item = crypto.randomUUID();
  async function record(device: Signer, parents: string[] = []) {
    const id = crypto.randomUUID();
    const binding = JSON.stringify(["keyvault-sync", 1, scope.vault, scope.epoch, item, id, parents]);
    const { iv, ciphertext } = await encrypt(key, { binding, value: "synthetic" });
    return { id, signed: await signRecord(policy, device, JSON.stringify([binding, iv, ciphertext])) };
  }
  const append = (records: string[]): RequestBody => ({ ...scope, action: "append", records });
  const read: RequestBody = { ...scope, action: "read", after: null };
  async function request(body: RequestBody, device?: Signer, time?: number) {
    const proof = device && await signRequest(policy, device, body, time);
    return new Request("https://example.test/sync", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, proof }) });
  }
  async function change(changes: Partial<Pick<Policy, "publicRead" | "devices" | "retained">>) {
    const next = { ...policy, revision: policy.revision + 1, ...changes };
    policy = await pinPolicy(next, await approve(owner, next));
    return policy;
  }
  return { owner, a, b, policy, pin, enrollment, store, handle, dispatch, record, append, read, request, change,
    [Symbol.dispose]() { db.close(); } };
}

it("rejects an untrusted owner, a modified public-read setting and an obsolete policy", async () => {
  using t = await fixture();
  await expect(pinPolicy({ ...t.pin, owner: t.b.publicKey }, t.enrollment)).rejects.toThrow("Untrusted");
  const changed = structuredClone(t.enrollment);
  changed.policy.publicRead = true;
  await expect(pinPolicy(t.pin, changed)).rejects.toThrow("signature");
  await expect(pinPolicy({ ...t.pin, revision: 2 }, t.enrollment)).rejects.toThrow("Untrusted");
  await expect(approve(t.a, t.policy)).rejects.toThrow("owner");
});

it("keeps reads private by default and permits anonymous reads only after explicit opt-in", async () => {
  using t = await fixture();
  const { signed } = await t.record(t.a);
  expect((await t.handle(await t.request(t.append([signed]), t.a))).status).toBe(200);
  expect((await t.handle(await t.request(t.read))).status).toBe(401);
  expect((await t.handle(await t.request(t.read, t.b))).status).toBe(401);
  const current = await t.change({ publicRead: true });
  const page = await (await t.handle(await t.request(t.read))).json();
  expect(page.records).toEqual([signed]);
  expect((await verifyRecord(current, signed)).vault).toBe(t.pin.vault);
  expect((await t.handle(await t.request(t.append([signed])))).status).toBe(401);
  expect((await t.handle(await t.request(t.append([signed]), t.b))).status).toBe(401);
});

it("enrolls a second device and revokes it while retaining only approved historical signatures", async () => {
  using t = await fixture();
  const first = await t.record(t.b);
  const write = t.append([first.signed]);
  expect((await t.handle(await t.request(write, t.b))).status).toBe(401);
  await t.change({ devices: [t.a.publicKey, t.b.publicKey] });
  expect((await t.handle(await t.request(write, t.b))).status).toBe(200);
  const next = await t.record(t.b, [first.id]);
  const before = await t.request(t.append([next.signed]), t.b);
  const active = await t.change({ devices: [t.a.publicKey], retained: [unpack(first.signed).signature] });
  expect((await t.handle(before)).status).toBe(401);
  expect((await t.handle(await t.request(write, t.b))).status).toBe(401);
  expect((await verifyRecord(active, first.signed)).id).toBe(first.id);
  await expect(verifyRecord(active, next.signed)).rejects.toThrow("Untrusted");
  expect((await t.handle(await t.request(t.append([next.signed]), t.a))).status).toBe(401);
  expect(t.store.read(active, null).records).toEqual([first.signed]);
});

it("rejects expired, future, replayed and reordered requests while allowing a freshly signed retry", async () => {
  using t = await fixture();
  const one = await t.record(t.a);
  const two = await t.record(t.a, [one.id]);
  const body = t.append([one.signed, two.signed]);
  for (const offset of [-120000, 120000]) {
    expect((await t.handle(await t.request(body, t.a, Date.now() + offset))).status).toBe(401);
  }
  const original = await t.request(body, t.a);
  const swapped = await original.clone().json();
  swapped.records.reverse();
  expect((await t.handle(new Request(original.clone(), { body: JSON.stringify(swapped) }))).status).toBe(401);
  expect((await t.handle(original.clone())).status).toBe(200);
  expect((await t.handle(original.clone())).status).toBe(409);
  expect((await t.handle(await t.request(body, t.a))).status).toBe(200);
  expect((await t.dispatch()(original)).status).toBe(200);
  expect(t.store.read(t.policy, null).records).toHaveLength(2);
});

it("rejects ciphertext substitution even when the outer request is signed", async () => {
  using t = await fixture();
  const one = unpack((await t.record(t.a)).signed);
  const other = unpack((await t.record(t.a)).signed);
  const substituted = JSON.stringify([one.key, one.signature, other.wire]);
  await expect(verifyRecord(t.policy, substituted)).rejects.toThrow("signature");
  expect((await t.handle(await t.request(t.append([substituted]), t.a))).status).toBe(401);
  expect(t.store.read(t.policy, null).records).toEqual([]);
});
