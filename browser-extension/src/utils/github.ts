import { wireText } from "../../../shared/wire";
import { Encrypted } from "@/utils/encryption";
import { github, legacyFileCount, maxLegacyFiles, maxFileBytes } from "../github/api";
import { sessionId } from "./vaultSession";

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

/** A configured GitHub repository sync target with its PAT. */
export type GitHubRepo = {
  url: string;
  pat: string;
  name: string;
};

/** Discovery result for a single GitHub repository. */
export type GitHubRepoDiscovery = {
  url: string;
  name: string;
  numEntries: number;
};

/** Sync status for a single GitHub repository relative to local credentials. */
export type GitHubRepoSyncStatus = {
  numEntries: number;
  status: "up-to-date" | "behind";
  behind: number;
};

// ---------------------------------------------------------------------------
// URL parsing
// ---------------------------------------------------------------------------

/**
 * Parses a GitHub repository URL into its owner and repo components.
 *
 * Accepts only the canonical form `https://github.com/{owner}/{repo}`.
 * Rejects trailing slashes, extra path segments, query strings, and fragments.
 *
 * @param url - The URL string to parse.
 * @returns `{ owner, repo }` on success, or `null` if the URL is invalid.
 */
export const parseGitHubRepoUrl = (
  url: string
): { owner: string; repo: string } | null => {
  // Must match exactly: https://github.com/{owner}/{repo}
  // Owner and repo segments must be non-empty and contain no slashes.
  const match = /^https:\/\/github\.com\/([a-zA-Z0-9-]+)\/([a-zA-Z0-9._-]+)$/.exec(url);
  if (!match) return null;

  const [, owner, repo] = match;

  // Guard against empty captures (regex already prevents this, but be explicit)
  if (!owner || !repo || repo === "." || repo === "..") return null;

  return { owner, repo };
};

// ---------------------------------------------------------------------------
// PAT validation
// ---------------------------------------------------------------------------

/**
 * Validates a GitHub Personal Access Token.
 *
 * Blocks on an empty PAT. Warns — but does not block — if the token does not
 * start with a recognised GitHub PAT prefix (`github_pat_` or `ghp_`).
 *
 * @param pat - The token string to validate.
 * @returns `{ valid: true }` when the PAT is acceptable, or
 *          `{ valid: false }` when it is empty.
 *          A `warning` field is included when the format is non-standard.
 */
export const validatePat = (
  pat: string
): { valid: boolean; warning?: string } => {
  if (!pat.trim()) {
    return { valid: false };
  }

  const knownPrefixes = ["github_pat_", "ghp_"];
  const hasKnownPrefix = knownPrefixes.some((prefix) => pat.startsWith(prefix));

  if (!hasKnownPrefix) {
    return {
      valid: true,
      warning:
        'Token does not start with "github_pat_" or "ghp_" — double-check that this is a valid GitHub PAT.',
    };
  }

  return { valid: true };
};

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

/**
 * Fetches the number of entries stored in a single GitHub repository.
 *
 * Returns 0 when the `entries/` directory does not exist (HTTP 404).
 * Throws for any other non-OK response.
 *
 * @param owner - Repository owner (user or organisation).
 * @param repo  - Repository name.
 * @param pat   - Personal Access Token for authentication.
 */
