import { useCallback } from "react";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { GitHubRepo } from "@/utils/github";

const STORAGE_KEY = "githubRepos";

/**
 * Hook for managing GitHub repository configs in browser local storage.
 *
 * Provides methods to add and remove repos from the persisted list.
 * Mirrors the useEnabledChains add/remove callback pattern.
 */
export const useGitHubRepos = () => {
  const [githubRepos, setGithubRepos, hasLoaded] = useBrowserStoreLocal<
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
    githubRepos,
    addRepo,
    removeRepo,
    hasLoaded,
  };
};
