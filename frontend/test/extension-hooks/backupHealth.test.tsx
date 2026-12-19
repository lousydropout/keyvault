import "./vaultFixture";
import "./solidFixture";
import { flush } from "solid-js";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { alice, bob, click, passkey, startVault } from "./panelFixture";
import { githubFixture } from "@/github/__tests__/githubFixture";
import { initialize, synchronize } from "@/github/history";
import type { Primary } from "@/github/storage";
import { VerifyBackups } from "@/side_panel/VerifyBackups";
import { verifyBackups, inventory } from "@/storage/backupHealth";
import { location } from "@/storage/objects";
import { sealFile } from "@/storage/connectionFile";
import type { Repository } from "@/storage/types";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import { deletePasswordCred, type Cred } from "@/utils/credentials";
import { parseOtp } from "@/utils/otp";
import { healthy, report } from "../../../shared/backupHealth";

beforeEach(async () => { await startVault(); });

async function fixture(rows: Cred[] = [alice], copies: Cred[] = rows) {
  const backup = await createVaultBackup();
  const keys = await openVaultKeys(backup);
  const repo = { owner: "demo", name: "vault", branch: "main", id: 27 };
  const target = await location({ kind: "drive", account: "demo" });
  const main = githubFixture(repo), copy = githubFixture(target);
  const primary = await initialize(main.api, repo, keys, rows);
  const secondary = await initialize(copy.api, target, keys, copies);
  const config: Primary = { vault: keys.scope.vault, repo, token: "live-token", point: primary.point, checked: 0,
    backups: [{ repo: target, point: secondary.point, access: { kind: "drive", token: "live-drive" }, checked: 0 }] };
  const snapshot = { config, rows };
  const connect = vi.fn(async (r: Repository) => r.destination ? copy.api : main.api);
  const run = (active = () => true) => verifyBackups("deep", keys, snapshot, active, undefined, connect);
  const file = (data: unknown) => ({ size: 500, text: async () => JSON.stringify(data) } as File);
  const kit = async () => ({ key: file(backup), connections: file(await sealFile(keys.key, { kind: "sync-v1", connections: [
    { role: "primary", repo, access: "kit-token", ...primary.point },
    { role: "backup", repo: target, access: { kind: "drive", token: "kit-drive" }, ...secondary.point },
  ] })) });
  main.reads.length = copy.reads.length = 0;
  return { config, keys, main, copy, connect, snapshot, run, kit, file };
}

it("checks fresh indexes, reads every uncached batch, and never writes", async () => {
  const f = await fixture();
  const quick = await verifyBackups("quick", f.keys, f.snapshot, () => true, undefined, f.connect);
  expect(healthy(quick)).toBe(true);
  for (const api of [f.main, f.copy]) expect(api.reads).toEqual(["keyvault.json"]);
  const deep = await f.run();
  expect(healthy(deep)).toBe(true);
  for (const api of [f.main, f.copy]) {
    expect(api.reads).toContain("keyvault-entries/1.enc");
    expect(api.writes()).toBe(1);
  }
  expect(JSON.stringify(deep)).not.toMatch(/alice|mock-pass|live-token|example.test/);
});

it("counts live items, not prior revisions, passkey-only passwords or tombstones", () => {
  const note = { id: 10, type: 4, version: 1, timestamp: 3, title: "title", body: "text", isDeleted: false } as const;
  const otp = parseOtp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "totp");
  expect(inventory([alice, bob, { ...alice, timestamp: 3, password: "", passkeys: [passkey], otp },
    deletePasswordCred(bob), note, { ...note, timestamp: 4, isDeleted: true }, { ...note, type: 5 }]))
    .toEqual({ Passwords: 0, Passkeys: 1, Authenticators: 1, "Secure notes": 0, Contacts: 0, "Site icons": 1 });
});

it("detects a missing original even with a readable group and identical manifest", async () => {
  const f = await fixture();
  let point = f.config.point;
  for (let i = 2; i <= 5; i++) {
    f.snapshot.rows.push({ ...alice, id: 30 + i });
    const updated = await synchronize(f.main.api, f.config.repo, f.keys, f.snapshot.rows, point);
    if ("conflicts" in updated) throw Error();
    point = updated.point;
  }
  f.config.point = point;
  expect(f.main.files.has("keyvault-entries/1-5.group.enc")).toBe(true);
  const read = f.main.api.read;
  f.main.api.read = async (...args) => {
    if (args[1] === "keyvault-entries/3.enc") throw Error("unavailable");
    return read(...args);
  };
  const r = await f.run();
  expect(r.results.map(v => v.status)).toEqual(["failed", "unknown"]);
  expect(healthy(r)).toBe(false);
});

