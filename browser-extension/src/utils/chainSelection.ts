import type { ChainAccountInfo } from "./discoverAccounts";

export const chainSelectionHelpers = {
  /**
   * Toggles a chain ID in the selection set.
   */
  toggleChainInSet: (current: Set<number>, chainId: number): Set<number> => {
    const updated = new Set(current);
    if (updated.has(chainId)) {
      updated.delete(chainId);
    } else {
      updated.add(chainId);
    }
    return updated;
  },

  /**
   * Checks if continue button should be enabled.
   */
  canContinue: (selectedCount: number): boolean => {
    return selectedCount > 0;
  },

  /**
   * Gets initial selection (all chains selected by default).
   */
  getInitialSelection: (chains: ChainAccountInfo[]): Set<number> => {
    return new Set(chains.map((chain) => chain.chainId));
  },

  /**
   * Gets selection summary text.
   */
  getSelectionSummary: (selectedCount: number, totalCount: number): string => {
    const chainWord = totalCount !== 1 ? "chains" : "chain";
    return `${selectedCount} of ${totalCount} ${chainWord} selected`;
  },
};
