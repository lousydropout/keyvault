import { expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { approve, pinPolicy, signerFromSeed, signRecord, signRequest, unpack,
  verifyRecord, type Policy, type RequestBody, type Signer } from "../shared/signing";
import { cacheHandler } from "./http";
import { SQLiteCache } from "./sqlite";
import { encrypt, generateKey } from "../browser-extension/src/utils/encryption";

const newSigner = async () => signerFromSeed(crypto.getRandomValues(new Uint8Array(32)).buffer, () => true);
async function fixture() {
  const [a, b] = await Promise.all([newSigner(), newSigner()]);
  const scope = { tenant: "fixture", vault: crypto.randomUUID(), epoch: 1 };
  const pin = { ...scope, publicKey: a.publicKey, revision: 1 };
  const authorization = await approve(a, { ...pin, publicRead: false });
  let policy = await pinPolicy(pin, authorization);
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
  async function change(changes: Pick<Policy, "publicRead">) {
    const next = { ...policy, revision: policy.revision + 1, ...changes };
    policy = await pinPolicy(next, await approve(a, next));
    return policy;
  }
  return { a, b, policy, pin, authorization, store, handle, dispatch, record, append, read, request, change,
    [Symbol.dispose]() { db.close(); } };
}

it("rejects a different vault key, a modified public-read setting and an obsolete policy", async () => {
  using t = await fixture();
  await expect(pinPolicy({ ...t.pin, publicKey: t.b.publicKey }, t.authorization)).rejects.toThrow("Untrusted");
  const changed = structuredClone(t.authorization);
  changed.policy.publicRead = true;
  await expect(pinPolicy(t.pin, changed)).rejects.toThrow("signature");
  await expect(pinPolicy({ ...t.pin, revision: 2 }, t.authorization)).rejects.toThrow("Untrusted");
  await expect(approve(t.b, t.policy)).rejects.toThrow("vault key");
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

it("rejects records signed by another vault even inside a valid request", async () => {
  using t = await fixture();
  const wrong = await t.record(t.b);
  await expect(verifyRecord(t.policy, wrong.signed)).rejects.toThrow("Untrusted");
  expect((await t.handle(await t.request(t.append([wrong.signed]), t.a))).status).toBe(401);
  expect(t.store.read(t.policy, null).records).toEqual([]);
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
