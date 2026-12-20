import { beforeEach, expect, it, vi } from "vitest";
import { local, storage } from "./vaultFixture";
import * as githubApi from "@/github/api";
import * as providers from "@/storage/provider";
import { location } from "@/storage/objects";
import { backUp, removeCopy, changeAccess, install, primaryField, syncPrimary, type Primary } from "@/github/storage";
import { githubFixture } from "@/github/__tests__/githubFixture";
import { createReceipt, initialize, restore, sealHistory, synchronize } from "@/github/history";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import { closeVault, protect, reveal, unlockVault } from "@/utils/localVault";
import { basePasswordCred, encryptEntries } from "@/utils/credentials";
import { PENDING_CREDS, STEP } from "@/constants/hookVariables";
import { DASHBOARD, GITHUB_DASHBOARD } from "@/constants/steps";

const repo = { id: 3, owner: "alice", name: "vault", branch: "main" };
const row = { ...basePasswordCred, id: 1, timestamp: 1, username: "alice", password: "test password", url: "https://example.test" };
const token = "synthetic-token";
const alive = () => true;
let backup: Awaited<ReturnType<typeof createVaultBackup>>;
let keys: Awaited<ReturnType<typeof openVaultKeys>>;
let files: Map<string, string>;
let api: githubApi.Api;

async function decode(field: string) {
  return JSON.parse(String(await reveal(field, local[field])));
}
const config = (): Promise<Primary> => decode(primaryField);
const seed = async (field: string, value: unknown) => {
  local[field] = await protect(field, JSON.stringify(value));
};

beforeEach(async () => {
  await unlockVault("create", "", "", "device");
  backup = await createVaultBackup();
  keys = await openVaultKeys(backup);
  ({ api, files } = githubFixture(repo));
  vi.spyOn(api, "read");
  vi.spyOn(api, "publish");
  vi.spyOn(githubApi, "github").mockReturnValue(api);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network access"); }));
});

it("restores a verified log and checkpoints it with the key and token in a single encrypted write", async () => {
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [row]));
  const write = vi.spyOn(storage.local, "set");
  await install("restore", repo, token, backup, alive);
  expect(write).toHaveBeenCalledTimes(1);
  expect(api.publish).not.toHaveBeenCalled();
  expect(local[STEP]).toBe(String(GITHUB_DASHBOARD));
  expect(await decode("jwk")).toEqual(backup);
  expect(await decode(PENDING_CREDS)).toEqual([row]);
  expect(await config()).toMatchObject({ repo, token, point: { count: 1 }, vault: keys.scope.vault });
  for (const value of [row.password, token, backup.secret]) expect(JSON.stringify(local)).not.toContain(value);
});

it("leaves the profile untouched when the backup does not match", async () => {
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [row]));
  const before = structuredClone(local);
  await expect(install("restore", repo, token, await createVaultBackup(), alive)).rejects.toThrow("verify");
  expect(local).toEqual(before);
  expect(api.publish).not.toHaveBeenCalled();
});

it("won’t overwrite unsynced edits during restore", async () => {
  await seed(PENDING_CREDS, [row]);
  await expect(install("restore", repo, token, backup, alive)).rejects.toThrow("already has local");
  expect(api.read).not.toHaveBeenCalled();
  expect(await decode(PENDING_CREDS)).toEqual([row]);
});

it("requires a matching key and server sync to be off before moving local data", async () => {
  local[STEP] = String(DASHBOARD);
  await seed("jwk", backup);
  await seed("automaticCacheV1", { endpoint: "https://server.example" });
  await expect(install("move", repo, token, backup, alive)).rejects.toThrow("Turn off automatic");
  delete local.automaticCacheV1;
  await expect(install("move", repo, token, await createVaultBackup(), alive)).rejects.toThrow("changed");
  expect(api.publish).not.toHaveBeenCalled();
  expect(local[STEP]).toBe(String(DASHBOARD));
});

it("merges duplicate local revisions once when moving an existing vault", async () => {
  local[STEP] = String(DASHBOARD);
  await seed("jwk", backup);
  local.encrypteds = JSON.stringify([await encryptEntries(keys.key, [row])]);
  await seed("credsByUrl", { [row.url]: [[row]] });
  await seed(PENDING_CREDS, [row, { ...row, id: 2 }]);
  await install("move", repo, token, backup, alive);
  expect((await restore(api, repo, keys)).rows).toEqual([row, { ...row, id: 2 }]);
  expect((await config()).point.count).toBe(2);
});

