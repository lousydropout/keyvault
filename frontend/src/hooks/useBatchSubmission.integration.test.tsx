import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBatchSubmission } from "./useBatchSubmission";

const env = vi.hoisted(() => ({
  address: "0x1111111111111111111111111111111111111111",
  chainId: 592,
  write: vi.fn(), receipt: vi.fn(), toast: vi.fn(),
}));
vi.mock("wagmi", () => {
  const wallet = { account: { address: env.address }, chain: { id: 592 }, writeContract: env.write };
  const client = { waitForTransactionReceipt: env.receipt };
  return {
    useAccount: () => ({ address: env.address }),
    useChainId: () => env.chainId,
    useWalletClient: () => {
      wallet.account.address = env.address;
      wallet.chain.id = env.chainId;
      return { data: wallet };
    },
    usePublicClient: () => client,
  };
});
vi.mock("@/config", () => ({
  abi: [],
  getContractAddress: (chain: number) => chain === 592
    ? "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    : "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
}));
vi.mock("./use-toast", () => ({ useToast: () => ({ toast: env.toast }) }));

function receive(ciphertexts = ["first"], chainId = 592, init: MessageEventInit = {}) {
  window.dispatchEvent(new MessageEvent("message", {
    origin: window.location.origin, source: window,
    data: { type: "FROM_EXTENSION", data: {
      address: "0x1111111111111111111111111111111111111111",
      chainId, startIndex: 0,
      encrypteds: ciphertexts.map((ciphertext) => ({ iv: "synthetic-iv:", ciphertext })),
    } },
    ...init,
  }));
}

function deferredReceipt() {
  let resolve!: (value: { status: string }) => void;
  const promise = new Promise<{ status: string }>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  env.address = "0x1111111111111111111111111111111111111111";
  env.chainId = 592;
  env.write.mockReset().mockResolvedValue("0xsynthetic-transaction");
  env.receipt.mockReset().mockResolvedValue({ status: "success" });
  env.toast.mockReset();
});

describe("extension message through real submission machine", () => {
  it("resetting a blocked request allows the next request to proceed", async () => {
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive(["blocked"], 8453));
    expect(result.current.isBlocked).toBe(true);
    await act(async () => receive(["next"]));
    await act(async () => result.current.reset());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
    expect(env.write.mock.calls[0][0].args).toEqual([["synthetic-iv:next"]]);
  });

  it("submits the exact ciphertext to the matching chain contract", async () => {
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
    expect(env.write).toHaveBeenCalledWith(expect.objectContaining({
      address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      functionName: "storeEntries", args: [["synthetic-iv:first"]],
    }));
    expect(result.current.submitted).toBe(1);
  });

  it("uses the requested chain's contract after the wallet switches chains", async () => {
    const { result, rerender } = renderHook(() => useBatchSubmission());
    await act(async () => receive(["base-record"], 8453));
    expect(result.current.isBlocked).toBe(true);
    expect(env.write).not.toHaveBeenCalled();
    env.chainId = 8453;
    rerender();
    await waitFor(() => expect(env.write).toHaveBeenCalledOnce());
    expect(env.write).toHaveBeenCalledWith(expect.objectContaining({
      address: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      args: [["synthetic-iv:base-record"]],
    }));
  });

  it("accepts a distinct request with the same size after completion", async () => {
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive(["first"]));
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    await act(async () => receive(["second"]));
    await waitFor(() => expect(env.write).toHaveBeenCalledTimes(2));
    expect(env.write).toHaveBeenLastCalledWith(expect.objectContaining({ args: [["synthetic-iv:second"]] }));
  });

  it.each([
    ["foreign origin", { origin: "https://untrusted.example" }],
    ["missing window source", { source: null }],
  ] as const)("rejects a message with %s", async (_, init) => {
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive(["untrusted"], 592, init));
    expect(env.write).not.toHaveBeenCalled();
    expect(result.current.total).toBe(0);
  });

  it("keeps rejected work and retries the same payload", async () => {
    env.write.mockRejectedValueOnce(new Error("User rejected request"));
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.remaining).toBe(1);
    expect(result.current.submitted).toBe(0);
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write.mock.calls[1][0].args).toEqual(env.write.mock.calls[0][0].args);
  });

  it("retains multiple requests received while a transaction is in flight", async () => {
    const receipt = deferredReceipt();
    env.receipt.mockReturnValueOnce(receipt.promise);
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive(["first"]));
    await waitFor(() => expect(env.receipt).toHaveBeenCalledOnce());
    await act(async () => { receive(["second"]); receive(["third"]); });
    expect(env.write).toHaveBeenCalledOnce();
    await act(async () => receipt.resolve({ status: "success" }));
    await waitFor(() => expect(env.write).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write.mock.calls.map(([call]) => call.args)).toEqual([
      [["synthetic-iv:first"]], [["synthetic-iv:second"]], [["synthetic-iv:third"]],
    ]);
  });

  it("revalidates the wallet before retrying a rejected request", async () => {
    env.write.mockRejectedValueOnce(new Error("User rejected request"));
    const { result, rerender } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isError).toBe(true));
    env.address = "0x2222222222222222222222222222222222222222";
    rerender();
    await act(async () => result.current.retry());
    expect(env.write).toHaveBeenCalledOnce();
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.remaining).toBe(1);
  });

  it("pauses later batches when the wallet disconnects", async () => {
    const receipt = deferredReceipt();
    env.receipt.mockReturnValueOnce(receipt.promise);
    const { result, rerender } = renderHook(() => useBatchSubmission());
    await act(async () => receive(Array.from({ length: 21 }, (_, i) => `record-${i}`)));
    await waitFor(() => expect(env.receipt).toHaveBeenCalledOnce());
    env.address = "";
    rerender();
    await act(async () => receipt.resolve({ status: "success" }));
    expect(env.write).toHaveBeenCalledOnce();
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.remaining).toBe(1);
  });

  it("does not acknowledge a transaction until its receipt succeeds", async () => {
    const receipt = deferredReceipt();
    env.receipt.mockReturnValueOnce(receipt.promise);
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(env.receipt).toHaveBeenCalledOnce());
    expect(result.current.isSubmitting).toBe(true);
    expect(result.current.remaining).toBe(1);
    expect(result.current.submitted).toBe(0);
    await act(async () => receipt.resolve({ status: "success" }));
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
  });

  it("retains the queue when the receipt reports a revert", async () => {
    env.receipt.mockResolvedValueOnce({ status: "reverted" });
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.remaining).toBe(1);
    expect(result.current.submitted).toBe(0);
  });

  it("pauses later batches if the wallet account changes during confirmation", async () => {
    const receipt = deferredReceipt();
    env.receipt.mockReturnValueOnce(receipt.promise);
    const { result, rerender } = renderHook(() => useBatchSubmission());
    await act(async () => receive(Array.from({ length: 21 }, (_, i) => `record-${i}`)));
    await waitFor(() => expect(env.receipt).toHaveBeenCalledOnce());
    env.address = "0x2222222222222222222222222222222222222222";
    rerender();
    await act(async () => receipt.resolve({ status: "success" }));
    expect(env.write).toHaveBeenCalledOnce();
    expect(result.current.remaining).toBe(1);
    expect(result.current.isBlocked).toBe(true);
  });
});
