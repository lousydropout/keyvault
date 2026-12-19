import { createEffect, createMemo, createSignal } from "solid-js";
import type { Hex } from "viem";
import { createOperation } from "@/components/solidActor";
import { createSessionGuard } from "@/components/solidStore";
import { discoverAccounts } from "@/utils/discoverAccounts";
import { getSourceChainFromAccounts, type SourceChainInfo } from "@/utils/sourceChainUtils";

// Only the wallet dashboard owns this operation. Changing the wallet or
// network list invalidates a response even if the previous RPC finishes last.
export function createSourceChain(wallet: () => string, enabled: () => number[], saveCount: (count: number) => Promise<void>) {
  const active = createSessionGuard();
  const { begin, done, busy } = createOperation();
  const [source, setSource] = createSignal<SourceChainInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const identity = createMemo(() => JSON.stringify([wallet(), enabled()]));
  let request: symbol | undefined;

  async function refresh() {
    const ids = enabled();
    if (!active() || !wallet() || !ids.length || !begin()) return;
    const id = request = Symbol();
    setError(null);
    try {
      const result = await discoverAccounts(wallet() as Hex, ids);
      if (!active() || request !== id) return;
      const selected = getSourceChainFromAccounts(result.accounts, ids);
      if (selected) await saveCount(selected.numEntries);
      if (!active() || request !== id) return;
      setSource(selected);
      if (!selected) setError("No chains found with data");
    } catch (cause) {
      if (!active() || request !== id) return;
      setError(cause instanceof Error ? cause.message : "Discovery failed");
      setSource(null);
    } finally {
      if (request === id) {
        request = undefined;
        done();
      }
    }
  }

  createEffect(identity, () => {
    setSource(null);
    setError(null);
    void refresh();
    return () => {
      request = undefined;
      done();
    };
  });
  return { source, error, busy, refresh };
}