it("can retry creation after a failed local commit without replacing the remote file", async () => {
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  await expect(install("create", repo, token, backup, alive)).rejects.toThrow("quota");
  expect(local[primaryField]).toBeUndefined();
  const original = files.get(githubApi.vaultFile);
  await install("create", repo, token, backup, alive);
  expect(files.get(githubApi.vaultFile)).toBe(original);
  expect(api.publish).toHaveBeenCalledTimes(1);
  expect((await config()).point.count).toBe(0);
});

it("directs users to restore if a different vault already exists", async () => {
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [row]));
  await expect(install("create", repo, token, backup, alive)).rejects.toThrow("Use Restore");
  expect(local[primaryField]).toBeUndefined();
  expect((await restore(api, repo, keys)).rows).toEqual([row]);
});

it("checks again for local edits made while a restore was downloading", async () => {
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [row]));
  const read = api.read;
  api.read = async (...args) => {
    await seed(PENDING_CREDS, [row]);
    return read(...args);
  };
  await expect(install("restore", repo, token, backup, alive)).rejects.toThrow("already has local");
  expect(local[primaryField]).toBeUndefined();
  expect(await decode(PENDING_CREDS)).toEqual([row]);
});

it("keeps the verified checkpoint and local changes if another edit arrives mid-sync", async () => {
  await install("create", repo, token, backup, alive);
  const original = await config();
  const edit = { ...row, id: 2 };
  await synchronize(api, repo, keys, [row], (await config()).point);
  const read = api.read;
  api.read = async (...args) => {
    await seed(PENDING_CREDS, [edit]);
    return read(...args);
  };
  await expect(syncPrimary(keys, alive)).rejects.toThrow("latest edits");
  expect(await decode(PENDING_CREDS)).toEqual([edit]);
  expect(await config()).toEqual(original);
});

it("commits downloads only when the checkpoint changes", async () => {
  await install("create", repo, token, backup, alive);
  const write = vi.spyOn(storage.local, "set");
  expect(await syncPrimary(keys, alive)).toBeNull();
  expect(write).not.toHaveBeenCalled();
  await synchronize(api, repo, keys, [row], (await config()).point);
  expect(await syncPrimary(keys, alive)).toBeNull();
  expect(write).toHaveBeenCalledTimes(1);
  expect(await decode(PENDING_CREDS)).toEqual([row]);
  expect((await config()).point.count).toBe(1);
});

it("keeps the token disconnected until the same account and repository are verified", async () => {
  await install("create", repo, token, backup, alive);
  await changeAccess(null, alive);
  await expect(syncPrimary(keys, alive)).rejects.toThrow("changed");
  api.account = async () => "other";
  await expect(changeAccess("new-token", alive)).rejects.toThrow("original GitHub account");
  expect((await config()).token).toBeNull();
  api.account = async () => "ALICE";
  await changeAccess("new-token", alive);
  expect((await config()).token).toBe("new-token");
  expect(JSON.stringify(local)).not.toContain("new-token");
});

it("will not commit a token change after the panel locks", async () => {
  await install("create", repo, token, backup, alive);
  const previous = local[primaryField];
  api.verify = async () => closeVault();
  await expect(changeAccess("new-token", alive)).rejects.toThrow();
  expect(local[primaryField]).toEqual(previous);
});

it("aborts a move before upload if a blockchain record uses a different key", async () => {
  local[STEP] = String(DASHBOARD);
  await seed("jwk", backup);
  const wrong = await openVaultKeys(await createVaultBackup());
  local.encrypteds = JSON.stringify([await encryptEntries(wrong.key, [row])]);
  await expect(install("move", repo, token, backup, alive)).rejects.toThrow("Cannot read all local records");
  expect(api.publish).not.toHaveBeenCalled();
  expect(local[primaryField]).toBeUndefined();
});

it("preserves the underlying error and the original profile if creation goes offline", async () => {
  const before = structuredClone(local);
  const offline = new Error("network unavailable");
  api.publish = async () => { throw offline; };
  await expect(install("create", repo, token, backup, alive)).rejects.toBe(offline);
  expect(local).toEqual(before);
});

it("upgrades the restored snapshot on the first automatic sync and saves pending edits", async () => {
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [row]));
  await install("restore", repo, token, backup, alive);
  const original = await config();
  const pending = [row, { ...row, id: 2 }];
  await seed(PENDING_CREDS, pending);
  expect(api.publish).not.toHaveBeenCalled();
  expect(original.point.verified).toBeUndefined();
  await syncPrimary(keys, alive);
  const updated = await config();
  expect(updated.point.verified).toHaveProperty(["keyvault-entries/1.enc"]);
  expect(updated.point.count).toBe(2);
  expect(updated.token).toBe(token);
  expect(files.has(githubApi.snapshotFile)).toBe(false);
  expect((await restore(api, repo, keys)).rows).toEqual(pending);
  expect(await decode(PENDING_CREDS)).toEqual(pending);
  expect(api.publish).toHaveBeenCalledTimes(1);
});

