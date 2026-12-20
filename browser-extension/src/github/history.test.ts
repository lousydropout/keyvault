import { githubFixture } from "./__tests__/githubFixture";
import { expect, it } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import {
  type Cred, basePasswordCred, deletePasswordCred, encryptEntries,
  flattenCredsByUrl, getCredsByUrl, isPasswordAdditionCred, updatePasswordCred,
} from "../utils/credentials";
import { createVaultBackup, openVaultKeys } from "../sync/vaultKeys";
import { createPasskey, parsePasskeyRequest } from "../utils/passkeys";
import { readHistory } from "../sync/migration";
import { decrypt, encrypt } from "../utils/encryption";
import { advanceHotp, parseOtp } from "../utils/otp";
import { vaultFile, snapshotFile, checkName, sameRepository } from "./api";
import { compactHistory, currentRows, verifiedReceipt, factorWarnings, checkpoint, initialize, openHistory, restore, readLegacy, sealHistory, synchronize } from "./history";

const repo = { owner: "demo", name: "vault", branch: "main", id: 174 };
const first = { ...basePasswordCred, id: 12, timestamp: 1, username: "alice", password: "example", url: "example.test" };
const second = { ...first, id: 13, username: "bob" };
const keys = async () => openVaultKeys(await createVaultBackup());

const server = () => githubFixture(repo);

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
  const { api, files } = server();
  await initialize(api, repo, key, rows);
  expect((await restore(api, repo, await openVaultKeys(backup))).rows).toEqual(rows);
  for (const secret of [first.password, passkey.privateKey, otp.secret, backup.secret])
    expect([...files.values()].join("")).not.toContain(secret);
  await expect(restore(api, { ...repo, branch: "other" }, key)).rejects.toThrow("verify");
  await expect(restore(api, { ...repo, id: 175 }, key)).rejects.toThrow("verify");
  await expect(restore(api, repo, await keys())).rejects.toThrow("verify");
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
  const k = await keys(), {api,writes,files} = server();
  const initial = await initialize(api,repo,k,[first]);
  const old = new Map(files);
  const update = updatePasswordCred(first,{username:"change"});
  await synchronize(api,repo,k,[first,update],initial.point);
  const merged = await synchronize(api,repo,k,[first,second],initial.point);
  if ("conflicts" in merged) throw new Error();
  expect(merged.rows).toEqual([first,update,second]);
  expect(writes()).toBe(3);
  expect(await synchronize(api,repo,k,[first,second],initial.point)).toEqual(merged);
  expect(writes()).toBe(3);
  await expect(synchronize(api,repo,k,[first],merged.point)).rejects.toThrow("rewritten");
  files.clear();
  for (const [name, text] of old) files.set(name, text);
  await expect(synchronize(api,repo,k,merged.rows,merged.point)).rejects.toThrow("rewritten");
  files.clear();
  files.set(snapshotFile, await sealHistory(repo,k,[first,second,update]));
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
  await expect(initialize(api,repo,k,[first])).rejects.toThrow("already exists");
  const read = api.read;
  let reads=0;
  api.read = async (...args) => ++reads === 2 ? {sha:"wrong",text:"wrong"} : read(...args);
  await expect(synchronize(api,repo,k,[first],base.point)).rejects.toThrow("confirmed");
  expect((await synchronize(api,repo,k,[first],base.point))).toMatchObject({ rows: [first] });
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

it("preserves the chain tie-breaker when the winning edit also appeared in an earlier wallet backup", async () => {
  const k = await keys(), { api } = server();
  const winner = { ...first, username: "later-on-chain" };
  const wires = await Promise.all([winner, first, winner].map(async row => {
    const entry = await encryptEntries(k.key, [row]);
    return entry.iv + entry.ciphertext;
  }));
  api.legacy = async () => wires;
  const rows = await readLegacy(api, repo, k);
  expect(rows).toHaveLength(2);
  expect(flattenCredsByUrl(getCredsByUrl(rows))).toEqual([winner]);
});

