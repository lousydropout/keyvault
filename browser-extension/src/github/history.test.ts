import { expect, it } from "bun:test";
import { basePasswordCred, deletePasswordCred, encryptEntries, updatePasswordCred } from "../utils/credentials";
import { createVaultBackup, openVaultKeys } from "../sync/vaultKeys";
import { createPasskey, parsePasskeyRequest } from "../utils/passkeys";
import { parseOtp } from "../utils/otp";
import { type Api, checkName, GitHubError, sameRepository } from "./api";
import { checkpoint, initialize, openHistory, readLegacy, sealHistory, synchronize } from "./history";

const repo = { owner: "demo", name: "vault", branch: "main", id: 174 };
const first = { ...basePasswordCred, id: 12, timestamp: 1, username: "alice", password: "example", url: "example.test" };
const second = { ...first, id: 13, username: "bob" };
const keys = async () => openVaultKeys(await createVaultBackup());

function server() {
  const stored = { text: "", sha: "" };
  let writes = 0;
  const api: Api = {
    async verify() {}, async account() { return repo.owner; }, async inspect() { return repo; },
    async create() { return repo; }, async legacy() { return []; },
    async read() { return { ...stored }; },
    async write(_repo, text, sha) {
      if (sha !== (stored.sha || undefined)) throw new Error("stale");
      stored.text = text;
      stored.sha = String(++writes);
      return stored.sha;
    },
  };
  return { api, stored, writes: () => writes };
}

it("round trips a passkey, HOTP counter and deletion and rejects tampering, substitution and wrong keys", async () => {
  const request = parsePasskeyRequest({
    kind: "create", rpId: "example.test", ids: [], challenge: Buffer.alloc(32, 1).toString("base64url"),
    es256: true, userHandle: "AQI", username: "alice", credProps: true,
  }, "https://example.test");
  if (request.kind !== "create") throw new Error();
  const { passkey } = await createPasskey(request);
  const backup = await createVaultBackup();
  const key = await openVaultKeys(backup);
  const otp = parseOtp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "hotp", "41");
  const rows = [{...first, otp, passkeys: [passkey]}, second, deletePasswordCred(second)];
  const text = await sealHistory(repo, key, rows);
  for (const secret of [first.password, passkey.privateKey, otp.secret, backup.secret]) expect(text).not.toContain(secret);
  expect(await openHistory(repo, await openVaultKeys(backup), text)).toEqual(rows);
  await expect(openHistory(repo, await keys(), text)).rejects.toThrow("verify");
  await expect(openHistory({...repo,id:175}, key, text)).rejects.toThrow("verify");
  const file = JSON.parse(text);
  for (const field of ["signature","ciphertext","iv","format"]) {
    const corrupt = JSON.stringify({...file, [field]: file[field].slice(1)});
    await expect(openHistory(repo, key, corrupt)).rejects.toThrow("verify");
  }
});

it("merges distinct edits without duplicating retries and checks both histories against the verified prefix", async () => {
  const k = await keys(), {api,writes,stored} = server();
  const initial = await initialize(api,repo,k,[first]);
  const old = stored.text;
  const update = updatePasswordCred(first,{username:"change"});
  await synchronize(api,repo,k,[first,update],initial.point);
  const merged = await synchronize(api,repo,k,[first,second],initial.point);
  if ("conflicts" in merged) throw new Error();
  expect(merged.rows).toEqual([first,update,second]);
  expect(writes()).toBe(3);
  expect(await synchronize(api,repo,k,[first,second],initial.point)).toEqual(merged);
  expect(writes()).toBe(3);
  await expect(synchronize(api,repo,k,[first],merged.point)).rejects.toThrow("rewritten");
  stored.text = old;
  await expect(synchronize(api,repo,k,merged.rows,merged.point)).rejects.toThrow("rewritten");
  stored.text = await sealHistory(repo,k,[first,second,update]);
  await expect(synchronize(api,repo,k,merged.rows,merged.point)).rejects.toThrow("rewritten");
  expect(writes()).toBe(3);
});

