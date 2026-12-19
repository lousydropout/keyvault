import "./vaultFixture";
import { waitFor } from "@testing-library/dom";
import { createSignal, flush } from "solid-js";
import { beforeEach, expect, it, vi } from "vitest";
import { createSourceChain } from "@/side_panel/sourceChain";
import type { DiscoveryResult } from "@/utils/discoverAccounts";
import { startVault } from "./panelFixture";
import { renderSolid } from "./solidFixture";

const mock = vi.hoisted(() => ({
  discover: vi.fn<() => Promise<DiscoveryResult>>(), count: vi.fn(),
}));
vi.mock("@/utils/discoverAccounts", () => ({ discoverAccounts: mock.discover }));

function found(numEntries: number): DiscoveryResult {
  return { accounts: [{ chainId: 8453, chainName: "Base", numEntries }], allChains: [], errors: [] };
}

beforeEach(async () => {
  await startVault();
  mock.count.mockReset();
  mock.discover.mockReset().mockResolvedValue(found(2));
});

function mount(initial = "0xa", load?: Parameters<typeof createSourceChain>[3]) {
  let source!: ReturnType<typeof createSourceChain>;
  const [wallet, setWallet] = createSignal(initial);
  const { unmount } = renderSolid(() => {
    source = createSourceChain(wallet, () => [8453], mock.count, load);
    return null;
  });
  return { ...source, unmount, change(value: string) { setWallet(value); flush(); } };
}

it("rediscovers the same wallet after reopening the panel", async () => {
  for (let i = 0; i < 2; i++) {
    const panel = mount();
    await waitFor(() => expect(panel.source()?.chainId).toBe(8453));
    panel.unmount();
  }
  expect(mock.discover).toHaveBeenCalledTimes(2);
});

it("skips discovery without a wallet and supports a manual retry after failure", async () => {
  mock.discover.mockRejectedValueOnce(Error("offline"));
  const panel = mount("");
  expect(mock.discover).not.toHaveBeenCalled();
  panel.change("0xb");
  await waitFor(() => expect(panel.error()).toBe("offline"));
  await panel.refresh();
  flush();
  expect(panel.error()).toBeNull();
  expect(panel.source()?.chainId).toBe(8453);
});

it("prevents duplicate lookups and ignores a late result for the previous wallet", async () => {
  let resolve!: (value: DiscoveryResult) => void;
  mock.discover.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const panel = mount();
  await panel.refresh();
  expect(mock.discover).toHaveBeenCalledTimes(1);
  panel.change("0xb");
  await waitFor(() => expect(panel.source()?.numEntries).toBe(2));
  resolve(found(7));
  await Promise.resolve();
  flush();
  expect(mock.count).toHaveBeenCalledTimes(1);
  expect(mock.count).toHaveBeenCalledWith(2);
  expect(panel.source()?.numEntries).toBe(2);
  expect(panel.busy()).toBe(false);
});

it("reports a failed manual load and saves the new count only after a verified retry", async () => {
  const load = vi.fn().mockResolvedValue(undefined);
  const panel = mount("0xa", load);
  await waitFor(() => expect(panel.source()?.numEntries).toBe(2));
  mock.discover.mockResolvedValue(found(3));
  load.mockRejectedValueOnce(Error("Incomplete chain history"));
  await expect(panel.refresh(true)).rejects.toThrow("Incomplete chain history");
  flush();
  expect(panel.error()).toBe("Incomplete chain history");
  expect(mock.count).toHaveBeenCalledTimes(1);
  await panel.refresh(true);
  flush();
  expect(panel.error()).toBeNull();
  expect(mock.count).toHaveBeenLastCalledWith(3);
  panel.unmount();
});