it("rejects repository path tricks and unexpected identity and branch changes", () => {
  for (const name of ["", "..", "a/b", "a%2fb", "a#b", "owner?token=foo"]) expect(() => checkName(name)).toThrow();
  expect(() => sameRepository(repo,{...repo,id:2})).toThrow();
  expect(() => sameRepository(repo,{...repo,branch:"elsewhere"})).toThrow();
});

it("recovers an interrupted create only after verifying the exact signed history", async () => {
  const k = await keys(), { api, writes } = server();
  const saved = await initialize(api, repo, k, [first]);
  expect(await initialize(api, repo, k, [first])).toEqual(saved);
  await expect(initialize(api, repo, k, [second])).rejects.toThrow("already exists");
  await expect(initialize(api, repo, await keys(), [first])).rejects.toThrow("verify");
  api.verify = async () => { throw new Error("Repository changed"); };
  await expect(initialize(api, repo, k, [first])).rejects.toThrow("Repository changed");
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

it("appends only new batches and reuses verified local rows while the file is unchanged", async () => {
  const k = await keys(), { api, files, reads, writes } = server();
  const base = await initialize(api, repo, k, [first]);
  const original = files.get("keyvault-entries/1.enc");
  reads.length = 0;
  const next = await synchronize(api, repo, k, [first, second], base.point);
  if ("conflicts" in next) throw new Error();
  expect(reads).toEqual([vaultFile, vaultFile, "keyvault-entries/2.enc"]);
  expect(files.get("keyvault-entries/1.enc")).toBe(original);
  reads.length = 0;
  expect(await synchronize(api, repo, k, next.rows, next.point)).toEqual(next);
  expect(reads).toEqual([vaultFile]);
  expect(writes()).toBe(2);
});

it("restores the same history after bulk and individual deletions across a five-entry checkpoint", async () => {
  const k = await keys();
  const bulk = server(), individual = server();
  const logins = Array.from({ length: 7 }, (_, i) => ({ ...first, id: i + 1, username: "user" + i }));
  const removals = [0, 2, 3, 5, 6].map(i => deletePasswordCred(logins[i]));
  const base = await initialize(bulk.api, repo, k, logins);
  let state = await initialize(individual.api, repo, k, logins);
  const original = individual.files.get("keyvault-entries/1.enc");
  const expected = [...logins, ...removals];
  await synchronize(bulk.api, repo, k, expected, base.point);
  for (const deletion of removals) {
    const result = await synchronize(individual.api, repo, k, [...state.rows, deletion], state.point);
    if ("conflicts" in result) throw new Error("Unexpected conflict");
    state = result;
  }
  expect(individual.files.get("keyvault-entries/1.enc")).toBe(original);
  expect(individual.files.has("keyvault-entries/1-5.group.enc")).toBe(true);
  for (const { api } of [bulk, individual]) {
    const { rows } = await restore(api, repo, k);
    expect(rows).toEqual(expected);
    expect(flattenCredsByUrl(getCredsByUrl(rows)).filter(isPasswordAdditionCred)).toEqual([logins[1], logins[4]]);
  }
});

it("packs immutable ranges of five and twenty-five and catches up from an offline edit", async () => {
  const k = await keys(), { api, files, reads } = server();
  const base = await initialize(api, repo, k, [first]);
  let state = base;
  const chunks: string[] = [];
  for (let i = 2; i <= 25; i++) {
    const result = await synchronize(api, repo, k, [...state.rows, { ...first, id: i + 100 }], state.point);
    if ("conflicts" in result) throw new Error();
    state = result;
    if (i === 4) for (let j = 1; j <= 4; j++) chunks.push(files.get("keyvault-entries/" + j + ".enc")!);
    if (i === 5) {
      expect(files.size).toBe(7);
      expect(files.get("keyvault-entries/1-5.group.enc")!.split("\n").slice(0, 4)).toEqual(chunks);
    }
  }
  expect(files.size).toBe(27);
  const originals = Array.from({ length: 25 }, (_, i) => files.get("keyvault-entries/" + (i + 1) + ".enc")!);
  const group = "keyvault-entries/1-25.group.enc";
  expect(originals.slice(0, 4)).toEqual(chunks);
  expect(files.get(group)).toBe(originals.join("\n"));
  expect((await readHistory(k.key, k.scope, originals, [])).legacy.map(item => item.credential)).toEqual(state.rows);
  reads.length = 0;
  expect(await restore(api, repo, k)).toEqual(state);
  expect(reads).toEqual([vaultFile, group]);
  const pending = deletePasswordCred(first);
  const result = await synchronize(api, repo, k, [first, pending], base.point);
  expect(result).toMatchObject({ rows: [...state.rows, pending] });
  expect(files.has("keyvault-entries/26.enc")).toBe(true);
  if ("conflicts" in result) throw new Error();
  expect(await restore(api, repo, k)).toEqual(result);
});

it("stops on missing, extra and substituted parts even with a previously verified cache", async () => {
  const k = await keys(), { api, files, writes } = server();
  const base = await initialize(api, repo, k, [first]);
  const path = "keyvault-entries/1.enc", text = files.get(path)!;
  const check = () => synchronize(api, repo, k, [first, second], base.point);
  files.delete(path);
  await expect(check()).rejects.toThrow("verify");
  files.set(path, text.slice(1) + "X");
  await expect(check()).rejects.toThrow("verify");
  files.set(path, text);
  files.set("keyvault-entries/2.enc", text);
  await expect(check()).rejects.toThrow("verify");
  expect(writes()).toBe(1);
});

it("upgrades on first sync and includes pending edits from both browsers", async () => {
  const k = await keys(), { api, files, writes } = server();
  files.set(snapshotFile, await sealHistory(repo, k, [first]));
  const old = await restore(api, repo, k);
  expect(old.point).toEqual(await checkpoint([first]));
  const pending = [first, second];
  expect(writes()).toBe(0);
  const upgraded = await synchronize(api, repo, k, pending, old.point);
  expect(files.has(snapshotFile)).toBe(false);
  expect(writes()).toBe(1);
  if ("conflicts" in upgraded) throw new Error();
  expect(await restore(api, repo, k)).toEqual(upgraded);
  const offline = { ...second, id: 99 };
  const other = await synchronize(api, repo, k, [first, offline], old.point);
  expect(other).toMatchObject({ rows: [first, second, offline] });
  if ("conflicts" in other) throw new Error();
  expect(await restore(api, repo, k)).toEqual(other);
});

it("splits large imports by size and count and refuses to silently drop unknown fields", async () => {
  const k = await keys(), { api, files, writes } = server();
  const rows = Array.from({ length: 51 }, (_, i) => ({ ...first, id: i + 1, description: "a".repeat(4800) }));
  await initialize(api, repo, k, rows);
  expect(files.size).toBe(4);
  for (const text of files.values()) expect(text.length).toBeLessThan(256 * 1024);
  expect((await restore(api, repo, k)).rows).toEqual(rows);
  const snapshot = server();
  const extended = { ...first, futureSetting: "keep me" };
  await expect(initialize(snapshot.api, repo, k, [extended])).rejects.toThrow();
  expect(snapshot.writes()).toBe(0);
  expect(writes()).toBe(1);
});

it("resumes setup in a truly empty repo after losing the bootstrap response", async () => {
  const k = await keys(), { api, files } = server();
  const head = api.head;
  api.head = async repo => files.size ? head(repo) : null;
  api.write = async (_repo, text) => {
    files.set(vaultFile, text);
    throw new Error("offline");
  };
  await expect(initialize(api, repo, k, [first])).rejects.toThrow("offline");
  await expect(restore(api, repo, k)).rejects.toThrow("verify");
  await initialize(api, repo, k, [first]);
  expect((await restore(api, repo, k)).rows).toEqual([first]);
});

it("migrates an unchanged snapshot once when a second browser races the first", async () => {
  const k = await keys(), { api, files, writes } = server();
  files.set(snapshotFile, await sealHistory(repo, k, [first]));
  const { rows, point } = await restore(api, repo, k);
  const publish = api.publish;
  // Let the other browser publish after this one has already read the old tip.
  api.publish = async (...args) => {
    api.publish = publish;
    await synchronize(api, repo, k, rows, point);
    return publish(...args);
  };
  await expect(synchronize(api, repo, k, rows, point)).rejects.toThrow("stale");
  const retry = await synchronize(api, repo, k, rows, point);
  expect(retry).toEqual(await restore(api, repo, k));
  expect(retry).toMatchObject({ rows, point: { count: 1 } });
  expect(files.has(snapshotFile)).toBe(false);
  expect(writes()).toBe(1);
});

it("keeps the original snapshot intact until conflicting edits are resolved", async () => {
  const k = await keys(), { api, files, writes } = server();
  const point = await checkpoint([first]);
  const local = [first, deletePasswordCred(first)];
  const remote = updatePasswordCred(first, { username: "elsewhere" });
  const original = await sealHistory(repo, k, [first, remote]);
  files.set(snapshotFile, original);
  const review = await synchronize(api, repo, k, local, point);
  if (!("conflicts" in review)) throw new Error("Expected conflict");
  expect(files.get(snapshotFile)).toBe(original);
  expect(writes()).toBe(0);
  const result = await synchronize(api, repo, k, local, point, {
    version: review.version, keep: { [review.conflicts[0].id]: "local" },
  });
  if ("conflicts" in result) throw new Error("Expected migration");
  expect(result.rows.slice(0, 3)).toEqual([first, remote, local[1]]);
  expect(result.rows.at(-1)).toMatchObject({ isDeleted: true });
  expect(writes()).toBe(1);
});

it("refuses to migrate an invalid signature or a rewritten snapshot", async () => {
  const k = await keys(), { api, files, writes } = server();
  const point = await checkpoint([first]);
  files.set(snapshotFile, await sealHistory(repo, await keys(), [first]));
  await expect(synchronize(api, repo, k, [first], point)).rejects.toThrow("verify");
  files.set(snapshotFile, await sealHistory(repo, k, [second]));
  await expect(synchronize(api, repo, k, [first], point)).rejects.toThrow("rewritten");
  expect(writes()).toBe(0);
});

async function registerPasskey() {
  const request = parsePasskeyRequest({
    kind: "create", rpId: "example.test", ids: [], challenge: Buffer.alloc(32, 1).toString("base64url"),
    es256: true, userHandle: "AQI", username: first.username,
  }, "https://example.test");
  if (request.kind !== "create") throw new Error("Expected registration");
  return (await createPasskey(request)).passkey;
}

async function authenticatorHistory() {
  const { createKeypairCred } = await import("../utils/credentials");
  const [a, b] = await Promise.all([registerPasskey(), registerPasskey()]);
  const otp = parseOtp("otpauth://hotp/A?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&counter=9007199254740993");
  if (otp.type !== "hotp") throw new Error("Expected HOTP");
  const login = { ...first, id: 1, passkeys: [a, b], otp };
  const clock = parseOtp("otpauth://totp/B?secret=GEZDGNBVGY3TQOJQ&algorithm=SHA512&digits=7&period=45");
  if (clock.type !== "totp") throw new Error("Expected TOTP");
  const timed = { ...second, id: 2, otp: clock };
  const retired = { ...first, id: 3, username: "retired", otp: clock };
  const pair = await createKeypairCred({ keyId: "old", publicKey: "old-public", privateKey: "old-private" });
  const originals = [pair, retired, deletePasswordCred(retired), login, timed];
  return { a, b, otp, login, clock, timed, originals };
}

const groupName = "keyvault-entries/1-5.group.enc";
const originalNames = Array.from({ length: 5 }, (_, i) => "keyvault-entries/" + (i + 1) + ".enc");

async function groupedRepo(examples: Cred[] = []) {
  const k = await keys(), fixture = server();
  // One upload with five batches exercises grouping before an initial commit.
  const rows = Array.from({ length: 201 }, (_, i) => examples[i] ?? { ...first, id: i + 1 });
  const state = await initialize(fixture.api, repo, k, rows);
  const group = fixture.files.get(groupName)!;
  expect(group.split("\n")).toEqual(originalNames.map(name => fixture.files.get(name)!));
  return { ...fixture, k, state, group };
}

for (const issue of ["missing", "corrupt"]) {
  it("restores from originals and regenerates a " + issue + " checkpoint on sync", async () => {
    const { api, files, k, reads, state, group, writes } = await groupedRepo();
    if (issue === "missing") files.delete(groupName);
    else files.set(groupName, "wrong");
    reads.length = 0;
    const recovered = await restore(api, repo, k);
    expect(recovered.rows).toEqual(state.rows);
    expect(reads.slice(-5)).toEqual(originalNames);
    expect(writes()).toBe(1);
    const repaired = await synchronize(api, repo, k, recovered.rows, recovered.point);
    expect(repaired).toEqual(state);
    expect(files.get(groupName)).toBe(group);
    expect(writes()).toBe(2);
    expect(await synchronize(api, repo, k, state.rows, state.point)).toEqual(state);
    expect(writes()).toBe(2);
  });
}

it("detects missing or changed originals despite a good checkpoint and cached rows", async () => {
  const { api, files, k, state, writes } = await groupedRepo();
  const check = () => synchronize(api, repo, k, state.rows, state.point);
  files.delete(originalNames[1]);
  await expect(check()).rejects.toThrow("verify");
  files.set(originalNames[1], files.get(originalNames[0])!);
  await expect(check()).rejects.toThrow("verify");
  files.delete(groupName);
  await expect(check()).rejects.toThrow("verify");
  expect(writes()).toBe(1);
});

it("backfills original ciphertext from a signed 0.6.0 group exactly once", async () => {
  const { originals } = await authenticatorHistory();
  const { api, files, k, state, group, writes } = await groupedRepo(originals);
  const index = JSON.parse(files.get(vaultFile)!);
  const payload = await decrypt(k.key, index) as { parts: { numbered?: boolean }[] };
  delete payload.parts[0].numbered;
  const { iv, ciphertext } = await encrypt(k.key, payload);
  const signature = await k.signing.sign(JSON.stringify([
    index.format, repo.id, repo.branch, k.scope.vault, iv, ciphertext,
  ]));
  files.set(vaultFile, JSON.stringify({ format: index.format, iv, ciphertext, signature }));
  for (const path of originalNames) files.delete(path);
  const old = await restore(api, repo, k);
  expect(isDeepStrictEqual(old.rows.slice(0, originals.length), originals)).toBe(true);
  expect(old.rows).toEqual(state.rows);
  expect(files.size).toBe(2);
  expect(await synchronize(api, repo, k, old.rows, old.point)).toEqual(state);
  const numbered = originalNames.map(name => files.get(name)!);
  expect(numbered.join("\n")).toBe(group);
  const { legacy } = await readHistory(k.key, k.scope, numbered, []);
  expect(isDeepStrictEqual(legacy.slice(0, originals.length).map(row => row.credential), originals)).toBe(true);
  expect(files.get(groupName)).toBe(group);
  expect(await synchronize(api, repo, k, state.rows, state.point)).toEqual(state);
  expect(writes()).toBe(2);
});

for (const side of ["local", "remote"] as const) {
  it("keeps the " + side + " passkey and TOTP settings after legacy migration and conflicting removals", async () => {
    const { api, writes } = server();
    const backup = await createVaultBackup();
    const key = await openVaultKeys(backup);
    const { a, b, otp, login, clock, timed, originals } = await authenticatorHistory();
    const entry = await encryptEntries(key.key, originals);
    api.legacy = async () => [entry.iv + entry.ciphertext];
    const migrated = await readLegacy(api, repo, key);
    expect(isDeepStrictEqual(migrated, originals)).toBe(true);
    const base = await initialize(api, repo, key, migrated);

    // Each side removes a different credential for the same account. Only remote advances HOTP.
    const local = [
      updatePasswordCred(login, { passkeys: [a] }),
      updatePasswordCred(timed, { otp: { ...clock, period: 60 } }),
    ];
    const remote = [
      updatePasswordCred(login, { passkeys: [b], otp: advanceHotp(otp) }),
      updatePasswordCred(timed, { otp: { ...clock, digits: 8 } }),
    ];
    await synchronize(api, repo, key, [...base.rows, ...remote], base.point);
    const mine = [...base.rows, ...local];
    const review = await synchronize(api, repo, key, mine, base.point);
    if (!("conflicts" in review)) throw new Error("Expected conflicts");
    expect(review.conflicts).toHaveLength(2);
    const conflict = review.conflicts.find(c => c.local.id === login.id)!;
    const timeConflict = review.conflicts.find(c => c.local.id === timed.id)!;
    const removed = side === "local" ? b : a;
    const warnings = factorWarnings(conflict, side);
    expect(warnings.filter(note => note.includes("passkey"))).toHaveLength(1);
    expect(warnings.join(" ")).toContain(removed.id.slice(0, 8));
    expect(factorWarnings(timeConflict, side).join(" ")).toContain("TOTP");
    const choice = { version: review.version, keep: { [conflict.id]: side, [timeConflict.id]: side } };
    const resolved = await synchronize(api, repo, key, mine, base.point, choice);
    if ("conflicts" in resolved) throw new Error("Unresolved conflicts");
    const retried = await synchronize(api, repo, key, mine, base.point, choice);
    expect(isDeepStrictEqual(retried, resolved), "Retry changed the resolution").toBe(true);
    expect(writes()).toBe(3);

    const { rows } = await restore(api, repo, await openVaultKeys(backup));
    expect(isDeepStrictEqual(rows, resolved.rows), "Restore changed resolved history").toBe(true);
    expect(isDeepStrictEqual(rows.slice(0, -2), [...originals, ...remote, ...local]), "Parent revisions changed").toBe(true);
    const active = flattenCredsByUrl(getCredsByUrl(rows)).filter(isPasswordAdditionCred);
    expect(active).toHaveLength(2);
    const current = active.find(row => row.id === login.id)!;
    expect(isDeepStrictEqual(current.passkeys, [side === "local" ? a : b]), "Wrong surviving passkey").toBe(true);
    expect(current.otp).toEqual({ ...otp, counter: "9007199254740994" });
    const settings = side === "local" ? { period: 60 } : { digits: 8 as const };
    expect(active.find(row => row.id === timed.id)?.otp).toEqual({ ...clock, ...settings });
  });
}

const hotp = (counter: string, secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ") =>
  parseOtp(secret, "hotp", counter);

for (const side of ["local", "remote"] as const) {
  it("preserves the advanced HOTP counter when keeping a stale " + side + " edit, including retry and restore", async () => {
    const { api, writes } = server(), key = await keys();
    const start = { ...first, otp: hotp("41") };
    const base = await initialize(api, repo, key, [start]);
    const offline = updatePasswordCred(start, { description: "offline edit" });
    const advanced = updatePasswordCred(start, { otp: hotp("42") });
    const local = [start, side === "local" ? offline : advanced];
    await synchronize(api, repo, key, [start, side === "remote" ? offline : advanced], base.point);
    const review = await synchronize(api, repo, key, local, base.point);
    if (!("conflicts" in review)) throw new Error("Expected conflict");
    const [conflict] = review.conflicts;
    expect(conflict.raisedCounter).toEqual({ [side]: "42" });
    expect(factorWarnings(conflict, side).join(" ")).toContain("42");
    const choice = { version: review.version, keep: { [conflict.id]: side } };
    const result = await synchronize(api, repo, key, local, base.point, choice);
    if ("conflicts" in result) throw new Error("Unresolved");
    expect(result.rows).toContainEqual(offline);
    expect(result.rows).toContainEqual(advanced);
    expect(result.rows.at(-1)).toMatchObject({ description: "offline edit", otp: hotp("42") });
    expect(await synchronize(api, repo, key, local, base.point, choice)).toEqual(result);
    expect(writes()).toBe(3);
    expect(await restore(api, repo, key)).toEqual(result);
  });
}

it("checks earlier revisions, separates logins and configurations and compares full-width counters", async () => {
  const { api } = server(), key = await keys();
  const highest = "18446744073709551614";
  const unrelated = "18446744073709551615";
  const start = { ...first, otp: hotp(highest) };
  const base = await initialize(api, repo, key, [
    { ...second, otp: hotp(unrelated) },
    { ...first, otp: { ...hotp(unrelated), digits: 8 as const } },
    { ...first, otp: { ...hotp(unrelated), algorithm: "SHA256" as const } },
    start,
  ]);
  const offline = updatePasswordCred(start, { otp: hotp("18446744073709551613") });
  const local = [...base.rows, offline];
  await synchronize(api, repo, key, [...base.rows, updatePasswordCred(start, { otp: hotp("1") })], base.point);
  const review = await synchronize(api, repo, key, local, base.point);
  if (!("conflicts" in review)) throw new Error("Expected conflict");
  expect(review.conflicts[0].raisedCounter).toEqual({ local: highest, remote: highest });
  const decision = { version: review.version, keep: { "0/12": "local" as const } };
  const changed = [...local, updatePasswordCred(offline, { description: "edited again" })];
  const stale = await synchronize(api, repo, key, changed, base.point, decision);
  if (!("conflicts" in stale)) throw new Error("Accepted stale decision");
  expect(stale.version).not.toEqual(review.version);
  await synchronize(api, repo, key, changed, base.point, { ...decision, version: stale.version });
  expect((await restore(api, repo, key)).rows.at(-1)).toMatchObject({ otp: hotp(highest) });
});

it("warns about lost factors and keeps explicit replacement, removal and deletion decisions", async () => {
  const passkey = await registerPasskey();
  const start = { ...first, otp: hotp("41"), passkeys: [passkey] };
  const replacement = hotp("0", "JBSWY3DPEHPK3PXP");
  for (const selected of [
    updatePasswordCred(first, { otp: replacement }),
    updatePasswordCred(first, { otp: parseOtp(start.otp.secret) }),
    updatePasswordCred(first, { description: "removed" }),
    deletePasswordCred(first),
  ]) {
    const { api } = server(), key = await keys();
    const base = await initialize(api, repo, key, [start]);
    await synchronize(api, repo, key, [start, updatePasswordCred(start, { otp: hotp("42") })], base.point);
    const local = [start, selected];
    const review = await synchronize(api, repo, key, local, base.point);
    if (!("conflicts" in review)) throw new Error("Expected conflict");
    const notes = factorWarnings(review.conflicts[0], "local").join(" ");
    expect(notes).toContain("HOTP");
    expect(notes).toContain(passkey.rpId);
    for (const secret of [start.otp.secret, replacement.secret, passkey.privateKey]) expect(notes).not.toContain(secret);
    await synchronize(api, repo, key, local, base.point, { version: review.version, keep: { "0/12": "local" } });
    const winner = (await restore(api, repo, key)).rows.at(-1)!;
    expect(winner).toEqual({ ...selected, timestamp: winner.timestamp });
  }
});

it("requires fingerprint verification after resolving concurrent contact trust and deletion", async () => {
  const { newContact, changeTrust, phonebook } = await import("../utils/contacts");
  const contact = newContact("Private contact", "f".repeat(40), "-----BEGIN PGP PUBLIC KEY BLOCK-----\nsynthetic");
  const { api, files } = server();
  const key = await keys();
  const { point } = await initialize(api, repo, key, [contact]);
  const local = [contact, changeTrust(contact, "verified")];
  await synchronize(api, repo, key, [contact, changeTrust(contact, "deleted")], point);
  const result = await synchronize(api, repo, key, local, point);
  if (!("conflicts" in result)) throw new Error("Expected conflict");
  await synchronize(api, repo, key, local, point, { version: result.version, keep: { [result.conflicts[0].id]: "local" } });
  const restored = phonebook((await restore(api, repo, key)).rows);
  expect(restored).toHaveLength(1);
  expect(restored[0].trust).toBe("untrusted");
  for (const marker of [contact.name, contact.address, contact.additionalInfo])
    expect([...files.values()].join("")).not.toContain(marker);
});

it("preserves existing encrypted messaging records through an unrelated login sync and fresh restore", async () => {
  const { newContact, changeTrust } = await import("../utils/contacts");
  const { createKeypairCred } = await import("../utils/credentials");
  const contact = newContact("Old contact", "b".repeat(40), "-----BEGIN PGP PUBLIC KEY BLOCK-----\nold-test");
  const pair = await createKeypairCred({ keyId: "legacy", publicKey: "old-public-marker", privateKey: "old-private-marker" });
  const rows = [pair, contact, changeTrust(contact, "untrusted"), first];
  const { api, files } = server();
  const backup = await createVaultBackup();
  const key = await openVaultKeys(backup);
  const { point } = await initialize(api, repo, key, rows);
  await synchronize(api, repo, key, [...rows, second], point);
  expect((await restore(api, repo, await openVaultKeys(backup))).rows).toEqual([...rows, second]);
  for (const marker of [pair.privateKey, pair.publicKey, contact.name, contact.address, contact.additionalInfo])
    expect([...files.values()].join("")).not.toContain(marker);
});

it("keeps only current local values by type and ID, including equal-time deletions and older arrivals", () => {
  const newer = { ...first, timestamp: 5 };
  const deleted = { ...deletePasswordCred(newer), timestamp: 5 };
  const note = { version: 1, type: 4, timestamp: 2, id: first.id, title: "test", body: "new", isDeleted: false } as const;
  expect(currentRows([newer, note, first, deleted, { ...note, body: "old", timestamp: 1 }])).toEqual([note, deleted]);
});

it("compacts verified histories without writing on idle polls, loses no queued edits or remote receipts", async () => {
  const k = await keys(), { api, reads, writes } = server();
  const history = Array.from({length: 80}, (_, i) => ({ ...first, timestamp: i + 1, password: "revision-" + i }));
  const { point } = await initialize(api, repo, k, history);
  const { rows, compact } = await compactHistory(history, point);
  expect(rows).toEqual(history.slice(-1));
  expect(compact?.count).toBe(1);
  expect(JSON.stringify({rows,compact}).length).toBeLessThan(JSON.stringify(history).length / 20);
  reads.length = 0;
  await synchronize(api, repo, k, rows, point, undefined, compact);
  expect(reads).toEqual([vaultFile]);
  const receipt = JSON.stringify(await verifiedReceipt(repo, k, point));
  expect((await restore(api, repo, k, receipt)).rows).toEqual(history);
  await expect(synchronize(api, repo, k, [first], point, undefined, compact)).rejects.toThrow("rewritten");
  await expect(compactHistory([...history, second], point)).rejects.toThrow("rewritten");
  expect(writes()).toBe(1);
  const tail = [second, deletePasswordCred(second)];
  const sync = () => synchronize(api, repo, k, [...rows, ...tail], point, undefined, compact);
  await sync();
  expect(await sync()).toMatchObject({rows: [...history, ...tail]});
  expect(writes()).toBe(2);
  expect((await restore(api, repo, k, receipt)).rows).toEqual([...history, ...tail]);
});

it("checks rollback and resolves deletion races from a compact snapshot without losing unrelated edits", async () => {
  const k = await keys(), {api, files} = server();
  const base = await initialize(api, repo, k, [first]);
  const old = [...files];
  const edit = updatePasswordCred(first, { password: "second" });
  const log = [first, edit];
  const next = await synchronize(api, repo, k, log, base.point);
  if ("conflicts" in next) throw Error();
  const {point} = next;
  const {rows, compact} = await compactHistory(log, point);
  const deleted = deletePasswordCred(edit);
  await synchronize(api, repo, k, [...log, deleted], point);
  const local = [...rows, updatePasswordCred(edit, { password: "offline" }), second];
  const review = await synchronize(api, repo, k, local, point, undefined, compact);
  if (!("conflicts" in review)) throw Error();
  expect(review.conflicts).toHaveLength(1);
  const result = await synchronize(api, repo, k, local, point,
    {version: review.version, keep: {"0/12": "remote"}}, compact);
  if ("conflicts" in result) throw Error();
  expect(currentRows(result.rows)).toEqual([second, expect.objectContaining({id: first.id, isDeleted: true})]);
  files.clear();
  for (const [path, body] of old) files.set(path, body);
  await expect(synchronize(api, repo, k, rows, point, undefined, compact)).rejects.toThrow("rewritten");
});