it("invalidates a conflict decision if the other browser edits again", async () => {
  const k = await keys(), {api,writes} = server();
  const base = await initialize(api,repo,k,[first]);
  const incoming = updatePasswordCred(first,{password:"other"});
  const local = [first,deletePasswordCred(first)];
  const next = await synchronize(api,repo,k,[first,incoming],base.point);
  const review = await synchronize(api,repo,k,local,base.point);
  if ("conflicts" in next || !("conflicts" in review)) throw new Error();
  const decision = {version:review.version,keep:{"0/12":"local" as const}};
  await synchronize(api,repo,k,[...next.rows,second],next.point);
  const stale = await synchronize(api,repo,k,local,base.point,decision);
  if (!("conflicts" in stale)) throw new Error();
  expect(stale.version).not.toBe(review.version);
  expect(writes()).toBe(3);
  const resolved = await synchronize(api,repo,k,local,base.point,{...decision,version:stale.version});
  if ("conflicts" in resolved) throw new Error();
  expect(resolved.rows.at(-1)).toMatchObject({id:12,isDeleted:true});
  expect(resolved.rows).toContainEqual(incoming);
});

it("can retry an interrupted upload and refuses a stale blob SHA or an unconfirmed write", async () => {
  const k = await keys(), {api,writes} = server();
  const base = await initialize(api,repo,k,[]);
  await expect(initialize(api,repo,k,[first])).rejects.toThrow("stale");
  const read = api.read;
  let reads=0;
  api.read = async repo => ++reads === 2 ? {sha:"wrong",text:"wrong"} : read(repo);
  await expect(synchronize(api,repo,k,[first],base.point)).rejects.toThrow("confirmed");
  expect(await synchronize(api,repo,k,[first],base.point)).toEqual({rows:[first],point:await checkpoint([first])});
  expect(writes()).toBe(2);
});

it("opens legacy encrypted bundles once and fails the entire import on a corrupted file", async () => {
  const k = await keys(), {api} = server();
  const entry = await encryptEntries(k.key,[first,second]);
  const wire = entry.iv + entry.ciphertext;
  api.legacy = async () => [wire,wire];
  expect(await readLegacy(api,repo,k)).toEqual([first,second]);
  api.legacy = async () => [wire,"invalid"];
  await expect(readLegacy(api,repo,k)).rejects.toThrow("failed verification");
});

it("rejects repository path tricks and unexpected identity and branch changes", () => {
  for (const name of ["", "..", "a/b", "a%2fb", "a#b", "owner?token=foo"]) expect(() => checkName(name)).toThrow();
  expect(() => sameRepository(repo,{...repo,id:2})).toThrow();
  expect(() => sameRepository(repo,{...repo,branch:"elsewhere"})).toThrow();
});

it("recovers an interrupted create only after verifying the exact signed history", async () => {
  const k = await keys(), { api, writes } = server();
  const saved = await initialize(api, repo, k, [first]);
  const conflict = new GitHubError("file already exists", 422);
  api.write = async () => { throw conflict; };
  expect(await initialize(api, repo, k, [first])).toEqual(saved);
  await expect(initialize(api, repo, k, [second])).rejects.toBe(conflict);
  await expect(initialize(api, repo, await keys(), [first])).rejects.toBe(conflict);
  api.verify = async () => { throw new Error("Repository changed"); };
  await expect(initialize(api, repo, k, [first])).rejects.toBe(conflict);
  expect(writes()).toBe(1);
});

it("never resolves only part of a batch of conflicting edits", async () => {
  const k = await keys(), { api, writes } = server();
  const base = await initialize(api, repo, k, [first, second]);
  const remote = [updatePasswordCred(first, { username: "remote" }), deletePasswordCred(second)];
  const local = [deletePasswordCred(first), updatePasswordCred(second, { username: "local" })];
  await synchronize(api, repo, k, [...base.rows, ...remote], base.point);
  const pending = [...base.rows, ...local];
  const review = await synchronize(api, repo, k, pending, base.point);
  if (!("conflicts" in review)) throw new Error("Expected two conflicts");
  expect(review.conflicts.map(c => c.id)).toEqual(["0/12", "0/13"]);
  const { version } = review;
  expect(await synchronize(api, repo, k, pending, base.point, { version, keep: { "0/12": "remote" } })).toEqual(review);
  expect(writes()).toBe(2);
  const resolved = await synchronize(api, repo, k, pending, base.point, {
    version, keep: { "0/12": "remote", "0/13": "local" },
  });
  if ("conflicts" in resolved) throw new Error("Expected both decisions to apply");
  expect(resolved.rows.slice(-2)).toMatchObject([
    { id: 12, username: "remote" }, { id: 13, username: "local" },
  ]);
  expect(writes()).toBe(3);
});
