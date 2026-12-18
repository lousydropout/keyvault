import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOperation } from "./useOperation";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useEnabledChains } from "@/hooks/useEnabledChains";
import { PUBKEY, NUM_ENTRIES } from "@/constants/hookVariables";
import { SETUP_ENCRYPTION_KEY } from "@/constants/steps";
import { discoverAccounts } from "@/utils/discoverAccounts";
import { filterChainIdsByDevMode } from "@/utils/enabledChainsUtils";
import {
  SourceChainInfo,
  getSourceChainFromAccounts,
  getSourceDisplayText,
} from "@/utils/sourceChainUtils";
import { Hex } from "viem";

// Re-export for convenience
export type { SourceChainInfo } from "@/utils/sourceChainUtils";
export { getSourceChainFromAccounts } from "@/utils/sourceChainUtils";

export type UseSourceChainOptions = {
  /** Current app step - discovery is skipped during SETUP_ENCRYPTION_KEY */
  step?: number;
};

/**
 * Hook for managing the source chain (chain with most entries).
 *
 * On login, queries all enabled chains and determines which has the most entries.
 * This chain is used as the source for reading credentials.
 *
 * @param options.step - Current app step. Discovery is skipped during setup
 *   because encryptionKeySetup.tsx already handles discovery for all chains.
 */
export const useSourceChain = (options: UseSourceChainOptions = {}) => {
  const { step } = options;
  const { enabledChainIds, hasLoaded: enabledChainsLoaded } = useEnabledChains();
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [devMode] = useBrowserStoreLocal<boolean>("devMode", false);
  const [, setNumEntries] = useBrowserStoreLocal<number>(
    NUM_ENTRIES,
    -1
  );

  const [sourceChain, setSourceChain] = useState<SourceChainInfo | null>(null);
  const { busy: isDiscovering, begin, done } = useOperation();
  const request = useRef<symbol>();
  const [error, setError] = useState<string | null>(null);

  // Filter and memoize enabledChainIds - excludes localhost when devMode is off
  const stableEnabledChainIds = useMemo(() => {
    const filtered = filterChainIdsByDevMode(enabledChainIds, devMode);
    return filtered;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledChainIds.join(","), devMode]);

  const enabled = step !== SETUP_ENCRYPTION_KEY && enabledChainsLoaded && !!pubkey && stableEnabledChainIds.length > 0;
  const discoverSourceChain = useCallback(async () => {
    if (!enabled || !begin()) return;
    const id = request.current = Symbol();
    setError(null);
    try {
      const result = await discoverAccounts(pubkey as Hex, stableEnabledChainIds);
      if (request.current !== id) return;
      const source = getSourceChainFromAccounts(result.accounts, stableEnabledChainIds);
      setSourceChain(source);
      if (source) setNumEntries(source.numEntries);
      else setError("No chains found with data");
    } catch (err) {
      if (request.current !== id) return;
      setError(err instanceof Error ? err.message : "Discovery failed");
      setSourceChain(null);
    } finally {
      if (request.current === id) {
        request.current = undefined;
        done();
      }
    }
  }, [enabled, pubkey, stableEnabledChainIds, setNumEntries, begin, done]);

  // A previous panel or wallet can still have an RPC response in flight.
  // Scope the operation to this mounted panel and invalidate it on changes.
  useEffect(() => {
    setSourceChain(null);
    setError(null);
    void discoverSourceChain();
    return () => {
      request.current = undefined;
      done();
    };
  }, [discoverSourceChain, done]);

  return {
    sourceChain,
    sourceChainId: sourceChain?.chainId ?? null,
    isDiscovering,
    error,
    discoverSourceChain,
    sourceDisplayText: getSourceDisplayText(sourceChain),
  };
};
