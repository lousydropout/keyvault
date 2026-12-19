import { describe, it, expect } from "bun:test";
import { gitHubReposSectionHelpers } from "../repoSettings";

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
