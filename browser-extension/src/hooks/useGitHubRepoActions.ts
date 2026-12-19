import { useCallback } from "react";
import { useStoreWriter } from "@/hooks/useBrowserStore";
import { GitHubRepo } from "@/utils/github";

const STORAGE_KEY = "githubRepos";

// The Settings host stays mounted while the wallet section is closed.
// Use a write-only hook so it never subscribes to the repository tokens.
export const useGitHubRepoActions = () => {
  const setGithubRepos = useStoreWriter<
    GitHubRepo[]
  >(STORAGE_KEY, []);

  const addRepo = useCallback(
    (repo: GitHubRepo) => {
      return setGithubRepos((current) => {
        // Deduplicate by URL — silently replace if already present
        const filtered = current.filter((r) => r.url !== repo.url);
        return [...filtered, repo];
      });
    },
    [setGithubRepos]
  );

  const removeRepo = useCallback(
    (url: string) => {
      return setGithubRepos((current) => current.filter((r) => r.url !== url));
    },
    [setGithubRepos]
  );

  return {
    addRepo,
    removeRepo,
  };
};
