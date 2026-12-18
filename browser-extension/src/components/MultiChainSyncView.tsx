import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAIN_CONFIGS } from "@/constants/chains";
import { ChainSyncStatus } from "@/machines/multiChainSync.machine";

/**
 * Helper functions for MultiChainSync component.
 * Exported for testing.
 */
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

/**
 * Props for ChainSyncRow presentational component.
 */
type ChainSyncRowProps = {
  chainId: number;
  chainName: string;
  status: ChainSyncStatus | undefined;
  isSyncing: boolean;
  isCurrentSyncTarget: boolean;
  onOpenFrontend: () => void;
  onPush: () => void;
};

/**
 * Presentational component for a single chain's sync row.
 */
export const ChainSyncRow = ({
  chainId,
  chainName,
  status,
  isSyncing,
  isCurrentSyncTarget,
  onOpenFrontend,
  onPush,
}: ChainSyncRowProps) => {
  const statusText = status
    ? multiChainSyncHelpers.getStatusText(status)
    : "Unavailable";
  const colorClass = multiChainSyncHelpers.getStatusColorClass(status);
  const textColorClass = multiChainSyncHelpers.getStatusTextColorClass(status);
  const isPushDisabled = multiChainSyncHelpers.isSyncDisabled(status, isSyncing);

  return (
    <div
      className="surface row flex-wrap"
      data-chain-id={chainId}
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className={`w-2 h-2 shrink-0 rounded-full ${colorClass}`} />
        <div>
          <div className="text-white font-medium">{chainName}</div>
          <div className={`text-[13px] ${textColorClass}`}>{statusText}</div>
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenFrontend}
          disabled={isPushDisabled}
          className="px-2.5"
        >
          Open
        </Button>
        <Button
          variant="default"
          size="sm"
          onClick={onPush}
          disabled={isPushDisabled}
          className="px-2.5"
        >
          {isCurrentSyncTarget && isSyncing ? "Pushing..." : "Push"}
        </Button>
      </div>
    </div>
  );
};

/**
 * Props for MultiChainSyncView presentational component.
 */
export type MultiChainSyncViewProps = {
  enabledChainIds: number[];
  chainStatuses: Map<number, ChainSyncStatus>;
  isDiscovering: boolean;
  isSyncing: boolean;
  syncTargetChainId: number | null;
  error: string | null;
  onOpenFrontend: (chainId: number) => void;
  onPush: (chainId: number) => void;
  onRetry: () => void;
  onDiscover: () => void;
};

/**
 * Presentational component for the multi-chain sync view.
 */
export const MultiChainSyncView = ({
  enabledChainIds,
  chainStatuses,
  isDiscovering,
  isSyncing,
  syncTargetChainId,
  error,
  onOpenFrontend,
  onPush,
  onRetry,
  onDiscover,
}: MultiChainSyncViewProps) => {
  return <section className="space-y-3">
    <div className="row">
      <h2>Enabled chains</h2>
      <button className="text-action flex gap-1.5 items-center py-1" onClick={onDiscover} disabled={isDiscovering || isSyncing}>
        <RefreshCw size={14} />Refresh status
      </button>
    </div>
    {enabledChainIds.length > 0 && <p className="hint">Counts alone cannot verify history. Open the wallet page and choose Push. Keyvault checks the encrypted history before requesting wallet approval.</p>}
    {!enabledChainIds.length ? <p className="hint">To publish on-chain, enable a chain in Settings.</p> :
      isDiscovering ? <p className="hint" role="status">Checking chains…</p> :
      error ? <div className="surface space-y-2">
        <p role="alert">{error}</p>
        <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
      </div> :
      enabledChainIds.map(chainId => CHAIN_CONFIGS[chainId] && <ChainSyncRow
        key={chainId} chainId={chainId} chainName={CHAIN_CONFIGS[chainId].name}
        status={chainStatuses.get(chainId)} isSyncing={isSyncing}
        isCurrentSyncTarget={syncTargetChainId === chainId}
        onOpenFrontend={() => onOpenFrontend(chainId)} onPush={() => onPush(chainId)} />)}
  </section>;
};
