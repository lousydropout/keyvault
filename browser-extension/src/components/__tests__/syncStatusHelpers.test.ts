import { describe, it, expect } from "bun:test";
import { multiChainSyncHelpers } from "../syncStatusHelpers";
import type { ChainSyncStatus } from "@/machines/multiChainSync.machine";

describe("multiChainSyncHelpers", () => {
  describe("getStatusText", () => {
    it("returns 'Count only · unverified' for up-to-date status", () => {
      const status: ChainSyncStatus = {
        numEntries: 10,
        status: "up-to-date",
        behind: 0,
      };
      expect(multiChainSyncHelpers.getStatusText(status)).toBe("Count only · unverified");
    });

    it("returns singular 'entry' for 1 entry behind", () => {
      const status: ChainSyncStatus = {
        numEntries: 9,
        status: "behind",
        behind: 1,
      };
      expect(multiChainSyncHelpers.getStatusText(status)).toBe("1 entry behind");
    });

    it("returns plural 'entries' for multiple behind", () => {
      const status: ChainSyncStatus = {
        numEntries: 5,
        status: "behind",
        behind: 5,
      };
      expect(multiChainSyncHelpers.getStatusText(status)).toBe("5 entries behind");
    });
  });

  describe("isSyncDisabled", () => {
    it("returns true when status is undefined", () => {
      expect(multiChainSyncHelpers.isSyncDisabled(undefined, false)).toBe(true);
    });

    it("returns true when syncing", () => {
      const status: ChainSyncStatus = {
        numEntries: 5,
        status: "behind",
        behind: 5,
      };
      expect(multiChainSyncHelpers.isSyncDisabled(status, true)).toBe(true);
    });

    it("returns true when chain is up-to-date", () => {
      const status: ChainSyncStatus = {
        numEntries: 10,
        status: "up-to-date",
        behind: 0,
      };
      expect(multiChainSyncHelpers.isSyncDisabled(status, false)).toBe(true);
    });

    it("returns false when chain is behind and not syncing", () => {
      const status: ChainSyncStatus = {
        numEntries: 5,
        status: "behind",
        behind: 5,
      };
      expect(multiChainSyncHelpers.isSyncDisabled(status, false)).toBe(false);
    });
  });

  describe("getStatusColorClass", () => {
    it("returns neutral styling for up-to-date status", () => {
      const status: ChainSyncStatus = {
        numEntries: 10,
        status: "up-to-date",
        behind: 0,
      };
      expect(multiChainSyncHelpers.getStatusColorClass(status)).toBe("bg-slate-400");
    });

    it("returns yellow for behind status", () => {
      const status: ChainSyncStatus = {
        numEntries: 5,
        status: "behind",
        behind: 5,
      };
      expect(multiChainSyncHelpers.getStatusColorClass(status)).toBe("bg-yellow-500");
    });

    it("returns gray for undefined status", () => {
      expect(multiChainSyncHelpers.getStatusColorClass(undefined)).toBe("bg-gray-400");
    });
  });

  describe("getStatusTextColorClass", () => {
    it("returns neutral styling text for up-to-date status", () => {
      const status: ChainSyncStatus = {
        numEntries: 10,
        status: "up-to-date",
        behind: 0,
      };
      expect(multiChainSyncHelpers.getStatusTextColorClass(status)).toBe(
        "text-slate-300"
      );
    });

    it("returns yellow text for behind status", () => {
      const status: ChainSyncStatus = {
        numEntries: 5,
        status: "behind",
        behind: 5,
      };
      expect(multiChainSyncHelpers.getStatusTextColorClass(status)).toBe(
        "text-yellow-400"
      );
    });
  });
});
