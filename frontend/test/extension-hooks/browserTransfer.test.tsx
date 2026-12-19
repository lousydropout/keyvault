import { local, storage } from "./vaultFixture";
import "./solidFixture";
import { applyConnections, primaryField } from "@/github/storage";
import { location } from "@/storage/objects";
import type { CloudAccess } from "@/storage/types";
import { fileLimit, openFile, sealFile } from "@/storage/connectionFile";
import { incomingConnections, listConnections, readConnections, stageConnections, validateConnections, type ConnectionTransfer } from "@/storage/connectionTransfer";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { button, click, startVault } from "./panelFixture";
import { BrowserTransfer } from "@/side_panel/BrowserTransfer";
import { closeVault, inboxField, incomingConnectionsField, protect } from "@/utils/localVault";
import { connectTransfer, inbox, openTransfer, sealTransfer } from "@/utils/browserTransfer";
import { createVaultBackup, openVaultKeys, transferKeyFor } from "@/sync/vaultKeys";
import { lifetime, type Endpoint, type Pair, type Role } from "../../../shared/browserTransfer";

const item = { label: "Staging token", value: "test-only-secret" };
const endpoint = (role: Role): Endpoint => ({
  role, id: crypto.randomUUID().replaceAll("-", ""), until: Date.now() + lifetime,
});
let pair: Pair, key: CryptoKey, other: CryptoKey;
const onRemoved = { addListener: vi.fn(), removeListener: vi.fn() };
const permission = vi.fn(), native = vi.fn();
const port = () => {
  const onMessage = { addListener: vi.fn() }, onDisconnect = { addListener: vi.fn() };
  return { onMessage, onDisconnect, postMessage: vi.fn(), disconnect: vi.fn(),
    deliver: (m: unknown) => onMessage.addListener.mock.calls[0][0](m) };
};

beforeEach(async () => {
  await startVault();
  const backup = await createVaultBackup();
  key = (await openVaultKeys(backup)).key;
  other = (await openVaultKeys(backup)).key;
  pair = { from: endpoint("send"), to: endpoint("receive") };
  permission.mockReset().mockResolvedValue(true);
  native.mockReset();
  onRemoved.addListener.mockReset();
  onRemoved.removeListener.mockReset();
  vi.stubGlobal("chrome", { runtime: { connectNative: native, id: "a".repeat(32) }, permissions: { request: permission, onRemoved } });
});

it("uses a distinct non-exportable key with fresh IVs and hides the label and value", async () => {
  const transfer = transferKeyFor(key);
  expect(transfer.extractable).toBe(false);
  expect(transfer).not.toBe(key);
  const packet = await sealTransfer(key, pair, "secret", item);
  expect(packet.iv).not.toEqual((await sealTransfer(key, pair, "secret", item)).iv);
  expect(JSON.stringify(packet)).not.toMatch(/Staging token|test-only-secret/);
  expect(await openTransfer(other, pair, "secret", packet)).toEqual(item);
});

it("does not accept another vault's ciphertext", async () => {
  const wrong = await openVaultKeys(await createVaultBackup());
  const packet = await sealTransfer(key, pair, "secret", item);
  await expect(openTransfer(wrong.key, pair, "secret", packet)).rejects.toThrow();
});

it("rejects swapped roles, new sessions, changed deadlines, tampering and reflection", async () => {
  const packet = await sealTransfer(key, pair, "ready");
  for (const changed of [{ from: pair.to, to: pair.from }, { ...pair, to: endpoint("receive") },
    { ...pair, from: { ...pair.from, until: pair.from.until - 100 } }]) {
    await expect(openTransfer(other, changed, "ready", packet)).rejects.toThrow();
  }
  await expect(openTransfer(other, pair, "receipt", { ...packet, type: "receipt" })).rejects.toThrow();
  const data = (packet.data[0] === "A" ? "B" : "A") + packet.data.slice(1);
  await expect(openTransfer(other, pair, "ready", { ...packet, data })).rejects.toThrow();
});

it.each([{ label: "", value: "x" }, { label: "x", value: "" }, { label: "a\u202e", value: "x" },
  { label: "x", value: "a".repeat(4097) }])("rejects an invalid secret %#", async invalid => {
  await expect(sealTransfer(key, pair, "secret", invalid)).rejects.toThrow();
});

it("asks for native permission only on user action and handles denial", async () => {
  permission.mockResolvedValue(false);
  render(<BrowserTransfer vaultKey={key} />);
  click("Browser transfer");
  expect(permission).not.toHaveBeenCalled();
  click("Send");
  await screen.findByText(/Permission declined/);
  expect(permission).toHaveBeenCalledWith({ permissions: ["nativeMessaging"] });
  expect(native).not.toHaveBeenCalled();
});

