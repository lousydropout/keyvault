import { encodeFunctionData } from "viem";
import { keyvaultAbi } from "../keyvault.abi";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBatchSubmission } from "./useBatchSubmission";

const env = vi.hoisted(() => ({
  address: "0x1111111111111111111111111111111111111111",
  chainId: 592,
  read: vi.fn(), finalized: true, receiptCount: undefined as bigint | undefined, write: vi.fn(), receipt: vi.fn(), toast: vi.fn(),
}));
vi.mock("wagmi", () => {
  const wallet = { account: { address: env.address }, chain: { id: 592 }, writeContract: env.write };
  const call = () => env.write.mock.calls.at(-1)![0];
  const sender = "0x1111111111111111111111111111111111111111";
  const client = {
    getChainId: async () => env.chainId,
    waitForTransactionReceipt: async ({ hash }: { hash: string }) => ({
      transactionHash: hash, blockHash: "block", blockNumber: 5n, from: sender, to: call().address,
      ...await env.receipt({ hash }),
    }),
    getTransaction: async ({ hash }: { hash: string }) => ({
      hash, blockHash: "block", from: sender, to: call().address,
      input: hash === "0x" + "f".repeat(64) ? "0x" : encodeFunctionData({ abi: keyvaultAbi, functionName: "storeEntries", args: call().args }),
    }),
    getBlock: async () => ({ hash: "block", number: env.finalized ? 5n : 4n }),
    readContract: env.read,
  };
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
  localStorage.clear();
  Object.defineProperty(navigator, "locks", { configurable: true, value: {
    request: (_key: string, run: () => Promise<unknown>) => run(),
  } });
  env.finalized = true;
  env.receiptCount = undefined;
  env.read.mockReset().mockImplementation(async ({ functionName, blockNumber }) => {
    if (functionName === "numEntries" && blockNumber === undefined) return 0n;
    const entries = env.write.mock.calls.at(-1)![0].args[0];
    return functionName === "numEntries" ? env.receiptCount ?? BigInt(entries.length) : entries;
  });
  env.write.mockReset().mockResolvedValue("0x" + "1".repeat(64));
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
    const refusal = Object.assign(new Error("Provider call data: synthetic request"), { code: 4001 });
    env.write.mockRejectedValueOnce(Object.assign(new Error("Wallet wrapper: synthetic details"), { cause: refusal }));
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe("Wallet request rejected. Check the account and network before retrying.");
    expect(env.write).toHaveBeenCalledOnce();
    expect(result.current.remaining).toBe(1);
    expect(result.current.submitted).toBe(0);
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write.mock.calls[1][0].args).toEqual(env.write.mock.calls[0][0].args);
  });

  it("keeps provider diagnostics out of confirmation errors and retries the saved hash", async () => {
    env.receipt.mockRejectedValueOnce(new Error("Broadcast status unknown. Provider payload: synthetic"));
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe("Could not verify this batch. Check your wallet activity and network before retrying.");
    expect(result.current.remaining).toBe(1);
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
    expect(env.receipt).toHaveBeenCalledTimes(2);
  });

  it("treats a malformed wallet reply as unresolved and never displays or resends it", async () => {
    env.write.mockResolvedValueOnce("unverified provider payload");
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.error).toMatch(/^Broadcast status unknown/));
    expect(result.current.error).not.toContain("provider payload");
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.error).toMatch(/^Broadcast status unknown/));
    expect(env.write).toHaveBeenCalledOnce();
    expect(env.receipt).not.toHaveBeenCalled();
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
    env.write.mockRejectedValueOnce(Object.assign(new Error("User rejected request"), { code: 4001 }));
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

