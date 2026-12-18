import { describe, it, expect } from "bun:test";
import {
  multiChainSyncHelpers,
  ChainSyncRow,
  MultiChainSyncView,
} from "../MultiChainSyncView";
import { ChainSyncStatus } from "@/machines/multiChainSync.machine";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { astar, base } from "viem/chains";

/**
 * Tests for MultiChainSync component and its helper functions.
 *
 * Following the codebase patterns:
 * - Pure helper functions are tested directly
 * - Render the actual controls to check their labels and disabled states
 * - Tests focus on user-visible behavior and logic correctness
 */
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

const current: ChainSyncStatus = { numEntries: 10, status: "up-to-date", behind: 0 };
const behind: ChainSyncStatus = { numEntries: 5, status: "behind", behind: 5 };

describe("ChainSyncRow", () => {
  function row(props: Partial<ComponentProps<typeof ChainSyncRow>> = {}) {
    return renderToStaticMarkup(<ChainSyncRow chainId={astar.id} chainName="Astar"
      status={current} isSyncing={false} isCurrentSyncTarget={false}
      onOpenFrontend={() => {}} onPush={() => {}} {...props} />);
  }

  it("shows the correct name and chain identifier", () => {
    const html = row();
    expect(html).toContain('data-chain-id="' + astar.id + '"');
    expect(html).toContain("Astar");
  });

  it("disables both actions when the chain is up to date", () => {
    const html = row();
    expect(html).toContain("Count only · unverified");
    expect(html).toContain("bg-slate-400");
    expect(html.match(/<button[^>]+\sdisabled=/g)).toHaveLength(2);
  });

  it("enables Open and Push for a chain that is behind", () => {
    const html = row({ status: behind });
    expect(html).toContain("bg-yellow-500");
    expect(html).toContain(">Open</button>");
    expect(html).toContain(">Push</button>");
    expect(html).not.toMatch(/<button[^>]+\sdisabled=/);
  });

  it("disables both controls during a push and labels only the target as pushing", () => {
    const html = row({ status: behind, isSyncing: true, isCurrentSyncTarget: true });
    expect(html.match(/<button[^>]+\sdisabled=/g)).toHaveLength(2);
    expect(html).toContain("Pushing...");
    expect(row({ status: behind, isSyncing: true })).not.toContain("Pushing...");
  });
});

describe("MultiChainSyncView", () => {
  function panel(props: Partial<ComponentProps<typeof MultiChainSyncView>> = {}) {
    return renderToStaticMarkup(<MultiChainSyncView enabledChainIds={[astar.id, base.id]}
      chainStatuses={new Map<number, ChainSyncStatus>([[astar.id, current], [base.id, behind]])}
      isDiscovering={false} isSyncing={false} syncTargetChainId={null} error={null}
      onOpenFrontend={() => {}} onPush={() => {}} onRetry={() => {}} onDiscover={() => {}} {...props} />);
  }

  it("leads users to Settings when no chains are enabled", () => {
    const html = panel({ enabledChainIds: [] });
    expect(html).toContain("enable a chain in Settings");
    expect(html).not.toContain("data-chain-id");
  });

  it("disables refresh and hides stale rows during discovery", () => {
    const html = panel({ isDiscovering: true });
    expect(html).toContain('role="status">Checking chains');
    expect(html).toMatch(/<button[^>]+disabled/);
    expect(html).not.toContain("data-chain-id");
  });

  it("shows the discovery error with a retry button", () => {
    const html = panel({ error: "Failed to discover chains" });
    expect(html).toContain('role="alert">Failed to discover chains');
    expect(html).toContain(">Retry</button>");
  });

  it("renders a row for each enabled chain", () => {
    const html = panel();
    for (const id of [astar.id, base.id]) expect(html).toContain('data-chain-id="' + id + '"');
  });

  it("displays up-to-date status when both chains are current", () => {
    const html = panel({ chainStatuses: new Map([[astar.id, current], [base.id, current]]) });
    expect(html.match(/Count only · unverified/g)).toHaveLength(2);
  });

  it("displays the exact delta for a chain that is behind", () => {
    expect(panel()).toContain("5 entries behind");
  });
});
