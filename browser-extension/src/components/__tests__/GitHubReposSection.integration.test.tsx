import { describe, it, expect, mock } from "bun:test";
import {
  gitHubReposSectionHelpers,
  RepoRow,
  RepoListView,
} from "../GitHubReposSection";
import { GitHubRepo } from "@/utils/github";

/**
 * Integration tests for GitHubReposSection component and its helpers.
 *
 * Following the codebase pattern:
 * - Pure helper functions are tested directly without a DOM renderer.
 * - Pure presentational sub-components (RepoRow, RepoListView) are called as
 *   plain functions — they contain no hooks so they work outside React context.
 * - GitHubReposSection itself uses useState (form open/close) and is therefore
 *   not called directly; its behaviour is fully covered via the helpers and
 *   the pure sub-components it delegates to.
 * - Tests focus on user-visible behaviour and validation logic.
 */

// ---------------------------------------------------------------------------
// Helper: validateForm
// ---------------------------------------------------------------------------

describe("gitHubReposSectionHelpers.validateForm", () => {
  it("returns urlError for an invalid GitHub URL", () => {
    const result = gitHubReposSectionHelpers.validateForm(
      "https://gitlab.com/owner/repo",
      "github_pat_abc"
    );
    expect(result.urlError).not.toBe("");
  });

  it("returns no urlError for a valid GitHub URL", () => {
    const result = gitHubReposSectionHelpers.validateForm(
      "https://github.com/owner/repo",
      "github_pat_abc"
    );
    expect(result.urlError).toBe("");
  });

  it("returns patError when PAT is empty", () => {
    const result = gitHubReposSectionHelpers.validateForm(
      "https://github.com/owner/repo",
      ""
    );
    expect(result.patError).not.toBe("");
  });

  it("returns no patError for a non-empty PAT", () => {
    const result = gitHubReposSectionHelpers.validateForm(
      "https://github.com/owner/repo",
      "github_pat_abc"
    );
    expect(result.patError).toBe("");
  });

  it("returns both errors for an invalid URL and empty PAT", () => {
    const result = gitHubReposSectionHelpers.validateForm("not-a-url", "");
    expect(result.urlError).not.toBe("");
    expect(result.patError).not.toBe("");
  });

  it("returns a warning but no blocking error for a non-standard PAT prefix", () => {
    const result = gitHubReposSectionHelpers.validateForm(
      "https://github.com/owner/repo",
      "token_abc123"
    );
    expect(result.patError).toBe("");
    expect(result.patWarning).not.toBe("");
  });

  it("returns no warning for a github_pat_ prefixed token", () => {
    const result = gitHubReposSectionHelpers.validateForm(
      "https://github.com/owner/repo",
      "github_pat_sometoken"
    );
    expect(result.patWarning).toBe("");
  });
});

// ---------------------------------------------------------------------------
// Helper: resolveDisplayName
// ---------------------------------------------------------------------------

describe("gitHubReposSectionHelpers.resolveDisplayName", () => {
  it("returns trimmed displayName when provided", () => {
    const name = gitHubReposSectionHelpers.resolveDisplayName(
      "  My Vault  ",
      "https://github.com/owner/repo"
    );
    expect(name).toBe("My Vault");
  });

  it("defaults to owner/repo from URL when displayName is blank", () => {
    const name = gitHubReposSectionHelpers.resolveDisplayName(
      "",
      "https://github.com/owner/my-repo"
    );
    expect(name).toBe("owner/my-repo");
  });

  it("defaults to owner/repo from URL when displayName is whitespace only", () => {
    const name = gitHubReposSectionHelpers.resolveDisplayName(
      "   ",
      "https://github.com/alice/vault"
    );
    expect(name).toBe("alice/vault");
  });
});

// ---------------------------------------------------------------------------
// RepoRow — pure presentational component, no hooks
// ---------------------------------------------------------------------------

describe("RepoRow", () => {
  const repo: GitHubRepo = {
    url: "https://github.com/alice/vault",
    pat: "github_pat_abc",
    name: "alice/vault",
  };

  it("renders without throwing", () => {
    const mockRemove = mock((_url: string) => {});
    expect(() => RepoRow({ repo, onRemove: mockRemove })).not.toThrow();
  });

  it("returns a non-null JSX element", () => {
    const mockRemove = mock((_url: string) => {});
    const result = RepoRow({ repo, onRemove: mockRemove });
    expect(result).not.toBeNull();
  });

  it("sets data-repo-url attribute to the repo URL", () => {
    const mockRemove = mock((_url: string) => {});
    const result = RepoRow({ repo, onRemove: mockRemove });
    expect(result?.props?.["data-repo-url"]).toBe(repo.url);
  });
});

// ---------------------------------------------------------------------------
// RepoListView — pure presentational component, no hooks
// ---------------------------------------------------------------------------

describe("RepoListView", () => {
  const repo1: GitHubRepo = {
    url: "https://github.com/alice/vault",
    pat: "github_pat_abc",
    name: "alice/vault",
  };
  const repo2: GitHubRepo = {
    url: "https://github.com/bob/backup",
    pat: "github_pat_xyz",
    name: "My Backup",
  };

  it("renders configured repos list when repos are present", () => {
    const mockRemove = mock((_url: string) => {});
    const result = RepoListView({
      githubRepos: [repo1, repo2],
      onRemove: mockRemove,
      showEmptyState: true,
    });
    expect(result).not.toBeNull();
    // A list of repos renders as a div, not a <p>
    expect(result?.type).toBe("div");
  });

  it("renders empty-state paragraph when no repos and showEmptyState is true", () => {
    const mockRemove = mock((_url: string) => {});
    const result = RepoListView({
      githubRepos: [],
      onRemove: mockRemove,
      showEmptyState: true,
    });
    expect(result).not.toBeNull();
    expect(result?.type).toBe("p");
  });

  it("renders an empty div (not the paragraph) when showEmptyState is false and no repos", () => {
    const mockRemove = mock((_url: string) => {});
    const result = RepoListView({
      githubRepos: [],
      onRemove: mockRemove,
      showEmptyState: false,
    });
    // When showEmptyState is false the list branch is taken (div), even if empty
    expect(result?.type).toBe("div");
  });

  it("renders without throwing for a valid repo list", () => {
    const mockRemove = mock((_url: string) => {});
    expect(() =>
      RepoListView({
        githubRepos: [repo1],
        onRemove: mockRemove,
        showEmptyState: false,
      })
    ).not.toThrow();
  });
});