it.each([
  [[alice, bob], [alice], "behind"],
  [[alice], [alice, bob], "ahead"],
  [[alice], [bob], "different"],
] as const)("compares ordered authenticated history for %j and %j", async (a, b, status) => {
  const f = await fixture([...a], [...b]);
  const r = await f.run();
  expect(r.results[1].status).toBe(status);
  expect(healthy(r)).toBe(false);
});

it("rejects rollback past the pinned checkpoint", async () => {
  const f = await fixture([alice, bob], [alice]);
  f.config.backups![0].point = f.config.point;
  expect((await f.run()).results[1].status).toBe("rollback");
});

it("never reports local pending changes as backed up", async () => {
  const f = await fixture();
  f.snapshot.rows.push(bob);
  const r = await f.run();
  expect(r.pending).toBe(1);
  expect(healthy(r)).toBe(false);
});

it("rejects a changed primary during a scan and cancels on lock", async () => {
  const f = await fixture();
  const head = f.main.api.head;
  let n = 0;
  f.main.api.head = async repo => ({ ...(await head(repo))!, sha: String(++n) });
  expect((await f.run()).results.map(v => v.status)).toEqual(["changed", "unknown"]);
  let active = true;
  f.main.api.head = async repo => { active = false; return head(repo); };
  await expect(f.run(() => active)).rejects.toThrow();
});

it("uses only the exported key and connections, refuses wrong files before network access", async () => {
  const f = await fixture(), kit = await f.kit();
  const run = (files: typeof kit) => verifyBackups("recovery", f.keys, f.snapshot, () => true, files, f.connect);
  await expect(run({ ...kit, key: f.file(await createVaultBackup()) })).rejects.toThrow();
  await expect(run({ ...kit, connections: f.file({}) })).rejects.toThrow();
  expect(f.connect).not.toHaveBeenCalled();
  const r = await run(kit);
  expect(healthy(r)).toBe(true);
  expect(f.connect).toHaveBeenCalledWith(f.config.repo, "kit-token", expect.anything(), expect.anything());
  expect(f.connect).toHaveBeenCalledWith(f.config.backups![0].repo, { kind: "drive", token: "kit-drive" }, expect.anything(), expect.anything());
  f.config.backups = [];
  await expect(run(kit)).rejects.toThrow();
});

it("allowlists report fields and rejects terminal escapes, forged modes and invalid counts", async () => {
  const r = await (await fixture()).run();
  expect(report({ ...r, secret: "hidden" }, "deep")).toEqual(r);
  expect(() => report(r, "quick")).toThrow();
  expect(() => report({ ...r, pending: -1 }, "deep")).toThrow();
  expect(() => report({ ...r, results: [{ ...r.results[0], provider: "\x1b[2J" }] }, "deep")).toThrow();
});

it("requires explicit approval and drops the helper when the panel closes", async () => {
  const { keys } = await fixture();
  const onMessage = { addListener: vi.fn() };
  const port = { onMessage, onDisconnect: { addListener: vi.fn() }, postMessage: vi.fn(), disconnect: vi.fn() };
  vi.stubGlobal("chrome", { runtime: { connectNative: () => port },
    permissions: { request: async () => true, onRemoved: { addListener: vi.fn(), removeListener: vi.fn() } } });
  const { unmount, rerender } = render(<VerifyBackups keys={keys}/>);
  click("Verify backups");
  await act(async () => { click("Connect to CLI"); });
  const deliver = onMessage.addListener.mock.calls[0][0];
  act(() => { deliver({ type: "listening" }); deliver({ type: "verify", mode: "deep" }); flush(); });
  expect(screen.getByText("Run deep verification")).toBeEnabled();
  rerender(<VerifyBackups keys={keys}/>);
  expect(port.disconnect).not.toHaveBeenCalled();
  expect(screen.getByText("Run deep verification")).toBeEnabled();
  expect(port.postMessage).toHaveBeenCalledTimes(1);
  unmount();
  expect(port.disconnect).toHaveBeenCalledTimes(1);
});
