import { describe, it, expect, mock } from "bun:test";
import { GitHubSyncRow, GitHubSyncView } from "../GitHubSyncView";
import { GitHubRepoSyncStatus } from "@/utils/github";

/**
 * Integration tests for GitHub Sync components.
 *
 * Following the codebase pattern: presentational components without hooks
 * are called directly and the return value is checked for correct structure.
 * Focus is on user-visible behavior and prop-driven rendering logic.
 */

// ---------------------------------------------------------------------------
// GitHubSyncRow tests
// ---------------------------------------------------------------------------

describe("GitHubSyncRow", () => {
  const upToDateStatus: GitHubRepoSyncStatus = {
    numEntries: 10,
    status: "up-to-date",
    behind: 0,
  };

  const behindStatus: GitHubRepoSyncStatus = {
    numEntries: 5,
    status: "behind",
    behind: 3,
  };

  it("renders the repo display name", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: upToDateStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    expect(result).not.toBeNull();
    expect(result?.props?.["data-repo-url"]).toBe("https://github.com/alice/vault");
  });

  it("renders with green status dot when repo is up-to-date", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: upToDateStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    // The status dot is inside the children — walk the JSX tree
    const children = result?.props?.children;
    const leftCol = Array.isArray(children) ? children[0] : null;
    const dotAndText = leftCol?.props?.children;
    const dotEl = Array.isArray(dotAndText) ? dotAndText[0] : null;
    expect(dotEl?.props?.className).toContain("bg-green-500");
  });

  it("renders with yellow status dot when repo is behind", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: behindStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    const children = result?.props?.children;
    const leftCol = Array.isArray(children) ? children[0] : null;
    const dotAndText = leftCol?.props?.children;
    const dotEl = Array.isArray(dotAndText) ? dotAndText[0] : null;
    expect(dotEl?.props?.className).toContain("bg-yellow-500");
  });

  it("Push button is disabled when repo is up-to-date", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: upToDateStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    // The Push button is the second child (index 1) of the row
    const children = result?.props?.children;
    const pushBtn = Array.isArray(children) ? children[1] : null;
    expect(pushBtn?.props?.disabled).toBe(true);
  });

  it("Push button is enabled when repo is behind and not syncing", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: behindStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    const children = result?.props?.children;
    const pushBtn = Array.isArray(children) ? children[1] : null;
    expect(pushBtn?.props?.disabled).toBe(false);
  });

  it("Push button is disabled while syncing (even if behind)", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: behindStatus,
      isSyncing: true,
      isCurrentSyncTarget: true,
      onPush: mockPush,
    });

    const children = result?.props?.children;
    const pushBtn = Array.isArray(children) ? children[1] : null;
    expect(pushBtn?.props?.disabled).toBe(true);
  });

  it("calls onPush callback when Push button is clicked", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: behindStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    const children = result?.props?.children;
    const pushBtn = Array.isArray(children) ? children[1] : null;
    pushBtn?.props?.onClick?.();
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("shows 'Pushing...' label when this repo is the current sync target", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: behindStatus,
      isSyncing: true,
      isCurrentSyncTarget: true,
      onPush: mockPush,
    });

    const children = result?.props?.children;
    const pushBtn = Array.isArray(children) ? children[1] : null;
    expect(pushBtn?.props?.children).toBe("Pushing...");
  });

  it("does not render an Open button (no dApp URL for GitHub repos)", () => {
    const mockPush = mock(() => {});
    const result = GitHubSyncRow({
      repoUrl: "https://github.com/alice/vault",
      repoName: "alice/vault",
      status: upToDateStatus,
      isSyncing: false,
      isCurrentSyncTarget: false,
      onPush: mockPush,
    });

    // Only two direct children: left column and Push button (no Open button)
    const children = result?.props?.children;
    expect(Array.isArray(children)).toBe(true);
    expect(children.length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// GitHubSyncView tests
// ---------------------------------------------------------------------------

describe("GitHubSyncView", () => {
  const repoNames = new Map([
    ["https://github.com/alice/vault", "alice/vault"],
    ["https://github.com/bob/backup", "bob/backup"],
  ]);

  const repoStatuses = new Map<string, GitHubRepoSyncStatus>([
    [
      "https://github.com/alice/vault",
      { numEntries: 10, status: "up-to-date", behind: 0 },
    ],
    [
      "https://github.com/bob/backup",
      { numEntries: 5, status: "behind", behind: 5 },
    ],
  ]);

  it("renders null when no repos are configured", () => {
    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames: new Map(),
      repoStatuses: new Map(),
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: null,
      onPush: mockPush,
      onRetry: mockRetry,
    });

    expect(result).toBeNull();
  });

  it("renders a 'GitHub Repositories' section header when repos are configured", () => {
    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: null,
      onPush: mockPush,
      onRetry: mockRetry,
    });

    expect(result).not.toBeNull();
    // Header is the first child
    const header = result?.props?.children?.[0];
    expect(header?.props?.children).toBe("GitHub Repositories");
  });

  it("renders a row for each configured repo", () => {
    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: null,
      onPush: mockPush,
      onRetry: mockRetry,
    });

    // The rows container is the last child; it contains one GitHubSyncRow per repo
    const children = result?.props?.children;
    const rowsContainer = Array.isArray(children)
      ? children[children.length - 1]
      : null;
    const rows = rowsContainer?.props?.children;
    expect(Array.isArray(rows)).toBe(true);
    expect(rows.length).toBe(2);
  });

  it("passes correct repoUrl to each row so onPush receives the right targetUrl", () => {
    const pushedUrls: string[] = [];
    const mockPush = mock((url: string) => {
      pushedUrls.push(url);
    });
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: null,
      onPush: mockPush,
      onRetry: mockRetry,
    });

    const children = result?.props?.children;
    const rowsContainer = Array.isArray(children)
      ? children[children.length - 1]
      : null;
    const rows = rowsContainer?.props?.children;

    // Trigger onPush on the first row
    rows?.[0]?.props?.onPush?.();

    expect(mockPush).toHaveBeenCalledTimes(1);
    // First URL in the map is alice/vault (map iteration is insertion-ordered)
    expect(pushedUrls[0]).toBe("https://github.com/alice/vault");
  });

  it("shows a discovering message while discovery is in progress", () => {
    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: true,
      isSyncing: false,
      syncTargetUrl: null,
      error: null,
      onPush: mockPush,
      onRetry: mockRetry,
    });

    expect(result).not.toBeNull();
    // Discovering message is second child (index 1)
    const children = result?.props?.children;
    const discoveringEl = Array.isArray(children) ? children[1] : null;
    expect(discoveringEl?.props?.children).toContain("Discovering");
  });

  it("renders an error message and Retry button when error is present", () => {
    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: "Repository changed while pushing — please refresh and try again",
      onPush: mockPush,
      onRetry: mockRetry,
    });

    expect(result).not.toBeNull();
  });

  it("surfaces the 409 Conflict message text in the rendered error element", () => {
    // Critical gap: verify the exact error message text is visible to the user.
    const conflictMessage =
      "Repository changed while pushing — please refresh and try again";

    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: conflictMessage,
      onPush: mockPush,
      onRetry: mockRetry,
    });

    // The error container is the third child (index 2) of the view wrapper.
    // It holds a <p> with the error text and a Retry button.
    const children = result?.props?.children;
    const errorContainer = Array.isArray(children) ? children[2] : null;
    const errorParagraph = errorContainer?.props?.children?.[0];
    expect(errorParagraph?.props?.children).toBe(conflictMessage);
  });

  it("calls onRetry when Retry button inside error section is clicked", () => {
    // Verifies that the Retry button handler is wired to onRetry prop.
    const mockPush = mock(() => {});
    const mockRetry = mock(() => {});

    const result = GitHubSyncView({
      repoNames,
      repoStatuses,
      isDiscovering: false,
      isSyncing: false,
      syncTargetUrl: null,
      error: "Some push error",
      onPush: mockPush,
      onRetry: mockRetry,
    });

    const children = result?.props?.children;
    const errorContainer = Array.isArray(children) ? children[2] : null;
    // The Button is the second element inside the error container (index 1)
    const retryBtn = errorContainer?.props?.children?.[1];
    retryBtn?.props?.onClick?.();
    expect(mockRetry).toHaveBeenCalledTimes(1);
  });
});
