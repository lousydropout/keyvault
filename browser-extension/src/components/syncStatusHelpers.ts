import type { ChainSyncStatus } from "@/machines/multiChainSync.machine";

export const multiChainSyncHelpers = {
  /**
   * Get status display text for a chain.
   */
  getStatusText: (status: ChainSyncStatus): string => {
    if (status.status === "up-to-date") {
      return "Count only · unverified";
    }
    const entries = status.behind === 1 ? "entry" : "entries";
    return `${status.behind} ${entries} behind`;
  },

  /**
   * Determine if sync button should be disabled for a chain.
   */
  isSyncDisabled: (
    status: ChainSyncStatus | undefined,
    isSyncing: boolean
  ): boolean => {
    if (!status) return true;
    if (isSyncing) return true;
    return status.status === "up-to-date";
  },

  /**
   * Get status indicator color class.
   */
  getStatusColorClass: (status: ChainSyncStatus | undefined): string => {
    if (!status) return "bg-gray-400";
    return status.status === "up-to-date" ? "bg-slate-400" : "bg-yellow-500";
  },

  /**
   * Get status text color class.
   */
  getStatusTextColorClass: (status: ChainSyncStatus | undefined): string => {
    if (!status) return "text-gray-400";
    return status.status === "up-to-date" ? "text-slate-300" : "text-yellow-400";
  },
};