const fetchRepoEntryCount = async (
  owner: string,
  repo: string,
  pat: string
): Promise<number> => {
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/entries`;
  const response = await fetch(url, {
    redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: "application/vnd.github+json",
    },
  });

  if (response.status === 404) {
    return 0;
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message =
      (body as { message?: string }).message ?? `HTTP ${response.status}`;
    throw new Error(`GitHub API error: ${message}`);
  }

  const items = (await response.json()) as unknown[];
  return legacyFileCount(items);
};

/**
 * Discovers entry counts for a list of GitHub repositories in parallel.
 *
 * Mirrors the `discoverAccounts` `Promise.allSettled` fan-out pattern:
 * per-repository failures are isolated and excluded from the result so that
 * one broken repo does not prevent others from being discovered.
 *
 * @param repos - Array of configured GitHub repositories to query.
 * @returns Resolved discoveries sorted by URL for stable ordering.
 */
export const discoverGitHubRepos = async (
  repos: GitHubRepo[]
): Promise<GitHubRepoDiscovery[]> => {
  const results = await Promise.allSettled(
    repos.map(async (repo) => {
      const parsed = parseGitHubRepoUrl(repo.url);
      if (!parsed) {
        throw new Error(`Invalid GitHub repo URL: ${repo.url}`);
      }

      const numEntries = await fetchRepoEntryCount(
        parsed.owner,
        parsed.repo,
        repo.pat
      );

      return {
        url: repo.url,
        name: repo.name,
        numEntries,
      } satisfies GitHubRepoDiscovery;
    })
  );

  const discoveries: GitHubRepoDiscovery[] = [];

  for (const result of results) {
    if (result.status === "fulfilled") discoveries.push(result.value);
  }

  // Stable ordering by URL so consumers get a deterministic list.
  discoveries.sort((a, b) => a.url.localeCompare(b.url));

  return discoveries;
};

// ---------------------------------------------------------------------------
// Push
// ---------------------------------------------------------------------------

/**
 * Converts a plain string to a Base64-encoded string.
 *
 * The GitHub Contents API requires the `content` field to be Base64-encoded.
 */
const toBase64 = (text: string): string => btoa(unescape(encodeURIComponent(text)));

/**
 * Encodes a single `Encrypted` entry into the raw blob string stored on-chain
 * including any versioned metadata, then Base64-encodes the
 * whole thing for the GitHub Contents API `content` field.
 */
const encodeEntryForGitHub = (entry: Encrypted): string =>
  toBase64(wireText(entry));

/**
 * Pushes missing encrypted credential entries to a GitHub repository.
 *
 * Always re-fetches the current entry count from GitHub first (no reliance on
 * cached counts), then:
 *   1. Pushes any `confirmedEntries` that GitHub is missing (slice from freshCount).
 *   2. Appends `newEntries` immediately after, starting at freshCount + confirmedDelta.length.
 *
 * Keeping confirmed and new entries separate handles the case where GitHub is
 * ahead of local (e.g. GitHub has 23 entries, local blockchain has 21).  In
 * that case `confirmedDelta` is empty but the new pending entry still gets
 * pushed at `freshCount`.
 *
 * File path format: `entries/{index}.enc`
 * The `sha` field is intentionally omitted — new files only, never overwrite.
 *
 * @param repo             - The target GitHub repository with credentials.
 * @param confirmedEntries - Blockchain-confirmed local entries (index-aligned with GitHub 0…N).
 * @param newEntries       - Brand-new entries to append after confirmed delta (e.g. encrypted pending creds).
 *
 * @throws `"Repository changed while pushing — please refresh and try again"`
 *         on HTTP 409 Conflict.
 * @throws A descriptive error string for any other API failure.
 */
export const pushEntriesToGitHub = async (
  repo: GitHubRepo,
  confirmedEntries: Encrypted[],
  newEntries: Encrypted[] = []
): Promise<void> => {
  const parsed = parseGitHubRepoUrl(repo.url);
  if (!parsed) {
    throw new Error(`Invalid GitHub repo URL: ${repo.url}`);
  }

  const { owner, repo: repoName } = parsed;

  // Match the primary vault's privacy checks, including between files.
  const session = sessionId();
  const api = github(repo.pat, () => session === sessionId());
  const target = await api.inspect(owner, repoName);

  const freshCount = await fetchRepoEntryCount(owner, repoName, repo.pat);

  // Push confirmed entries GitHub is missing, then the new entries.
  // Using two separate arrays instead of a single pre-sliced array ensures
  // newEntries go at freshCount even when GitHub is ahead of local.
  const confirmedDelta = confirmedEntries.slice(freshCount);
  const delta = [...confirmedDelta, ...newEntries];

  if (delta.length === 0) {
    return;
  }

  if (freshCount + delta.length > maxLegacyFiles)
    throw new Error("This backup would exceed the 999-file restore limit. Use a new private repository.");
  if (delta.some(entry => wireText(entry).length > maxFileBytes))
    throw new Error("This backup contains an entry too large to restore. Export encrypted JSON instead.");

  // Push each missing entry sequentially to preserve index integrity.
  for (let i = 0; i < delta.length; i++) {
    const fileIndex = freshCount + i;
    const path = `entries/${fileIndex}.enc`;
    const apiUrl = `https://api.github.com/repos/${owner}/${repoName}/contents/${path}`;

    const body = JSON.stringify({
      branch: target.branch,
      message: `Add entry ${fileIndex}`,
      content: encodeEntryForGitHub(delta[i]),
      // `sha` deliberately omitted — new files only, never overwrite.
    });

    await api.verify(target);
    const response = await fetch(apiUrl, {
      redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000),
      method: "PUT",
      headers: {
        Authorization: `Bearer ${repo.pat}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body,
    });

    if (response.status === 409) {
      throw new Error(
        "Repository changed while pushing — please refresh and try again"
      );
    }

    if (!response.ok) {
      const responseBody = await response.json().catch(() => ({}));
      const message =
        (responseBody as { message?: string }).message ??
        `HTTP ${response.status}`;
      throw new Error(`GitHub API error: ${message}`);
    }
  }
};