it("does not open the host if the user leaves while permission is pending", async () => {
  let grant!: (v: boolean) => void;
  permission.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
  render(<BrowserTransfer vaultKey={key} />);
  click("Browser transfer");
  click("Send");
  click("Browser transfer");
  await act(async () => grant(true));
  expect(native).not.toHaveBeenCalled();
});

it("cancels a live port when the section is collapsed", async () => {
  const p = port();
  native.mockReturnValue(p);
  render(<BrowserTransfer vaultKey={key} />);
  click("Browser transfer");
  click("Send");
  await screen.findByText("Connecting to the CLI…");
  click("Browser transfer");
  expect(p.disconnect).toHaveBeenCalledOnce();
  expect(button("Browser transfer")).toHaveAttribute("aria-expanded", "false");
});

it("shows the Receive ID only after the helper starts and explains how to retry a failed connection", async () => {
  const failed = port(), live = port();
  native.mockReturnValueOnce(failed).mockReturnValueOnce(live);
  render(<BrowserTransfer vaultKey={key} />);
  click("Browser transfer");
  await waitFor(() => expect(button("Receive")).toBeEnabled());
  click("Receive");
  await screen.findByText("Connecting to the CLI…");
  expect(screen.queryByText("Receive ID")).toBeNull();
  Object.assign(chrome.runtime, { lastError: { message: "Specified native messaging host not found." } });
  act(() => failed.onDisconnect.addListener.mock.calls[0][0]());
  Reflect.deleteProperty(chrome.runtime, "lastError");
  await screen.findByText(/Browser helper not found.*click Receive again/);
  click("Receive");
  await screen.findByText("Connecting to the CLI…");
  act(() => live.deliver({ type: "listening" }));
  await screen.findByText("Receive ID");
  expect(screen.getByText("Settings → Browser transfer → Send")).toBeVisible();
  expect(screen.getByText(/Run this once/)).not.toBeVisible();
  click("Cancel transfer");
  expect(live.disconnect).toHaveBeenCalledOnce();
});

function receiver() {
  const p = port();
  native.mockReturnValue(p);
  const ended = vi.fn();
  const control = connectTransfer(key, "receive", vi.fn(), ended);
  pair.to = p.postMessage.mock.calls[0][0];
  p.deliver({ type: "listening" });
  p.deliver({ type: "pair", ...pair });
  return { p, control, ended };
}

it("rejects an encrypted payload before the recipient accepts", async () => {
  const { p, ended } = receiver();
  p.deliver(await sealTransfer(other, pair, "secret", item));
  await waitFor(() => expect(ended).toHaveBeenCalled());
  expect(p.postMessage).toHaveBeenCalledOnce();
  expect(local[inboxField]).toBeUndefined();
});

it("stores once, keeps duplicate labels separate and ignores replay after closing", async () => {
  await inbox().update(rows => rows.push({ ...item, value: "previous", id: "first", received: 1 }));
  const { p, control } = receiver();
  control.accept();
  control.accept();
  await waitFor(() => expect(p.postMessage).toHaveBeenCalledTimes(2));
  const packet = await sealTransfer(other, pair, "secret", item);
  p.deliver(packet);
  await waitFor(() => expect(p.postMessage).toHaveBeenCalledTimes(3));
  await openTransfer(other, pair, "receipt", p.postMessage.mock.calls[2][0]);
  p.deliver({ type: "done" });
  p.deliver(packet);
  const values = await inbox().update(rows => rows.map(s => s.value));
  expect(values).toEqual([item.value, "previous"]);
  expect(JSON.stringify(local)).not.toContain(item.value);
  expect(p.disconnect).toHaveBeenCalledOnce();
});

it("never acknowledges a failed storage write", async () => {
  const { p, control, ended } = receiver();
  control.accept();
  await waitFor(() => expect(p.postMessage).toHaveBeenCalledTimes(2));
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(Error("quota"));
  p.deliver(await sealTransfer(other, pair, "secret", item));
  await waitFor(() => expect(ended).toHaveBeenCalledWith(expect.any(String), false));
  expect(p.postMessage).toHaveBeenCalledTimes(2);
});