it("recovers when GitHub committed the migration but the confirmation was lost", async () => {
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [row]));
  await install("restore", repo, token, backup, alive);
  const original = await config();
  const pending = [row, { ...row, id: 2 }];
  await seed(PENDING_CREDS, pending);
  const publish = api.publish;
  api.publish = async (...args) => {
    await publish(...args);
    throw new Error("lost response");
  };
  await expect(syncPrimary(keys, alive)).rejects.toThrow("lost response");
  expect(files.has(githubApi.snapshotFile)).toBe(false);
  expect(await config()).toEqual(original);
  expect(await decode(PENDING_CREDS)).toEqual(pending);
  await syncPrimary(keys, alive);
  expect(publish).toHaveBeenCalledTimes(1);
  expect((await config()).point).toEqual((await restore(api, repo, keys)).point);
  expect(await decode(PENDING_CREDS)).toEqual(pending);
});

it("requires a receipt's complete prefix before restore and accepts later authenticated edits", async () => {
  const one = await initialize(api, repo, keys, [row]);
  const earlier = new Map(files);
  const two = await synchronize(api, repo, keys, [row, { ...row, id: 2 }], one.point);
  if ("conflicts" in two) throw new Error();
  const receipt = await createReceipt(repo, keys, two.rows, two.point);
  const text = JSON.stringify(receipt);
  expect(text).not.toContain(row.password);
  expect(text).not.toContain(two.point.digest);
  const later = new Map(files);
  files.clear();
  for (const [path, value] of earlier) files.set(path, value);
  const before = structuredClone(local);
  await expect(install("restore", repo, token, backup, alive, text)).rejects.toThrow("Checkpoint mismatch");
  expect(local).toEqual(before);
  expect(files).toEqual(earlier);
  files.clear();
  for (const [path, value] of later) files.set(path, value);
  for (const invalid of ["", "{}", ...[{ repository: 4 }, { branch: "other" }, { vault: "other" }, { signature: "bad" }]
    .map(change => JSON.stringify({ ...receipt, ...change }))]) {
    await expect(install("restore", repo, token, backup, alive, invalid)).rejects.toThrow("Checkpoint mismatch");
    expect(local).toEqual(before);
  }
  const older = await createReceipt(repo, keys, one.rows, one.point);
  await install("restore", repo, token, backup, alive, JSON.stringify(older));
  expect(await decode(PENDING_CREDS)).toEqual(two.rows);
});

it("stops a validly signed fork at restore before automatic snapshot migration", async () => {
  const point = await initialize(api, repo, keys, [row]);
  const receipt = await createReceipt(repo, keys, point.rows, point.point);
  files.clear();
  files.set(githubApi.snapshotFile, await sealHistory(repo, keys, [{ ...row, password: "changed" }]));
  const before = new Map(files);
  await expect(install("restore", repo, token, backup, alive, JSON.stringify(receipt))).rejects.toThrow("Checkpoint mismatch");
  expect(files).toEqual(before);
  expect(local[primaryField]).toBeUndefined();
});

it("backs up only the verified prefix and keeps primary access and local edits isolated", async () => {
  const target = { kind: "drive", account: "123" } as const;
  const access = { kind: "drive", token: "test-drive-token" } as const;
  const destination = await location(target);
  const remote = githubFixture(destination);
  await initialize(api, repo, keys, [row]);
  await install("restore", repo, token, backup, alive);
  const pending = [row, { ...row, id: 2, password: "not-synced" }];
  await seed(PENDING_CREDS, pending);
  const before = await config();
  const adapter = vi.spyOn(providers, "provider").mockResolvedValue(remote.api);
  await backUp(keys, { kind: "add", target, access }, alive);
  expect((await restore(remote.api, destination, keys)).rows).toEqual([row]);
  expect(await config()).toMatchObject(before);
  expect(await decode(PENDING_CREDS)).toEqual(pending);
  expect(JSON.stringify(local)).not.toContain(access.token);
  await expect(backUp(keys, { kind: "add", target, access }, alive)).rejects.toThrow(/already connected/);
  const id = destination.branch;
  adapter.mockRejectedValueOnce(new Error("bad credential"));
  await expect(backUp(keys, { kind: "renew", id, access: { ...access, token: "invalid" } }, alive)).rejects.toThrow();
  expect((await config()).backups?.[0].access).toEqual(access);
  await removeCopy(keys, id, alive);
  expect((await config()).backups).toEqual([]);
  expect(remote.writes()).toBe(1);
});

