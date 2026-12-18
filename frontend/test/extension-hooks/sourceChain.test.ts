import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useSourceChain } from "@/hooks/useSourceChain";
import { DASHBOARD, SETUP_ENCRYPTION_KEY } from "@/constants/steps";
import type { DiscoveryResult } from "@/utils/discoverAccounts";

const mock = vi.hoisted(() => ({
  wallet: "0xa", discover: vi.fn<() => Promise<DiscoveryResult>>(), count: vi.fn(),
}));
vi.mock("@/hooks/useBrowserStore", () => ({
  useBrowserStoreLocal: (key: string) => [key === "pubkey" ? mock.wallet : false, mock.count],
}));
vi.mock("@/hooks/useEnabledChains", () => ({
  useEnabledChains: () => ({ enabledChainIds: [8453], hasLoaded: true }),
}));
vi.mock("@/utils/discoverAccounts", () => ({ discoverAccounts: mock.discover }));

function found(numEntries: number): DiscoveryResult {
  return { accounts: [{ chainId: 8453, chainName: "Base", numEntries }], allChains: [], errors: [] };
}

beforeEach(() => {
  mock.wallet = "0xa";
  mock.count.mockReset();
  mock.discover.mockReset().mockResolvedValue(found(2));
});

it("rediscovers the same wallet after reopening the panel", async () => {
  for (let i = 0; i < 2; i++) {
    const hook = renderHook(() => useSourceChain());
    await waitFor(() => expect(hook.result.current.sourceChainId).toBe(8453));
    hook.unmount();
  }
  expect(mock.discover).toHaveBeenCalledTimes(2);
});

it("skips discovery during key setup and supports a manual retry after failure", async () => {
  mock.discover.mockRejectedValueOnce(Error("offline"));
  const hook = renderHook((step: number) => useSourceChain({ step }), { initialProps: SETUP_ENCRYPTION_KEY as number });
  expect(mock.discover).not.toHaveBeenCalled();
  hook.rerender(DASHBOARD);
  await waitFor(() => expect(hook.result.current.error).toBe("offline"));
  await act(() => hook.result.current.discoverSourceChain());
  expect(hook.result.current.error).toBeNull();
  expect(hook.result.current.sourceChainId).toBe(8453);
});

it("prevents duplicate lookups and ignores a late result for the previous wallet", async () => {
  let resolve!: (value: DiscoveryResult) => void;
  mock.discover.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const hook = renderHook(() => useSourceChain());
  await act(() => hook.result.current.discoverSourceChain());
  expect(mock.discover).toHaveBeenCalledTimes(1);
  mock.wallet = "0xb";
  hook.rerender();
  await waitFor(() => expect(hook.result.current.sourceChain?.numEntries).toBe(2));
  await act(async () => { resolve(found(7)); });
  expect(mock.count).toHaveBeenCalledTimes(1);
  expect(mock.count).toHaveBeenCalledWith(2);
  expect(hook.result.current.sourceChain?.numEntries).toBe(2);
  expect(hook.result.current.isDiscovering).toBe(false);
});
