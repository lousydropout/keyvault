import { expect, it } from "bun:test";
import { appendBackup, createReceipt, initialize, restore, synchronize } from "../github/history";
import { createVaultBackup, openVaultKeys } from "../sync/vaultKeys";
import { appendItem, currentItems } from "../utils/cloudItems";
import { basePasswordCred, type Cred } from "../utils/credentials";
import { location, objects } from "./objects";
import { type ObjectStore, type FileVersion, type Destination } from "./types";

const target = { kind: "drive", account: "demo" } as const;
const first = { ...basePasswordCred, id: 1, timestamp: 1, username: "alice", password: "example-secret", url: "test.example" };
const s3 = { kind: "s3", url: "https://objects.example.test/bucket/vault", region: "us-east-1" } as const;
async function fixture(destination: Destination = target) {
  const keys = await openVaultKeys(await createVaultBackup());
  const files = new Map<string, string>();
  const history: FileVersion[] = [];
  let active = true;
  const store: ObjectStore = {
    latest: async () => history.at(-1) ?? null,
    async get(id) {
      if (!files.has(id)) throw new Error("Missing vault object");
      return files.get(id)!;
    },
    async put(body) {
      const id = crypto.randomUUID();
      files.set(id, body);
      return id;
    },
    async commit(base, text) {
      if (base !== (history.at(-1)?.sha ?? null)) throw new Error("Race");
      const sha = crypto.randomUUID();
      history.push({ sha, text });
      return sha;
    },
  };
  const open = (key = keys.key) => objects(store, destination, key, () => active);
  return { store, keys, files, history, open, repo: await location(destination), stop: () => { active = false; } };
}

it("aborts initial publication before uploading any vault data if the destination fails its checks", async () => {
  const { store, open, keys, repo, files, history } = await fixture();
  store.prepareCreate = async () => { throw Error("Probe refused"); };
  await expect(initialize(open(), repo, keys, [first])).rejects.toThrow("Probe refused");
  expect(files.size).toBe(0);
  expect(history).toHaveLength(0);
});

it("reuses encrypted batches, groups five, and restores with an independent checkpoint", async () => {
  const { open, keys, files, history, repo } = await fixture();
  let state = await initialize(open(), repo, keys, [first]);
  const receipt = await createReceipt(repo, keys, state.rows, state.point);
  for (let id = 2; id <= 5; id++) {
    const result = await synchronize(open(), repo, keys, [...state.rows, { ...first, id }], state.point);
    if ("conflicts" in result) throw Error("unexpected conflict");
    state = result;
  }
  expect(files.size).toBe(6);
  expect(history.length).toBe(5);
  const restored = await restore(open(), repo, keys, JSON.stringify(receipt));
  expect(restored.rows).toEqual(state.rows);
  expect(await synchronize(open(), repo, keys, restored.rows, restored.point)).toEqual(restored);
  expect(history.length).toBe(5);
  for (const value of ["alice", "example-secret", "test.example", "keyvault-entries", "group.enc"])
    expect(JSON.stringify([...history, ...files])).not.toContain(value);
});

it("refuses a wrong key, moved manifest, altered object, or a second unrelated initialization", async () => {
  const { open, keys, files, history, repo } = await fixture();
  await initialize(open(), repo, keys, [first]);
  const other = await openVaultKeys(await createVaultBackup());
  await expect(restore(open(other.key), repo, other)).rejects.toThrow();
  await expect(restore(open(), await location({ ...target, account: "other" }), keys)).rejects.toThrow();
  await expect(initialize(open(), repo, keys, [])).rejects.toThrow(/already exists/);
  files.set([...files.keys()][0], "different");
  await expect(restore(open(), repo, keys)).rejects.toThrow();
  history[0].text = "{}";
  await expect(restore(open(), repo, keys)).rejects.toThrow();
  expect(history).toHaveLength(1);
});

it("blocks rollback both during normal sync and when checking a restore receipt", async () => {
  const { open, keys, history, repo } = await fixture();
  const old = await initialize(open(), repo, keys, []);
  const current = await synchronize(open(), repo, keys, [first], old.point);
  if ("conflicts" in current) throw Error();
  const receipt = await createReceipt(repo, keys, current.rows, current.point);
  history.pop();
  await expect(restore(open(), repo, keys, JSON.stringify(receipt))).rejects.toThrow(/Checkpoint/);
  await expect(synchronize(open(), repo, keys, current.rows, current.point)).rejects.toThrow(/missing/);
});

it("leaves the last manifest intact if the panel closes during an upload", async () => {
  const { open, keys, history, store, repo, stop } = await fixture();
  const state = await initialize(open(), repo, keys, []);
  const put = store.put;
  store.put = async body => { stop(); return put(body); };
  await expect(synchronize(open(), repo, keys, [first], state.point)).rejects.toThrow(/session/);
  expect(history).toHaveLength(1);
});

