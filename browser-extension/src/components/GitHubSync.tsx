import { useOperation } from "../hooks/useOperation";
import { SettingsGroup } from "./SettingsGroup";
import { SyncStatus } from "./SyncStatus";
import { Github } from "lucide-react";
import { useMachine } from "@xstate/react";
import { useCallback, useEffect, useState } from "react";
import { useGitHubRepos } from "@/hooks/useGitHubRepos";
import { githubSyncMachine } from "@/machines/githubSync.machine";
import { Encrypted } from "@/utils/encryption";
import { preparePending } from "@/utils/loginIndex";
import { GitHubSyncView } from "@/components/GitHubSyncView";

type GitHubSyncProps = {
  sourceEncrypteds: Encrypted[];
  encryptedsLoaded: boolean;
  pendingCount: number;
  cryptoKey: CryptoKey | null;
  onRefreshRequest: (triggerDiscover: () => void) => void;
};

export function GitHubSync({ sourceEncrypteds, encryptedsLoaded, pendingCount, cryptoKey, onRefreshRequest }: GitHubSyncProps) {
  const { githubRepos, hasLoaded } = useGitHubRepos();
  const [state, send] = useMachine(githubSyncMachine, { input: { githubRepos } });
  const { busy: preparing, begin, done } = useOperation();
  const [error, setError] = useState("");
  const hasPendingCreds = pendingCount > 0;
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
    if (!begin()) return;
    try {
      const newEntries = await preparePending(cryptoKey, pendingCount);
      send({ type: "SYNC", targetUrl, confirmedEntries: sourceEncrypteds, newEntries });
    } catch { setError("Could not encrypt this backup. Check your vault key."); }
    finally { done(); }
  }

  if (!hasLoaded || !githubRepos.length) return null;
  const busy = preparing || state.matches("discovering") || state.matches("syncing");
  const unavailable = error || state.context.error || githubRepos.some(repo => !state.context.repoStatuses.has(repo.url));
  const behind = [...state.context.repoStatuses.values()].some(item => item.status === "behind");
  return <SettingsGroup title="GitHub backups" icon={Github} detail={
    <SyncStatus tone={busy ? "working" : unavailable || behind ? "warning" : "active"}>
      {busy ? "Checking…" : unavailable ? "Needs attention" : behind ? "Upload pending" : "Manual uploads"}
    </SyncStatus>}>
    <GitHubSyncView hideTitle
    repoNames={new Map(githubRepos.map(repo => [repo.url, repo.name]))}
    repoStatuses={state.context.repoStatuses}
    isDiscovering={state.matches("discovering")}
    isSyncing={preparing || state.matches("syncing")}
    syncTargetUrl={state.context.syncTargetUrl}
    pushComplete={state.matches("success")}
    error={error || state.context.error}
    onPush={push} onRetry={discover} />
  </SettingsGroup>;
}