describe("durable publication checkpoints", () => {
  it("resumes the exact batch after reload without a second wallet request", async () => {
    env.receipt.mockRejectedValueOnce(new Error("RPC unavailable"));
    const first = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(first.result.current.isError).toBe(true));
    first.unmount();
    const next = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(next.result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
    expect(env.receipt).toHaveBeenCalledTimes(2);
  });

  it("blocks an uncertain wallet response until the user supplies a hash", async () => {
    env.write.mockRejectedValueOnce(new Error("Transport lost"));
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.isError).toBe(true));
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
    await expect(result.current.recover("0x" + "f".repeat(64))).rejects.toThrow("does not match");
    await act(async () => result.current.recover("0x" + "2".repeat(64)));
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
  });

  it("waits for finality and exact read-back without resending", async () => {
    env.finalized = false;
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive());
    await waitFor(() => expect(result.current.error).toMatch(/finality/));
    env.finalized = true;
    env.read.mockResolvedValueOnce(["unrelated"]);
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.error).toMatch(/records differ/));
    expect(result.current.submitted).toBe(0);
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
  });

  it("keeps the saved hash when the receipt block count contradicts the returned entries", async () => {
    env.receiptCount = 1n;
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => receive(["first", "second"]));
    await waitFor(() => expect(result.current.error).toMatch(/count/));
    expect(result.current.submitted).toBe(0);
    env.receiptCount = 2n;
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write).toHaveBeenCalledOnce();
  });

  it("forwards a versioned entry intact and rejects conflicting transport fields", async () => {
    const binding = JSON.stringify(["keyvault-sync", 1, crypto.randomUUID(), 1, crypto.randomUUID(), crypto.randomUUID(), []]);
    const iv = "abcdefghijklmnop";
    const wire = JSON.stringify([binding, iv, "YWJj"]);
    const { result } = renderHook(() => useBatchSubmission());
    const send = (ciphertext: string) => receive([], 592, { data: { type: "FROM_EXTENSION", data: {
      address: env.address, chainId: 592, startIndex: 0, encrypteds: [{ iv, ciphertext, wire }],
    } } });
    await act(async () => send("other"));
    expect(env.write).not.toHaveBeenCalled();
    await act(async () => send("YWJj"));
    await waitFor(() => expect(result.current.isCompleted).toBe(true));
    expect(env.write.mock.calls[0][0].args).toEqual([[wire]]);
  });
});

describe("extension publication bridge", () => {
  const publicationId = crypto.randomUUID();
  function bridge(resumeOnly: boolean) {
    receive([], 592, { data: { type: "FROM_EXTENSION", data: {
      address: env.address, chainId: 592, startIndex: 0, publicationId, resumeOnly,
      encrypteds: [{ iv: "synthetic-iv:", ciphertext: "frozen" }],
    } } });
  }

  it("acknowledges readiness and reports the checkpoint hash before finality", async () => {
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    try {
      env.finalized = false;
      const { result } = renderHook(() => useBatchSubmission());
      await act(async () => receive([], 592, { data: {
        type: "FROM_EXTENSION", action: "publicationProbe", data: { publicationId },
      } }));
      expect(post).toHaveBeenCalledWith({ type: "KEYVAULT_READY", publicationId }, location.origin);
      expect(env.write).not.toHaveBeenCalled();
      await act(async () => bridge(false));
      await waitFor(() => expect(result.current.error).toMatch(/finality/));
      expect(post).toHaveBeenCalledWith({ type: "KEYVAULT_SUBMITTED", publicationId,
        hash: "0x" + "1".repeat(64) }, location.origin);
    } finally { post.mockRestore(); }
  });

  it("does not sign at a shifted index after a wallet refusal", async () => {
    env.write.mockRejectedValueOnce(Object.assign(new Error("User rejected request"), { code: 4001 }));
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => bridge(false));
    await waitFor(() => expect(result.current.isError).toBe(true));
    // A second browser published while the first user was deciding.
    env.read.mockResolvedValueOnce(1n);
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(env.write).toHaveBeenCalledTimes(1);
    expect(result.current.error).toMatch(/history changed/i);
    expect(result.current.remaining).toBe(1);
  });

  it("never silently signs again after losing the website checkpoint", async () => {
    const { result } = renderHook(() => useBatchSubmission());
    await act(async () => bridge(true));
    await waitFor(() => expect(result.current.error).toMatch(/Broadcast status unknown/));
    expect(env.write).not.toHaveBeenCalled();
  });
});