it("refuses a stale publish and preserves both sides of a concurrent edit", async () => {
  const { open, keys, repo } = await fixture();
  const state = await initialize(open(), repo, keys, [first]);
  const stale = open();
  const base = await stale.head(repo);
  const edit = { ...first, timestamp: 2, password: "remote" };
  await synchronize(open(), repo, keys, [first, edit], state.point);
  await expect(stale.publish(repo, base!, "stale", new Map())).rejects.toThrow(/Race/);
  const conflict = await synchronize(open(), repo, keys, [first, { ...edit, password: "local" }], state.point);
  if (!("conflicts" in conflict)) throw Error();
  expect(conflict.conflicts[0].remote).toMatchObject(edit);
  expect(conflict.conflicts[0].local).toMatchObject({ password: "local" });
});

it("backs up new revisions only, including after an acknowledgement is lost", async () => {
  const { open, keys, files, history, repo } = await fixture();
  const rows = [first, { ...first, id: 42 }];
  const point = await appendBackup(open(), repo, keys, [first]);
  const original = [...files][0];
  const updated = await appendBackup(open(), repo, keys, rows, point);
  expect(files.size).toBe(2);
  expect(files.get(original[0])).toBe(original[1]);
  expect(await appendBackup(open(), repo, keys, rows, point)).toEqual(updated);
  expect(history).toHaveLength(2);
  expect((await restore(open(), repo, keys)).rows).toEqual(rows);
});

it("never merges a different or newer backup into the source or overwrites it", async () => {
  const { open, keys, history, repo } = await fixture();
  await appendBackup(open(), repo, keys, [first]);
  for (const rows of [[], [{ ...first, password: "different" }]]) {
    await expect(appendBackup(open(), repo, keys, rows)).rejects.toThrow(/different or newer/);
  }
  expect(history).toHaveLength(1);
  expect((await restore(open(), repo, keys)).rows).toEqual([first]);
});

it("stops on a vanished manifest or rollback to a valid shorter backup", async () => {
  const { open, keys, history, repo } = await fixture();
  const base = await appendBackup(open(), repo, keys, []);
  const point = await appendBackup(open(), repo, keys, [first], base);
  for (let i = 0; i < 2; i++) {
    history.pop();
    await expect(appendBackup(open(), repo, keys, [first], point)).rejects.toThrow(/missing/);
  }
  expect(history).toHaveLength(0);
});

it("rechecks previously cached batches on manual backup", async () => {
  const { open, keys, files, repo } = await fixture();
  const point = await appendBackup(open(), repo, keys, [first]);
  files.clear();
  await expect(appendBackup(open(), repo, keys, [first], point, true)).rejects.toThrow(/Missing vault object/);
  expect(files.size).toBe(0);
});

it("manual backup checks numbered originals even when a valid group covers them", async () => {
  const { open, keys, files, history, repo } = await fixture(s3);
  const rows = [first];
  let point = await appendBackup(open(), repo, keys, rows);
  const [original, text] = [...files][0];
  for (let id = 2; id <= 5; id++) {
    rows.push({ ...first, id });
    point = await appendBackup(open(), repo, keys, rows, point);
  }
  expect(files.size).toBe(6); // Five immutable objects plus a grouped checkpoint.
  files.delete(original);
  const newer = [...rows, { ...first, id: 6 }];
  await expect(appendBackup(open(), repo, keys, newer, point, true)).rejects.toThrow("Missing vault object");
  files.set(original, "damaged");
  await expect(appendBackup(open(), repo, keys, newer, point, true)).rejects.toThrow("verify");
  expect(history).toHaveLength(5);
  files.set(original, text);
  await appendBackup(open(), repo, keys, newer, point, true);
  expect(history).toHaveLength(6);
  expect((await restore(open(), repo, keys)).rows).toEqual(newer);
});

for (const winner of ["local", "remote"] as const) {
  it("retains the " + winner + " decision for tied note edit and deletion across S3 restore", async () => {
    const { open, keys, repo, history } = await fixture(s3);
    const rows: Cred[] = [first];
    const note = appendItem(rows, 4, undefined, { title: "Private", body: "before" });
    const { point } = await initialize(open(), repo, keys, rows);
    const local = [...rows], remote = [...rows];
    const edit = appendItem(local, 4, note, { title: note.title, body: "after" });
    const tombstone = appendItem(remote, 4, note);
    tombstone.timestamp = edit.timestamp;
    await synchronize(open(), repo, keys, remote, point);
    const review = await synchronize(open(), repo, keys, local, point);
    if (!("conflicts" in review)) throw Error("Expected conflict");
    expect(review.conflicts).toMatchObject([{ local: edit, remote: tombstone }]);
    expect(history).toHaveLength(2);
    const choice = { version: review.version, keep: { [review.conflicts[0].id]: winner } };
    const resolved = await synchronize(open(), repo, keys, local, point, choice);
    if ("conflicts" in resolved) throw Error("Expected resolution");
    const restored = await restore(open(), repo, keys);
    expect(restored).toEqual(resolved);
    expect(restored.rows.slice(0, -1)).toEqual([...remote, edit]);
    expect(currentItems(restored.rows, 4).map(row => row.body)).toEqual(winner === "local" ? ["after"] : []);
    expect(await synchronize(open(), repo, keys, local, point, choice)).toEqual(restored);
    expect(history).toHaveLength(3);
  });
}
