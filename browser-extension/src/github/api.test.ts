import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { failure, github, GitHubError, vaultFile } from "./api";

const repo = { owner: "alice", name: "my-vault", branch: "backup/v1", id: 123 };
const metadata = {
  id: repo.id, full_name: "Alice/My-Vault", default_branch: repo.branch,
  private: true, visibility: "private",
};
const sha = "a".repeat(40);
const token = "fixture-token";
const api = github(token);
const base = "https://api.github.com/repos/alice/my-vault";
const calls: (RequestInit & { url: string })[] = [];
const replies: Response[] = [];
function reply(body: unknown, status = 200, headers?: Record<string, string>) {
  replies.push(Response.json(body, { status, headers }));
}
function file(text: string, path = vaultFile) {
  const bytes = Buffer.from(text);
  return { path, size: bytes.length, sha, type: "file", encoding: "base64", content: bytes.toString("base64") };
}

let restore: () => void;
beforeEach(() => {
  const fetchStub = async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), ...init });
    const response = replies.shift();
    if (!response) throw new Error("Unexpected GitHub request");
    return response;
  };
  const stub = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(fetchStub, { preconnect: fetch.preconnect })
  );
  restore = () => stub.mockRestore();
});
afterEach(() => {
  restore();
  calls.length = replies.length = 0;
});

describe("GitHub account and repository boundaries", () => {
  it("sends the token only in the authorization header and cannot follow redirects", async () => {
    reply({ login: repo.owner });
    expect(await api.account()).toBe(repo.owner);
    const [req] = calls;
    expect(req.url).toBe("https://api.github.com/user");
    expect(new Headers(req.headers).get("authorization")).toBe("Bearer " + token);
    expect(req.redirect).toBe("error");
    expect(req.credentials).toBe("omit");
    expect(req.cache).toBe("no-store");
  });

  it("rejects an empty or malformed token before making a request", async () => {
    for (const bad of ["", "bad token", "line\nbreak"]) {
      await expect(github(bad).account()).rejects.toThrow("access token");
    }
    expect(calls).toHaveLength(0);
  });

  it("rejects invalid account names before building repository paths", async () => {
    reply({ login: "someone/else" });
    await expect(api.account()).rejects.toThrow("account");
    await expect(api.inspect("someone/else", "vault")).rejects.toThrow("account");
    expect(calls).toHaveLength(1);
  });

  it("stops a closed session both before dispatch and after a response arrives", async () => {
    await expect(github(token, () => false).account()).rejects.toThrow("session");
    expect(calls).toHaveLength(0);
    let checks = 0;
    reply(metadata);
    await expect(github(token, () => ++checks === 1).write(repo, "secret")).rejects.toThrow("session");
    expect(calls.map(c => c.method)).toEqual(["GET"]);
  });

  it("requests an initialized private repository and verifies its returned identity", async () => {
    reply(metadata, 201);
    expect(await api.create(repo.owner, repo.name)).toEqual(repo);
    expect(calls[0].url).toBe("https://api.github.com/user/repos");
    expect(calls[0].method).toBe("POST");
    expect(JSON.parse(String(calls[0].body))).toEqual({ name: repo.name, private: true, auto_init: true });
    reply({ ...metadata, full_name: "other/" + repo.name });
    await expect(api.create(repo.owner, repo.name)).rejects.toThrow("private repository");
  });

  const unsafe = {
    public: { private: false }, internal: { visibility: "internal" }, archived: { archived: true },
    disabled: { disabled: true }, fork: { fork: true }, transferred: { full_name: "other/my-vault" },
    replaced: { id: repo.id + 1 }, "changed branch": { default_branch: "main" },
    "missing branch": { default_branch: "" }, "invalid ID": { id: 1.5 },
  };
  for (const [reason, change] of Object.entries(unsafe)) {
    it("blocks uploads if a previously verified repository is now " + reason, async () => {
      reply(metadata);
      await api.verify(repo);
      reply({ ...metadata, ...change });
      await expect(api.write(repo, "encrypted")).rejects.toBeInstanceOf(GitHubError);
      expect(calls.map(c => c.method)).toEqual(["GET", "GET"]);
    });
  }
});

