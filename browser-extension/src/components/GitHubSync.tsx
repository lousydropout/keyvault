import { useMachine } from "@xstate/react";
import { useCallback, useEffect, useState } from "react";
import { useGitHubRepos } from "@/hooks/useGitHubRepos";
import { githubSyncMachine } from "@/machines/githubSync.machine";
import { Encrypted } from "@/utils/encryption";
import { Cred, encryptEntries } from "@/utils/credentials";
import { GitHubSyncView } from "@/components/GitHubSyncView";

type GitHubSyncProps = {
  sourceEncrypteds: Encrypted[];
  encryptedsLoaded: boolean;
  pendingCreds: Cred[];
  cryptoKey: CryptoKey | null;
  onRefreshRequest: (triggerDiscover: () => void) => void;
};

export function GitHubSync({ sourceEncrypteds, encryptedsLoaded, pendingCreds, cryptoKey, onRefreshRequest }: GitHubSyncProps) {
  const { githubRepos, hasLoaded } = useGitHubRepos();
  const [state, send] = useMachine(githubSyncMachine, { input: { githubRepos } });
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const hasPendingCreds = pendingCreds.length > 0;
  const discover = useCallback(() => {
    setError("");
    send({ type: "DISCOVER", localCredentialCount: sourceEncrypteds.length, hasPendingCreds, githubRepos });
  }, [githubRepos, sourceEncrypteds.length, hasPendingCreds, send]);

  useEffect(() => { onRefreshRequest(discover); }, [onRefreshRequest, discover]);
  useEffect(() => {
    if (hasLoaded && encryptedsLoaded && githubRepos.length) discover();
  }, [hasLoaded, encryptedsLoaded, githubRepos.length, discover]);

  // GitHub is a remote copy. Only a chain confirmation can retire pending changes.
  async function push(targetUrl: string) {
    if (preparing || !state.context.repoStatuses.has(targetUrl)) return;
    setError("");
    setPreparing(true);
    try {
      if (hasPendingCreds && !cryptoKey) throw new Error();
      const newEntries = hasPendingCreds && cryptoKey ? [await encryptEntries(cryptoKey, pendingCreds)] : [];
      send({ type: "SYNC", targetUrl, confirmedEntries: sourceEncrypteds, newEntries });
    } catch { setError("Could not encrypt this backup. Check your vault key."); }
    finally { setPreparing(false); }
  }

  return <GitHubSyncView
    repoNames={new Map(githubRepos.map(repo => [repo.url, repo.name]))}
    repoStatuses={state.context.repoStatuses}
    isDiscovering={state.matches("discovering")}
    isSyncing={preparing || state.matches("syncing")}
    syncTargetUrl={state.context.syncTargetUrl}
    pushComplete={state.matches("success")}
    error={error || state.context.error}
    onPush={push} onRetry={discover} />;
}
