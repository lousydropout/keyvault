import { createEffect, createMemo, createSignal } from "solid-js";
import type { Hex } from "viem";
import { createOperation } from "@/components/solidActor";
import { createSessionGuard } from "@/components/solidStore";
import { discoverAccounts } from "@/utils/discoverAccounts";
import { getSourceChainFromAccounts, type SourceChainInfo } from "@/utils/sourceChainUtils";

// Only the wallet dashboard owns this operation. Changing the wallet or
// network list invalidates a response even if the previous RPC finishes last.
export function createSourceChain(wallet: () => string, enabled: () => number[], saveCount: (count: number) => Promise<void>,
  load?: (source: SourceChainInfo, current: () => boolean) => Promise<void>) {
  const active = createSessionGuard();
  const { begin, done, busy } = createOperation();
  const [source, setSource] = createSignal<SourceChainInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const identity = createMemo(() => JSON.stringify([wallet(), enabled()]));
  let request: symbol | undefined;

  async function refresh(manual = false) {
    const ids = enabled();
    if (!active() || !wallet() || !ids.length || !begin()) {
      if (manual) throw new Error("No network available or check already running");
      return;
    }
    const id = request = Symbol();
    const current = () => active() && request === id;
    setError(null);
    try {
      const result = await discoverAccounts(wallet() as Hex, ids);
      if (!active() || request !== id) return;
      const selected = getSourceChainFromAccounts(result.accounts, ids);
      if (!selected && result.errors.length) throw new Error("Could not check enabled chains");
      if (selected) {
        if (load) await load(selected, current);
        if (current()) await saveCount(selected.numEntries);
      }
      if (!active() || request !== id) return;
      setSource(selected);
    } catch (cause) {
      if (!active() || request !== id) return;
      setError(cause instanceof Error ? cause.message : "Discovery failed");
      setSource(null);
      if (manual) throw cause;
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
