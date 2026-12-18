import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";

// ---------------------------------------------------------------------------
// Helper: build a minimal Response-like object for fetch mocks
// ---------------------------------------------------------------------------

function makeResponse(
  status: number,
  body: unknown
): Response {
  const json = JSON.stringify(body);
  return new Response(json, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// parseGitHubRepoUrl
// ---------------------------------------------------------------------------

describe("parseGitHubRepoUrl", () => {
  it("accepts a valid https://github.com/{owner}/{repo} URL", async () => {
    const { parseGitHubRepoUrl } = await import("@/utils/github");
    const result = parseGitHubRepoUrl("https://github.com/octocat/hello-world");
    expect(result).toEqual({ owner: "octocat", repo: "hello-world" });
  });

  it("rejects a URL with a trailing slash", async () => {
    const { parseGitHubRepoUrl } = await import("@/utils/github");
    const result = parseGitHubRepoUrl("https://github.com/octocat/hello-world/");
    expect(result).toBeNull();
  });

  it("rejects a URL with extra path segments", async () => {
    const { parseGitHubRepoUrl } = await import("@/utils/github");
    const result = parseGitHubRepoUrl(
      "https://github.com/octocat/hello-world/tree/main"
    );
    expect(result).toBeNull();
  });

  it("rejects an HTTP (non-HTTPS) URL", async () => {
    const { parseGitHubRepoUrl } = await import("@/utils/github");
    expect(parseGitHubRepoUrl("http://github.com/octocat/hello-world")).toBeNull();
  });

  it("rejects an empty string", async () => {
    const { parseGitHubRepoUrl } = await import("@/utils/github");
    expect(parseGitHubRepoUrl("")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// validatePat
// ---------------------------------------------------------------------------

describe("validatePat", () => {
  it("blocks (valid: false) on an empty string", async () => {
    const { validatePat } = await import("@/utils/github");
    const result = validatePat("");
    expect(result.valid).toBe(false);
  });

  it("blocks on a whitespace-only string", async () => {
    const { validatePat } = await import("@/utils/github");
    const result = validatePat("   ");
    expect(result.valid).toBe(false);
  });

  it("returns valid: true for a github_pat_ prefixed token", async () => {
    const { validatePat } = await import("@/utils/github");
    const result = validatePat("github_pat_ABCDEFG1234567");
    expect(result.valid).toBe(true);
    expect(result.warning).toBeUndefined();
  });

  it("returns valid: true for a ghp_ prefixed token", async () => {
    const { validatePat } = await import("@/utils/github");
    const result = validatePat("ghp_ABCDEFG1234567");
    expect(result.valid).toBe(true);
    expect(result.warning).toBeUndefined();
  });

  it("returns valid: true with a warning for a non-standard token format", async () => {
    const { validatePat } = await import("@/utils/github");
    const result = validatePat("some_random_token_value");
    expect(result.valid).toBe(true);
    expect(result.warning).toBeDefined();
    expect(typeof result.warning).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// discoverGitHubRepos
// ---------------------------------------------------------------------------

describe("discoverGitHubRepos", () => {
  let fetchSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    fetchSpy = spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("returns correct { url, name, numEntries }[] shape for successful repos", async () => {
    fetchSpy.mockResolvedValue(
      makeResponse(200, [{ name: "0.enc" }, { name: "1.enc" }, { name: "2.enc" }])
    );

    const { discoverGitHubRepos } = await import("@/utils/github");
    const repos = [
      { url: "https://github.com/alice/vault", pat: "ghp_abc", name: "Alice Vault" },
    ];

    const result = await discoverGitHubRepos(repos);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      url: "https://github.com/alice/vault",
      name: "Alice Vault",
      numEntries: 3,
    });
  });

  it("treats HTTP 404 (no entries/ directory) as 0 entries", async () => {
    fetchSpy.mockResolvedValue(makeResponse(404, { message: "Not Found" }));

    const { discoverGitHubRepos } = await import("@/utils/github");
    const repos = [
      { url: "https://github.com/alice/empty-vault", pat: "ghp_abc", name: "Empty Vault" },
    ];

    const result = await discoverGitHubRepos(repos);

    expect(result).toHaveLength(1);
    expect(result[0].numEntries).toBe(0);
  });

  it("isolates per-repo failures — fulfilled repos are included, rejected repos are excluded", async () => {
    // First call succeeds; second call fails with 500.
    fetchSpy
      .mockResolvedValueOnce(
        makeResponse(200, [{ name: "0.enc" }])
      )
      .mockResolvedValueOnce(
        makeResponse(500, { message: "Internal Server Error" })
      );

    const { discoverGitHubRepos } = await import("@/utils/github");
    const repos = [
      { url: "https://github.com/alice/vault", pat: "ghp_abc", name: "Alice" },
      { url: "https://github.com/bob/vault", pat: "ghp_xyz", name: "Bob" },
    ];

    const result = await discoverGitHubRepos(repos);

    // Only the successful repo should appear in the result.
    expect(result).toHaveLength(1);
    expect(result[0].url).toBe("https://github.com/alice/vault");
    expect(result[0].numEntries).toBe(1);
  });

  it("returns an empty array when all repos fail", async () => {
    fetchSpy.mockResolvedValue(makeResponse(500, { message: "Server Error" }));

    const { discoverGitHubRepos } = await import("@/utils/github");
    const repos = [
      { url: "https://github.com/alice/vault", pat: "ghp_abc", name: "Alice" },
    ];

    const result = await discoverGitHubRepos(repos);
    expect(result).toHaveLength(0);
  });

  it("returns an empty array when no repos are provided", async () => {
    const { discoverGitHubRepos } = await import("@/utils/github");
    const result = await discoverGitHubRepos([]);
    expect(result).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// pushEntriesToGitHub — critical gap: this function had no tests before Task 5
// ---------------------------------------------------------------------------

describe("pushEntriesToGitHub", () => {
  let fetchSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    fetchSpy = spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  const repo = {
    url: "https://github.com/alice/vault",
    pat: "ghp_abc123",
    name: "alice/vault",
  };

  // Two local encrypted entries: iv and ciphertext are both base64 strings.
  const entries = [
    { iv: "aaaaaa", ciphertext: "bbbbbb" },
    { iv: "cccccc", ciphertext: "dddddd" },
  ];

  it("pushes only delta entries when repo already has some (fresh count re-fetch)", async () => {
    // First call: GET entries/ returns 1 existing file (fresh count = 1)
    // Second call: PUT entries/1.enc succeeds
    fetchSpy
      .mockResolvedValueOnce(makeResponse(200, [{ name: "0.enc" }]))
      .mockResolvedValueOnce(makeResponse(201, { content: { sha: "abc" } }));

    const { pushEntriesToGitHub } = await import("@/utils/github");
    await pushEntriesToGitHub(repo, entries);

    // Exactly 2 fetch calls: 1 GET + 1 PUT for the single missing entry
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const putCall = fetchSpy.mock.calls[1];
    const putUrl = putCall[0] as string;
    // Should write to entries/1.enc (index 1, the second entry)
    expect(putUrl).toContain("entries/1.enc");
    expect(putCall[1]?.method).toBe("PUT");
  });

  it("throws the user-readable 409 Conflict message", async () => {
    // GET returns 0 entries; PUT returns 409 Conflict
    fetchSpy
      .mockResolvedValueOnce(makeResponse(404, { message: "Not Found" }))
      .mockResolvedValueOnce(makeResponse(409, { message: "Conflict" }));

    const { pushEntriesToGitHub } = await import("@/utils/github");

    await expect(
      pushEntriesToGitHub(repo, entries)
    ).rejects.toThrow(
      "Repository changed while pushing — please refresh and try again"
    );
  });

  it("throws a descriptive error for non-409 API failures", async () => {
    // GET succeeds with 0 entries; PUT fails with 403
    fetchSpy
      .mockResolvedValueOnce(makeResponse(404, { message: "Not Found" }))
      .mockResolvedValueOnce(makeResponse(403, { message: "Forbidden" }));

    const { pushEntriesToGitHub } = await import("@/utils/github");

    await expect(
      pushEntriesToGitHub(repo, entries)
    ).rejects.toThrow("GitHub API error: Forbidden");
  });

  it("does nothing (no PUT calls) when repo is already up-to-date", async () => {
    // GET returns 2 files — same count as local entries
    fetchSpy.mockResolvedValueOnce(
      makeResponse(200, [{ name: "0.enc" }, { name: "1.enc" }])
    );

    const { pushEntriesToGitHub } = await import("@/utils/github");
    await pushEntriesToGitHub(repo, entries);

    // Only the GET call; no PUT because delta is empty
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
