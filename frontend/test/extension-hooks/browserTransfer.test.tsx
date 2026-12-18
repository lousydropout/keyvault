import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { local, storage } from "./vaultFixture";
import { button, click, startVault } from "./panelFixture";
import { BrowserTransfer } from "@/side_panel/BrowserTransfer";
import { closeVault, inboxField } from "@/utils/localVault";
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
