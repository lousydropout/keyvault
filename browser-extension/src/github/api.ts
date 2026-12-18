import { base64ToBuffer, bufferToBase64 } from "../utils/encryption";

export type Repository = { id: number; owner: string; name: string; branch: string };
export type FileVersion = { sha: string; text: string };
export const vaultFile = "keyvault-v1.json";

export class GitHubError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export function failure(error: unknown) {
  return error instanceof GitHubError ? error.message :
    "Could not reach GitHub or save locally. Check your connection and browser storage, then retry.";
}
export function validName(name: string) {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(name) && !/^\.+$/.test(name);
}
export function checkName(name: string) {
  if (!validName(name))
    throw new GitHubError("Enter just a repository name using letters, digits, dots, underscores or hyphens.");
}
const validOwner = (owner: string) => /^[a-z0-9][a-z0-9-]{0,38}$/i.test(owner);
const pathFor = (owner: string, name: string) => {
  checkName(name);
  if (!validOwner(owner)) throw new GitHubError("Invalid GitHub account.");
  return "/repos/" + owner + "/" + name;
};
function repository(data: any, owner: string, name: string): Repository {
  if (data?.private !== true || data.visibility !== "private" || !Number.isSafeInteger(data.id) ||
      data.full_name?.toLowerCase() !== (owner + "/" + name).toLowerCase() ||
      typeof data.default_branch !== "string" || !data.default_branch || data.archived || data.disabled || data.fork)
    throw new GitHubError("Choose a dedicated, private repository that you own. Public, archived and forked repositories are blocked.");
  return { owner, name, id: data.id, branch: data.default_branch };
}
export function sameRepository(expected: Repository, actual: Repository) {
  if (expected.id !== actual.id || expected.branch !== actual.branch)
    throw new GitHubError("The repository or default branch changed. Sync stopped to protect your history.");
}

const maxBytes = 6 * 1024 * 1024;
const checkSha = (value: unknown): value is string => typeof value === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
export function github(token: string, active: () => boolean = () => true) {
  async function request(path: string, method = "GET", body?: object, accept = "application/vnd.github+json") {
    if (!active()) throw new GitHubError("This vault session has ended.");
    if (!token || /\s/.test(token)) throw new GitHubError("Enter a valid GitHub access token.");
    const response = await fetch("https://api.github.com" + path, {
      method, body: body && JSON.stringify(body), redirect: "error", credentials: "omit",
      cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: { Authorization: "Bearer " + token, Accept: accept,
        ...(body ? { "Content-Type": "application/json" } : {}) },
    });
    if (!active()) throw new GitHubError("This vault session has ended.");
    const status = response.status;
    if (status === 401) throw new GitHubError("GitHub rejected this token. Reconnect with a valid token.", status);
    if (status === 429 || (status === 403 && response.headers.get("x-ratelimit-remaining") === "0"))
      throw new GitHubError("GitHub’s request limit was reached. Try again later.", status);
    if (status === 403) throw new GitHubError(method === "POST"
      ? "GitHub denied creation. Go back and create the private repository on GitHub, then connect it."
      : "GitHub denied access. Check the repository and Contents permissions.", status);
    if (status === 404) throw new GitHubError("Repository or vault file unavailable. Check its name and token access.", status);
    if (status === 422 && method === "POST")
      throw new GitHubError("GitHub could not create that name. Choose a new name or use your existing repository.", status);
    if (status === 409 || status === 422)
      throw new GitHubError("GitHub changed during sync. Retry to check the latest version.", status);
    if (!response.ok) throw new GitHubError("GitHub is unavailable. Try again later.", status);
    return response.json();
  }

  const inspect = async (owner: string, name: string) =>
    repository(await request(pathFor(owner, name)), owner, name);

  async function read(repo: Repository, path = vaultFile, ref = repo.branch): Promise<FileVersion> {
    const base = pathFor(repo.owner, repo.name);
    if (path !== vaultFile && !/^entries\/\d+\.enc$/.test(path)) throw new GitHubError("Unexpected file path.");
    const file = await request(base + "/contents/" + path + "?ref=" + encodeURIComponent(ref),
      "GET", undefined, "application/vnd.github.object+json");
    if (!Number.isSafeInteger(file.size) || file.size < 1 || file.type !== "file" || file.path !== path || !checkSha(file.sha) || file.size > maxBytes || file.target)
      throw new GitHubError("Invalid or oversized vault file. No changes were applied.");
    // The Contents endpoint omits inline content above 1 MiB.
    const blob = file.encoding === "none" ? await request(base + "/git/blobs/" + file.sha) : file;
    if (blob.sha !== file.sha || blob.encoding !== "base64" || typeof blob.content !== "string" ||
        blob.content.length > maxBytes * 1.5) throw new GitHubError("GitHub returned an invalid vault file.");
    return { sha: file.sha, text: new TextDecoder("utf-8", { fatal: true }).decode(base64ToBuffer(blob.content)) };
  }

  return {
    async account(): Promise<string> {
      const data = await request("/user");
      if (!validOwner(data.login) || typeof data.login !== "string") throw new GitHubError("Unknown GitHub account.");
      return data.login;
    },
    async create(owner: string, name: string) {
      checkName(name);
      const result = await request("/user/repos", "POST", { name, private: true, auto_init: true });
      return repository(result, owner, name);
    },
    inspect, read,
    async verify(repo: Repository) {
      sameRepository(repo, await inspect(repo.owner, repo.name));
    },
    async write(repo: Repository, text: string, sha?: string) {
      const bytes = new TextEncoder().encode(text);
      if (bytes.length > maxBytes) throw new GitHubError("The encrypted vault exceeds the 6 MiB file limit. Keep a local export.");
      // Recheck access, identity and privacy immediately before every upload.
      sameRepository(repo, await inspect(repo.owner, repo.name));
      const result = await request(pathFor(repo.owner, repo.name) + "/contents/" + vaultFile, "PUT", {
        message: "Update encrypted Keyvault data", branch: repo.branch, sha,
        content: bufferToBase64(bytes.buffer),
      });
      if (!checkSha(result?.content?.sha)) throw new GitHubError("GitHub did not confirm the file. Retry sync.");
      return result.content.sha as string;
    },
    async legacy(repo: Repository) {
      const base = pathFor(repo.owner, repo.name);
      const { sha } = await request(base + "/commits/" + encodeURIComponent(repo.branch));
      if (!checkSha(sha)) throw new GitHubError("Could not identify the backup revision.");
      const files = await request(base + "/contents/entries?ref=" + sha);
      if (!Array.isArray(files) || !files.length || files.length >= 1000 ||
          !files.every(file => /^\d+\.enc$/.test(file.name) && file.type === "file"))
        throw new GitHubError("Expected a complete set of numbered backup files with fewer than 1,000 entries.");
      const names = new Set(files.map(file => file.name));
      const entries = [];
      for (let i = 0; i < files.length; i++) {
        if (!names.has(i + ".enc")) throw new GitHubError("A numbered backup file is missing.");
        entries.push((await read(repo, "entries/" + i + ".enc", sha)).text);
      }
      return entries;
    },
  };
}
export type Api = ReturnType<typeof github>;