it("keeps both destinations after concurrent setup and rejects a backup to the primary itself", async () => {
  const drive = { kind: "drive", account: "456" } as const;
  const bucket = { kind: "s3", region: "auto", url: "https://example.test/bucket" } as const;
  const driveRepo = await location(drive);
  const s3Repo = await location(bucket);
  const driveApi = githubFixture(driveRepo);
  const s3Api = githubFixture(s3Repo);
  const addDrive = { kind: "add", target: drive, access: { kind: "drive", token: "demo-drive" } } as const;
  await install("create", repo, token, backup, alive);
  vi.spyOn(providers, "provider").mockImplementation(async dest =>
    dest.branch === s3Repo.branch ? s3Api.api : driveApi.api);
  await Promise.all([
    backUp(keys, addDrive, alive),
    backUp(keys, { kind: "add", target: bucket, access: { kind: "s3", id: "demo", secret: "demo-secret" } }, alive),
  ]);
  expect((await config()).backups).toHaveLength(2);
  await install("move", driveRepo, addDrive.access, backup, alive);
  expect((await config()).backups?.map(c => c.repo)).toEqual([s3Repo]);
  await expect(backUp(keys, addDrive, alive)).rejects.toThrow(/primary storage/);
});

it("moves encrypted wallet history and pending logins while leaving the wallet address book local", async () => {
  local[STEP] = String(DASHBOARD);
  await seed("jwk", backup);
  const pair = { version: 1, type: 1 as const, id: 1, timestamp: 2, publicKey: "synthetic-public", privateKey: "synthetic-private" };
  const share = { version: 1, type: 2 as const, id: 1, timestamp: 3, share: "synthetic-share", for: "demo",
    secretTitle: "title", additionalInfo: "" };
  const contact = { version: 1, type: 3 as const, id: 1, timestamp: 4, name: "Synthetic", address: "a".repeat(40),
    method: "openpgp-v1", additionalInfo: JSON.stringify({
      certificate: "-----BEGIN PGP PUBLIC KEY BLOCK-----\nsynthetic", trust: "unverified",
    }) };
  const addressBook = [{ ...contact, id: 2, name: "Local only" }];
  const pending = { ...row, timestamp: 5, username: "new name" };
  const chain = [row, pair, share, contact];
  const original = JSON.stringify([await encryptEntries(keys.key, chain)]);
  local.encrypteds = original;
  await seed("keypairs", [pair]);
  await seed("secretShares", [share]);
  await seed("localContactsV1", addressBook);
  await seed(PENDING_CREDS, [pending]);
  await install("move", repo, token, backup, alive);
  expect(local[STEP]).toBe(String(GITHUB_DASHBOARD));
  expect(local.encrypteds).toBe(original);
  expect(await decode("localContactsV1")).toEqual(addressBook);
  const remote = new Map(files);
  expect((await restore(api, repo, keys)).rows).toEqual([...chain, pending]);
  expect(files).toEqual(remote);
  expect(api.publish).toHaveBeenCalledTimes(1);
});

it("migrates an existing encrypted cache on an unchanged sync and preserves the offline tail", async () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2uoAAAAASUVORK5CYII=";
  const log = Array.from({length: 100}, (_, i) => ({
    version: 1, type: 5, id: 5, timestamp: i + 1, title: "host:example.test", body: png, isDeleted: false,
  } as const));
  const { point } = await initialize(api, repo, keys, log);
  local[STEP] = String(GITHUB_DASHBOARD);
  await seed(primaryField, { vault: keys.scope.vault, token, repo, point, checked: 1 });
  await seed(PENDING_CREDS, log);
  const size = () => JSON.stringify([local[primaryField], local[PENDING_CREDS]]).length;
  const before = size();
  const write = vi.spyOn(storage.local, "set");
  await syncPrimary(keys, alive);
  expect(write).toHaveBeenCalledTimes(1);
  expect(await decode(PENDING_CREDS)).toEqual(log.slice(-1));
  expect(await config()).toMatchObject({ point, compact: { count: 1 } });
  expect(size()).toBeLessThan(before / 10);
  await syncPrimary(keys, alive);
  expect(write).toHaveBeenCalledTimes(1);
  expect(api.publish).toHaveBeenCalledTimes(1);
  const tail = [row, { ...row, timestamp: 2, password: "offline edit" }];
  await seed(PENDING_CREDS, [...log.slice(-1), ...tail]);
  await syncPrimary(keys, alive);
  expect(await decode(PENDING_CREDS)).toEqual([log.at(-1), tail[1]]);
  expect((await restore(api, repo, keys)).rows).toEqual([...log, ...tail]);
});