it("rejects delivery after lock", async () => {
  const { p, control, ended } = receiver();
  control.accept();
  await waitFor(() => expect(p.postMessage).toHaveBeenCalledTimes(2));
  const packet = await sealTransfer(other, pair, "secret", item);
  closeVault();
  p.deliver(packet);
  await waitFor(() => expect(ended).toHaveBeenCalled());
  expect(local[inboxField]).toBeUndefined();
});

it("ends the transfer if native access is revoked", () => {
  const { p, ended } = receiver();
  const revoke = onRemoved.addListener.mock.calls[0][0];
  revoke({ permissions: ["favicon"] });
  expect(ended).not.toHaveBeenCalled();
  revoke({ permissions: ["nativeMessaging"] });
  expect(p.disconnect).toHaveBeenCalledOnce();
  expect(onRemoved.removeListener).toHaveBeenCalledWith(revoke);
  expect(ended).toHaveBeenCalledWith(expect.stringMatching(/permission removed/), false);
});

it("expires even without a caller", () => {
  vi.useFakeTimers();
  try {
    const { p, ended } = receiver();
    vi.advanceTimersByTime(lifetime);
    expect(ended).toHaveBeenCalledWith(expect.stringMatching(/expired/), false);
    expect(p.disconnect).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

const primary = { role: "primary" as const, count: 0, digest: "a".repeat(64),
  repo: { id: 42, branch: "main", owner: "alice", name: "test-private" }, access: "example-token" };
async function connections(): Promise<ConnectionTransfer> {
  return { kind: "sync-v1", connections: [primary, {
    role: "backup", repo: await location({ kind: "s3", region: "us-east-1", url: "https://s3.example.test/demo" }),
    count: 0, digest: primary.digest, access: { kind: "s3", id: "test-key", secret: "example-secret" },
  }, {
    role: "backup", repo: await location({ kind: "drive", account: "123" }), count: 0, digest: primary.digest,
    access: { kind: "drive" },
  }] };
}

it("encrypts all destinations and tokens into a separate file usable only with the same vault key", async () => {
  const data = await connections();
  const file = await sealFile(key, data);
  const text = JSON.stringify(file);
  expect(text).not.toMatch(/example-|alice|123\/drive|s3.example|test-key|test-private/);
  expect((await sealFile(key, data)).iv).not.toBe(file.iv);
  expect(await openFile(other, text)).toEqual(data);
  const wrong = await openVaultKeys(await createVaultBackup());
  await expect(openFile(wrong.key, text)).rejects.toThrow();
  const modified = (file.ciphertext[0] === "A" ? "B" : "A") + file.ciphertext.slice(1);
  await expect(openFile(key, JSON.stringify({ ...file, ciphertext: modified }))).rejects.toThrow();
  await expect(openFile(key, JSON.stringify({ ...file, format: "keyvault-vault" }))).rejects.toThrow();
  await expect(openFile(key, "x".repeat(fileLimit + 1))).rejects.toThrow();
  await expect(openTransfer(other, pair, "secret", { type: "secret", data: file.ciphertext, iv: file.iv })).rejects.toThrow();
});

it("validates provider, endpoint and role before saving a transferred connection", async () => {
  const [, s3, drive] = (await connections()).connections;
  for (const rows of [[], [primary, primary], [s3, s3], [drive, primary], [{ ...primary, role: "backup" }],
    [{ ...s3, access: drive.access }], [{ ...s3, count: -1 }], [{ ...s3, digest: "bad" }],
    [{ ...s3, repo: { ...s3.repo, destination: { ...s3.repo.destination, url: "http://example.test" } } }]]) {
    expect(() => validateConnections({ kind: "sync-v1", connections: rows })).toThrow();
  }
  expect(validateConnections({ kind: "sync-v1", connections: [{ ...primary, unexpected: true }] }).connections)
    .toEqual([primary]);
});

it("sends just the selected backup and rejects a changed all-connections selection", async () => {
  const [, s3, drive] = (await connections()).connections;
  const point = { count: 0, digest: primary.digest, verified: {} };
  const config = { vault: "vault", repo: primary.repo, token: primary.access, checked: 0, point,
    backups: [s3, drive].map(row => ({ repo: row.repo, access: row.access as CloudAccess, point, checked: 0 })) };
  const { rows, complete } = listConnections(config);
  expect(complete).toBe(true);
  expect(rows.map(r => r.role)).toEqual(["primary", "backup", "backup"]);
  expect(rows[2].signIn).toBe(true);
  expect(JSON.stringify(rows)).not.toMatch(/example-token|example-secret|test-key/);
  local[primaryField] = await protect(primaryField, JSON.stringify(config));
  expect((await readConnections(primaryField, "vault", [rows[1]], false)).connections).toEqual([s3]);
  expect((await readConnections(primaryField, "vault", rows, true)).connections).toHaveLength(3);
  await expect(readConnections(primaryField, "vault", rows.slice(0, 2), true)).rejects.toThrow();
  await expect(readConnections(primaryField, "different", rows, true)).rejects.toThrow();
  expect(listConnections({ ...config, token: null }).complete).toBe(false);
});

it("stages connections outside the copyable inbox, blocks replacement and allows discard without contacting providers", async () => {
  const { p, control } = receiver();
  control.accept();
  await waitFor(() => expect(p.postMessage).toHaveBeenCalledTimes(2));
  const data = await connections();
  const packet = await sealTransfer(other, pair, "secret", data);
  expect(JSON.stringify(packet)).not.toMatch(/example-|test-private/);
  p.deliver(packet);
  await waitFor(() => expect(p.postMessage).toHaveBeenCalledTimes(3));
  p.deliver({ type: "done" });
  expect(local[inboxField]).toBeUndefined();
  expect(local[incomingConnectionsField]).toMatchObject({ sealed: 1 });
  expect(JSON.stringify(local)).not.toMatch(/example-|test-private/);
  expect(local[primaryField]).toBeUndefined();
  await expect(stageConnections("other", data, "file", () => {})).rejects.toThrow();
  render(<BrowserTransfer vaultKey={key}/>);
  click("Browser transfer");
  await screen.findByText("Review sync connections");
  expect(document.body.textContent).not.toMatch(/example-token|example-secret|test-key/);
  click("Discard connections");
  await screen.findByText("Pending connections discarded.");
  expect(permission).not.toHaveBeenCalled();
  expect(await incomingConnections().update(d => d.pending)).toBeUndefined();
});

it.each(["s3", "drive"])("requires approval before switching to a transferred %s primary and leaves settings alone if permission is denied", async kind => {
  const keys = await openVaultKeys(await createVaultBackup());
  const point = { count: 0, digest: primary.digest, verified: {} };
  const original = local[primaryField] = await protect(primaryField, JSON.stringify({
    repo: primary.repo, token: primary.access, checked: 0, point, vault: keys.scope.vault,
  }));
  const [, s3, drive] = (await connections()).connections;
  const [first, second] = kind === "s3" ? [s3, drive] : [drive, s3];
  const data: ConnectionTransfer = { kind: "sync-v1", connections: [{ ...first, role: "primary" }, second] };
  const restored = await openFile(keys.key, JSON.stringify(await sealFile(keys.key, data)));
  expect(restored).toEqual(data);
  await stageConnections(keys.scope.vault, restored, "browser", () => {});
  render(<BrowserTransfer vaultKey={keys.key} keys={keys}/>);
  click("Browser transfer");
  const approval = await screen.findByRole("checkbox", { name: "Change primary storage in this browser" });
  expect(button("Verify and apply")).toBeDisabled();
  expect(permission).not.toHaveBeenCalled();
  permission.mockResolvedValueOnce(false);
  fireEvent.click(approval);
  click("Verify and apply");
  await screen.findByText(/Allow access to the listed storage hosts/);
  expect(permission).toHaveBeenCalledWith({ origins: expect.arrayContaining([
    "https://s3.example.test/*", "https://www.googleapis.com/*",
  ]) });
  expect(local[primaryField]).toEqual(original);
  expect(await incomingConnections().update(d => d.pending?.item)).toEqual(data);
});

it("refuses a stale or mismatched draft before any storage provider request", async () => {
  const keys = await openVaultKeys(await createVaultBackup());
  await stageConnections("another-vault", await connections(), "file", () => {});
  const id = await incomingConnections().update(d => d.pending!.id);
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  await expect(applyConnections(keys, id, "github/42/main", () => true)).rejects.toThrow(/vault changed/);
  expect(network).not.toHaveBeenCalled();
  expect(local[primaryField]).toBeUndefined();
});

it("keeps the helper connected across settings refreshes and cancels on vault key change", async () => {
  const live = port();
  native.mockReturnValue(live);
  const view = render(<BrowserTransfer vaultKey={key} />);
  click("Browser transfer");
  click("Send");
  await screen.findByText("Connecting to the CLI…");
  view.rerender(<BrowserTransfer vaultKey={key} />);
  expect(live.disconnect).not.toHaveBeenCalled();
  view.rerender(<BrowserTransfer vaultKey={other} />);
  expect(live.disconnect).toHaveBeenCalledOnce();
  expect(button("Send")).toBeEnabled();
});
