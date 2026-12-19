import { describe, it, expect } from "bun:test";
import { chainSelectionHelpers } from "../../utils/chainSelection";
import { getSourceChainFromAccounts } from "../../utils/sourceChainUtils";
import { ChainAccountInfo } from "@/utils/discoverAccounts";
import { astar, base, hardhat } from "viem/chains";

describe("chainSelectionHelpers", () => {
  const multipleChains: ChainAccountInfo[] = [
    { chainId: astar.id, chainName: "Astar", numEntries: 5 },
    { chainId: base.id, chainName: "Base", numEntries: 10 },
    { chainId: hardhat.id, chainName: "Localhost", numEntries: 3 },
  ];

  describe("toggleChainInSet", () => {
    it("adds chain ID to set when not present", () => {
      const current = new Set<number>([astar.id]);
      const result = chainSelectionHelpers.toggleChainInSet(current, base.id);

      expect(result.has(astar.id)).toBe(true);
      expect(result.has(base.id)).toBe(true);
      expect(result.size).toBe(2);
    });

    it("removes chain ID from set when already present", () => {
      const current = new Set<number>([astar.id, base.id]);
      const result = chainSelectionHelpers.toggleChainInSet(current, astar.id);

      expect(result.has(astar.id)).toBe(false);
      expect(result.has(base.id)).toBe(true);
      expect(result.size).toBe(1);
    });

    it("does not mutate original set", () => {
      const current = new Set<number>([astar.id]);
      const result = chainSelectionHelpers.toggleChainInSet(current, base.id);

      expect(current.size).toBe(1);
      expect(result.size).toBe(2);
    });
  });

  describe("canContinue", () => {
    it("returns false when no chains selected", () => {
      expect(chainSelectionHelpers.canContinue(0)).toBe(false);
    });

    it("returns true when at least one chain selected", () => {
      expect(chainSelectionHelpers.canContinue(1)).toBe(true);
    });

    it("returns true when multiple chains selected", () => {
      expect(chainSelectionHelpers.canContinue(3)).toBe(true);
    });
  });

  describe("getInitialSelection", () => {
    it("returns all chain IDs for multiple chains", () => {
      const result = chainSelectionHelpers.getInitialSelection(multipleChains);

      expect(result.size).toBe(3);
      expect(result.has(astar.id)).toBe(true);
      expect(result.has(base.id)).toBe(true);
      expect(result.has(hardhat.id)).toBe(true);
    });

    it("returns single chain ID for single chain", () => {
      const singleChain = [{ chainId: base.id, chainName: "Base", numEntries: 10 }];
      const result = chainSelectionHelpers.getInitialSelection(singleChain);

      expect(result.size).toBe(1);
      expect(result.has(base.id)).toBe(true);
    });

    it("returns empty set for empty array", () => {
      const result = chainSelectionHelpers.getInitialSelection([]);
      expect(result.size).toBe(0);
    });
  });

  describe("getSelectionSummary", () => {
    it("shows correct summary for multiple chains", () => {
      const result = chainSelectionHelpers.getSelectionSummary(2, 3);
      expect(result).toBe("2 of 3 chains selected");
    });

    it("shows correct summary for single chain", () => {
      const result = chainSelectionHelpers.getSelectionSummary(1, 1);
      expect(result).toBe("1 of 1 chain selected");
    });

    it("shows correct summary when none selected", () => {
      const result = chainSelectionHelpers.getSelectionSummary(0, 3);
      expect(result).toBe("0 of 3 chains selected");
    });
  });

  describe("source for the selection", () => {
    it.each([
      [[astar.id, base.id, hardhat.id], base.id],
      [[astar.id, hardhat.id], astar.id],
      [[hardhat.id], hardhat.id],
      [[], undefined],
      [[999999], undefined],
    ] as [number[], number | undefined][])("uses only enabled accounts in %j", (ids, expected) => {
      expect(getSourceChainFromAccounts(multipleChains, ids)?.chainId).toBe(expected);
    });
  });
});
