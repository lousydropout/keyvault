import { beforeEach, expect, it, vi } from "vitest";
import { local, storage } from "./vaultFixture";
import * as githubApi from "@/github/api";
import { changeAccess, install, primaryField, syncPrimary, type Primary } from "@/github/storage";
import { openHistory, sealHistory } from "@/github/history";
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
let file: githubApi.FileVersion;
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
  file = { sha: "", text: "" };
  api = {
    account: async () => repo.owner,
    verify: vi.fn(async () => {}),
    inspect: async () => repo,
    create: async () => repo,
    legacy: async () => [],
    read: vi.fn(async () => ({ ...file })),
    write: vi.fn(async (_repo, text, previous) => {
      if (previous !== (file.sha || undefined)) throw new githubApi.GitHubError("conflict", 409);
      file = { sha: file.sha + "a", text };
      return file.sha;
    }),
  };
  vi.spyOn(githubApi, "github").mockReturnValue(api);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network access"); }));
});

it("restores a verified log and checkpoints it with the key and token in a single encrypted write", async () => {
  file.text = await sealHistory(repo, keys, [row]);
  const write = vi.spyOn(storage.local, "set");
  await install("restore", repo, token, backup, alive);
  expect(write).toHaveBeenCalledTimes(1);
  expect(api.write).not.toHaveBeenCalled();
  expect(local[STEP]).toBe(String(GITHUB_DASHBOARD));
  expect(await decode("jwk")).toEqual(backup);
  expect(await decode(PENDING_CREDS)).toEqual([row]);
  expect(await config()).toMatchObject({ repo, token, point: { count: 1 }, vault: keys.scope.vault });
  for (const value of [row.password, token, backup.secret]) expect(JSON.stringify(local)).not.toContain(value);
});

it("leaves the profile untouched when the backup does not match", async () => {
  file.text = await sealHistory(repo, keys, [row]);
  const before = structuredClone(local);
  await expect(install("restore", repo, token, await createVaultBackup(), alive)).rejects.toThrow("verify");
  expect(local).toEqual(before);
  expect(api.write).not.toHaveBeenCalled();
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
  expect(api.write).not.toHaveBeenCalled();
  expect(local[STEP]).toBe(String(DASHBOARD));
});

it("merges duplicate local revisions once when moving an existing vault", async () => {
  local[STEP] = String(DASHBOARD);
  await seed("jwk", backup);
  local.encrypteds = JSON.stringify([await encryptEntries(keys.key, [row])]);
  await seed("credsByUrl", { [row.url]: [[row]] });
  await seed(PENDING_CREDS, [row, { ...row, id: 2 }]);
  await install("move", repo, token, backup, alive);
  expect(await openHistory(repo, keys, file.text)).toEqual([row, { ...row, id: 2 }]);
  expect((await config()).point.count).toBe(2);
});

it("can retry creation after a failed local commit without replacing the remote file", async () => {
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  await expect(install("create", repo, token, backup, alive)).rejects.toThrow("quota");
  expect(local[primaryField]).toBeUndefined();
  const original = file.text;
  await install("create", repo, token, backup, alive);
  expect(file.text).toBe(original);
  expect((await config()).point.count).toBe(0);
});

it("directs users to restore if a different vault already exists", async () => {
  file = { sha: "v1", text: await sealHistory(repo, keys, [row]) };
  await expect(install("create", repo, token, backup, alive)).rejects.toThrow("Use Restore");
  expect(local[primaryField]).toBeUndefined();
  expect(await openHistory(repo, keys, file.text)).toEqual([row]);
});

it("checks again for local edits made while a restore was downloading", async () => {
  file.text = await sealHistory(repo, keys, [row]);
  api.read = async () => {
    await seed(PENDING_CREDS, [row]);
    return file;
  };
  await expect(install("restore", repo, token, backup, alive)).rejects.toThrow("already has local");
  expect(local[primaryField]).toBeUndefined();
  expect(await decode(PENDING_CREDS)).toEqual([row]);
});

it("keeps the verified checkpoint and local changes if another edit arrives mid-sync", async () => {
  await install("create", repo, token, backup, alive);
  const original = await config();
  const edit = { ...row, id: 2 };
  file.text = await sealHistory(repo, keys, [row]);
  api.read = async () => {
    await seed(PENDING_CREDS, [edit]);
    return file;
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
  file.text = await sealHistory(repo, keys, [row]);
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
  expect(api.write).not.toHaveBeenCalled();
  expect(local[primaryField]).toBeUndefined();
});

it("preserves the underlying error and the original profile if creation goes offline", async () => {
  const before = structuredClone(local);
  const offline = new Error("network unavailable");
  api.write = async () => { throw offline; };
  await expect(install("create", repo, token, backup, alive)).rejects.toBe(offline);
  expect(local).toEqual(before);
});