describe("GitHub vault files", () => {
  it("pins the ref, requests a file object and preserves UTF-8 through wrapped Base64", async () => {
    const record = file("encrypted 🔑");
    reply({ ...record, content: record.content.replace(/.{4}/g, "$&\n") });
    expect(await api.read(repo)).toEqual({ sha, text: "encrypted 🔑" });
    expect(calls[0].url).toBe(base + "/contents/" + vaultFile + "?ref=backup%2Fv1");
    expect(new Headers(calls[0].headers).get("accept")).toBe("application/vnd.github.object+json");
  });

  it("fetches omitted inline content by the exact blob SHA", async () => {
    const record = file("encrypted");
    reply({ ...record, encoding: "none", content: "" });
    reply(record);
    expect((await api.read(repo)).text).toBe("encrypted");
    expect(calls[1].url).toBe(base + "/git/blobs/" + sha);
  });

  it("rejects substituted blob contents, invalid UTF-8 and unexpected file metadata", async () => {
    const record = file("vault");
    reply({ ...record, encoding: "none" });
    reply({ ...record, sha: "b".repeat(40) });
    await expect(api.read(repo)).rejects.toThrow("invalid vault file");
    for (const change of [
      { type: "dir" }, { path: "something-else" }, { target: "linked-file" }, { sha: "../invalid" },
      { size: 0 }, { size: 6 * 1024 * 1024 + 1 }, { encoding: "utf8" }, { content: null },
      { content: "/w==" }, { content: "invalid!" },
    ]) {
      reply({ ...record, ...change });
      await expect(api.read(repo)).rejects.toThrow();
    }
  });

  it("never requests an arbitrary repository path", async () => {
    for (const path of ["README.md", "../vault", "entries/one.enc", "entries/0.enc?ref=other"])
      await expect(api.read(repo, path)).rejects.toThrow("path");
    expect(calls).toHaveLength(0);
  });

  it("writes the requested branch with a previous SHA only for updates", async () => {
    const text = "payload 🔒";
    for (const previous of [undefined, sha]) {
      reply(metadata);
      reply({ content: { sha: "b".repeat(64) } });
      expect(await api.write(repo, text, previous)).toBe("b".repeat(64));
      const req = calls.at(-1)!;
      expect(req.method).toBe("PUT");
      expect(req.url).toBe(base + "/contents/" + vaultFile);
      const data = JSON.parse(String(req.body));
      expect(data.branch).toBe(repo.branch);
      expect(Object.prototype.hasOwnProperty.call(data, "sha")).toBe(previous !== undefined);
      expect(data.sha).toBe(previous);
      expect(Buffer.from(data.content, "base64").toString()).toBe(text);
    }
  });

  it("checks the UTF-8 byte limit before sending anything", async () => {
    await expect(api.write(repo, "🔐".repeat(1_600_000))).rejects.toThrow("6 MiB");
    expect(calls).toHaveLength(0);
  });

  it("requires a valid file SHA in an upload confirmation", async () => {
    reply(metadata);
    reply({ content: { sha: "invalid" } });
    await expect(api.write(repo, "payload", sha)).rejects.toThrow("confirm");
  });

  it("reads numbered backups in numerical order at one pinned commit", async () => {
    reply({ sha });
    reply([{ name: "1.enc", type: "file" }, { name: "0.enc", type: "file" }]);
    reply(file("first", "entries/0.enc"));
    reply(file("second", "entries/1.enc"));
    expect(await api.legacy(repo)).toEqual(["first", "second"]);
    expect(calls[0].url).toBe(base + "/commits/backup%2Fv1");
    for (const req of calls.slice(1)) expect(new URL(req.url).searchParams.get("ref")).toBe(sha);
  });

  it("refuses unpinned, missing, incomplete and truncated legacy backups", async () => {
    reply({ sha: "not-a-commit" });
    await expect(api.legacy(repo)).rejects.toThrow("revision");
    for (const entries of [[], [{ name: "0.enc", type: "symlink" }], [{ name: "1.enc", type: "file" }],
      Array(1000).fill({ name: "0.enc", type: "file" })]) {
      reply({ sha });
      reply(entries);
      await expect(api.legacy(repo)).rejects.toBeInstanceOf(GitHubError);
    }
  });
});

describe("GitHub error guidance", () => {
  for (const [status, message] of [
    [401, "rejected"], [403, "Contents"], [404, "unavailable"], [409, "changed"],
    [422, "changed"], [429, "limit"], [503, "unavailable"],
  ] as const) {
    it("maps HTTP " + status + " without exposing response data", async () => {
      reply({ message: token }, status);
      const error = await api.account().catch(e => e);
      expect(error).toBeInstanceOf(GitHubError);
      expect(error.status).toBe(status);
      expect(failure(error)).toContain(message);
      expect(failure(error)).not.toContain(token);
    });
  }
  it("distinguishes rate limits, denied creation and unavailable names", async () => {
    reply({}, 403, { "x-ratelimit-remaining": "0" });
    await expect(api.account()).rejects.toThrow("limit");
    reply({}, 403);
    await expect(api.create(repo.owner, repo.name)).rejects.toThrow("denied creation");
    reply({}, 422);
    await expect(api.create(repo.owner, repo.name)).rejects.toThrow("new name");
    expect(failure(new Error(token))).not.toContain(token);
  });
});
