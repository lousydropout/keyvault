import { Button } from "@/components/ui/button";
import { GitHubRepoSyncStatus } from "@/utils/github";
import { multiChainSyncHelpers } from "@/components/MultiChainSyncView";

/**
 * Props for GitHubSyncRow presentational component.
 */
type GitHubSyncRowProps = {
  repoUrl: string;
  repoName: string;
  status: GitHubRepoSyncStatus | undefined;
  isSyncing: boolean;
  isCurrentSyncTarget: boolean;
  pushComplete?: boolean;
  onPush: () => void;
};

/**
 * Returns the status display text for a GitHub repo sync status.
 *
 * Reuses `multiChainSyncHelpers` colour/text helpers since the
 * shape of `GitHubRepoSyncStatus` is identical to `ChainSyncStatus`.
 */
const getRepoStatusText = (status: GitHubRepoSyncStatus | undefined): string => {
  if (!status) return "Unavailable";
  return `${status.numEntries} ${status.numEntries === 1 ? "file" : "files"} on GitHub`;
};

/**
 * Presentational component for a single GitHub repository sync row.
 *
 * Mirrors `ChainSyncRow` layout: status dot, display name, file count,
 * and a Push button. The "Open" button is omitted because GitHub repos
 * have no associated dApp URL.
 */
export const GitHubSyncRow = ({
  repoUrl,
  repoName,
  status,
  isSyncing,
  isCurrentSyncTarget,
  pushComplete,
  onPush,
}: GitHubSyncRowProps) => {
  const statusText = pushComplete ? "Push complete" : getRepoStatusText(status);
  const colorClass = pushComplete ? "bg-green-500" : multiChainSyncHelpers.getStatusColorClass(status);
  const textColorClass = pushComplete ? "text-green-400" : multiChainSyncHelpers.getStatusTextColorClass(status);
  const isPushDisabled = pushComplete || multiChainSyncHelpers.isSyncDisabled(status, isSyncing);

  return (
    <div
      className="surface row"
      data-repo-url={repoUrl}
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className={`w-2 h-2 shrink-0 rounded-full ${colorClass}`} />
        <div>
          <div className="text-white font-medium">{repoName}</div>
          <div role="status" className={`text-[13px] ${textColorClass}`}>{statusText}</div>
        </div>
      </div>
      <Button
        variant="default"
        size="sm"
        onClick={onPush}
        disabled={isPushDisabled}
        className="shrink-0"
      >
        {isCurrentSyncTarget && isSyncing ? "Pushing..." : "Push"}
      </Button>
    </div>
  );
};

/**
 * Props for GitHubSyncView presentational component.
 */
export type GitHubSyncViewProps = {
  hideTitle?: boolean;
  repoNames: Map<string, string>;
  repoStatuses: Map<string, GitHubRepoSyncStatus>;
  isDiscovering: boolean;
  isSyncing: boolean;
  syncTargetUrl: string | null;
  pushComplete?: boolean;
  error: string | null;
  onPush: (repoUrl: string) => void;
  onRetry: () => void;
};

/**
 * Presentational wrapper for the GitHub Repositories section of the Sync tab.
 *
 * Renders a section header "GitHub Repositories" and a row for each
 * configured repo. Returns null when there are no repos to display.
 */
export const GitHubSyncView = ({
  hideTitle,
  repoNames,
  repoStatuses,
  isDiscovering,
  isSyncing,
  syncTargetUrl,
  pushComplete,
  error,
  onPush,
  onRetry,
}: GitHubSyncViewProps) => {
  const repoUrls = Array.from(repoNames.keys());

  if (repoUrls.length === 0) {
    return null;
  }

  return (
    <div className="w-full">
      {!hideTitle && <h2 className="mb-3">GitHub Repositories</h2>}

      {isDiscovering && (
        <p className="text-slate-400 text-sm mb-3">
          Discovering repository statuses...
        </p>
      )}

      {error && (
        <div className="mb-3">
          <p className="text-red-400 text-sm mb-2">{error}</p>
          <Button
            variant="default"
            size="sm"
            onClick={onRetry}
            className="shrink-0"
          >
            Retry
          </Button>
        </div>
      )}

      <p className="hint mb-2">Push requires a private, non-fork repository. File counts alone cannot verify the backup. To import these files, use GitHub → Restore in a new profile.</p>
      <p className="hint mb-3">Changes stay pending for the blockchain. Pushing again can create duplicates. Limit of 999 files per backup.</p>
      <div className="space-y-3">
        {repoUrls.map((url) => (
          <GitHubSyncRow
            key={url}
            repoUrl={url}
            repoName={repoNames.get(url) ?? url}
            status={repoStatuses.get(url)}
            isSyncing={isSyncing || isDiscovering}
            isCurrentSyncTarget={syncTargetUrl === url}
            pushComplete={pushComplete && syncTargetUrl === url}
            onPush={() => onPush(url)}
          />
        ))}
      </div>
    </div>
  );
};
