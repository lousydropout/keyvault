import { PublicationRecovery } from "@/components/PublicationRecovery";
import { useRef } from "react";
import { MultiChainSync } from "@/components/MultiChainSync";
import { GitHubSync } from "@/components/GitHubSync";
import { useBrowserStoreLocal, useStoreSelection } from "@/hooks/useBrowserStore";
import { ENCRYPTEDS, PENDING_CREDS } from "@/constants/hookVariables";
import { Encrypted } from "@/utils/encryption";
import { Cred } from "@/utils/credentials";

const countRows = (rows: Cred[]) => rows.length;

type SyncProps = {
  cryptoKey: CryptoKey | null;
};

/**
 * Sync page component.
 *
 * Displays per-chain sync status for all enabled chains, followed by a
 * "GitHub Repositories" section for any configured GitHub repo sync targets.
 * Users can push credentials to any target that is behind.
 * Localhost is hidden when devMode is off.
 *
 * The "Refresh Status" button in the chain section also triggers DISCOVER
 * on the GitHub sync section via a stored callback ref.
 */
export const Sync = ({ cryptoKey }: SyncProps) => {
  const [encrypteds, , encryptedsLoaded, historyError] = useBrowserStoreLocal<Encrypted[]>(ENCRYPTEDS, []);
  const [pendingCount = 0, , pendingLoaded, pendingError] = useStoreSelection(PENDING_CREDS, [], countRows);
  const [devMode] = useBrowserStoreLocal<boolean>("devMode", false);

  // GitHubSync registers its triggerDiscover function here so the chain
  // section's "Refresh Status" button can also refresh GitHub statuses.
  const githubDiscoverRef = useRef<(() => void) | undefined>(undefined);

  const handleGitHubRefresh = () => {
    githubDiscoverRef.current?.();
  };

  const handleGitHubRefreshRequest = (triggerDiscover: () => void) => {
    githubDiscoverRef.current = triggerDiscover;
  };

  // Discovery must include the pending count on its first run.
  if (pendingError || historyError) return <p role="alert" className="page">Unable to load sync data.</p>;
  if (!pendingLoaded || !encryptedsLoaded) return <p className="page" role="status">Loading sync data…</p>;

  return (
    <main className="page">
      <div className="space-y-1">
        <h2 className="text-lg">Manual uploads</h2>
        <p className="hint">{pendingCount
          ? pendingCount + (pendingCount === 1 ? " change" : " changes") + " awaiting blockchain confirmation"
          : "No pending local changes"}</p>
      </div>
      <PublicationRecovery cryptoKey={cryptoKey} />
      <MultiChainSync
        sourceEncrypteds={encrypteds}
        devMode={devMode}
        pendingCount={pendingCount}
        cryptoKey={cryptoKey}
        onRefreshGitHub={handleGitHubRefresh}
      />
      <GitHubSync
        sourceEncrypteds={encrypteds}
        encryptedsLoaded={encryptedsLoaded}
        pendingCount={pendingCount}
        cryptoKey={cryptoKey}
        onRefreshRequest={handleGitHubRefreshRequest}
      />
    </main>
  );
};
