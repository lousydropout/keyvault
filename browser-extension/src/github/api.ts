import { base64ToBuffer, bufferToBase64 } from "../utils/encryption";

export type Repository = { id: number; owner: string; name: string; branch: string };
export type FileVersion = { sha: string; text: string };
export const vaultFile = "keyvault.json";
export const snapshotFile = "keyvault-v1.json";
export const directory = "keyvault-entries";
export type Head = { sha: string; tree: string; index?: string; snapshot?: string; files: Map<string, string> };
const partPath = /^keyvault-entries\/[1-9]\d*(?:-[1-9]\d*\.group)?\.enc$/;

export class GitHubError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export class InvalidVaultFile extends GitHubError {}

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

// The Contents endpoint caps a directory response at 1,000 items. A full
// page cannot prove completeness. Use the same limit for backup and restore.
export const maxLegacyFiles = 999;
export function legacyFileCount(files: unknown): number {
  if (!Array.isArray(files) || files.length > maxLegacyFiles ||
      !files.every(file => file?.type === "file" && typeof file.name === "string"))
    throw new GitHubError("Expected a complete directory of at most 999 numbered backup files.");
  const names = new Set(files.map(file => file.name));
  for (let i = 0; i < files.length; i++)
    if (!names.has(i + ".enc")) throw new GitHubError("A numbered backup file is missing or misplaced.");
  return files.length;
}

export const maxFileBytes = 6 * 1024 * 1024;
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
    if (status === 403) throw new GitHubError(path === "/user/repos" && method === "POST"
      ? "GitHub denied creation. Go back and create the private repository on GitHub, then connect it."
      : "GitHub denied access. Check the repository and Contents permissions.", status);
    if (status === 404) throw new GitHubError("Repository or vault file unavailable. Check its name and token access.", status);
    if (status === 422 && path === "/user/repos" && method === "POST")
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
    if (path !== vaultFile && path !== snapshotFile && !partPath.test(path) && !/^entries\/\d+\.enc$/.test(path)) throw new GitHubError("Unexpected file path.");
    const file = await request(base + "/contents/" + path + "?ref=" + encodeURIComponent(ref),
      "GET", undefined, "application/vnd.github.object+json");
    if (!Number.isSafeInteger(file.size) || file.size < 1 || file.type !== "file" || file.path !== path || !checkSha(file.sha) || file.size > maxFileBytes || file.target)
      throw new InvalidVaultFile("Invalid or oversized vault file. No changes were applied.");
    // The Contents endpoint omits inline content above 1 MiB.
    const blob = file.encoding === "none" ? await request(base + "/git/blobs/" + file.sha) : file;
    if (blob.sha !== file.sha || blob.encoding !== "base64" || typeof blob.content !== "string" ||
        blob.content.length > maxFileBytes * 1.5) throw new InvalidVaultFile("GitHub returned an invalid vault file.");
    try {
      return { sha: file.sha, text: new TextDecoder("utf-8", { fatal: true }).decode(base64ToBuffer(blob.content)) };
    } catch { throw new InvalidVaultFile("GitHub returned an invalid vault file."); }
  }

  // Read one commit, including the exact tree used as the base for the next
  // write. Never mix a manifest from one branch tip with files from another.
  async function head(repo: Repository): Promise<Head | null> {
    const base = pathFor(repo.owner, repo.name);
    let commits;
    try { commits = await request(base + "/commits?sha=" + encodeURIComponent(repo.branch) + "&per_page=1"); }
    catch (error) {
      if (error instanceof GitHubError && error.status === 409) return null; // empty repository
      throw error;
    }
    const tip = Array.isArray(commits) && commits[0];
    const tree = tip?.commit?.tree?.sha;
    if (!checkSha(tip?.sha) || !checkSha(tree)) throw new GitHubError("Invalid GitHub commit.");
    async function list(id: string) {
      const result = await request(base + "/git/trees/" + id);
      if (result.sha !== id || result.truncated !== false || !Array.isArray(result.tree))
        throw new GitHubError("Could not verify the full GitHub directory.");
      return result.tree;
    }
    const result: Head = { sha: tip.sha, tree, files: new Map() };
    const invalid = new GitHubError("Unexpected files or links in the Keyvault storage paths.");
    for (const item of await list(tree)) {
      if (![vaultFile, snapshotFile, directory].includes(item.path)) continue;
      if (!checkSha(item.sha)) throw invalid;
      if (item.path === directory) {
        if (item.type !== "tree") throw invalid;
        for (const file of await list(item.sha)) {
          const path = directory + "/" + file.path;
          if (file.mode !== "100644" || file.type !== "blob" || !partPath.test(path) || !checkSha(file.sha)) throw invalid;
          result.files.set(path, file.sha);
        }
      } else {
        if (item.mode !== "100644" || item.type !== "blob") throw invalid;
        if (item.path === vaultFile) result.index = item.sha;
        else result.snapshot = item.sha;
      }
    }
    return result;
  }

  async function publish(repo: Repository, base: Head, index: string, changes: Map<string, string | null>) {
    const root = pathFor(repo.owner, repo.name) + "/git";
    const files: object[] = [{ path: vaultFile, mode: "100644", type: "blob", content: index }];
    for (const [path, text] of changes) {
      const group = path.endsWith(".group.enc");
      if (!partPath.test(path) || (!group && (base.files.has(path) || text === null)) ||
          (text === null && !base.files.has(path)))
        throw new GitHubError("Unexpected change to a numbered entry.");
      files.push({ path, mode: "100644", type: "blob", ...(text === null ? { sha: null } : { content: text }) });
    }
    if (base.snapshot) files.push({ path: snapshotFile, mode: "100644", type: "blob", sha: null });
    sameRepository(repo, await inspect(repo.owner, repo.name));
    const tree = await request(root + "/trees", "POST", { base_tree: base.tree, tree: files });
    if (!checkSha(tree?.sha)) throw new GitHubError("Invalid GitHub tree.");
    const commit = await request(root + "/commits", "POST", {
      message: "Append encrypted Keyvault changes", tree: tree.sha, parents: [base.sha],
    });
    if (!checkSha(commit?.sha)) throw new GitHubError("Invalid GitHub commit.");
    // A competing writer creates a sibling commit. Only one can fast-forward.
    const branch = repo.branch.split("/").map(encodeURIComponent).join("/");
    const moved = await request(root + "/refs/heads/" + branch, "PATCH", { sha: commit.sha, force: false });
    if (moved?.object?.sha !== commit.sha) throw new GitHubError("GitHub did not confirm the branch update.");
    return commit.sha as string;
  }

  return {
    head, publish,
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
    async write(repo: Repository, text: string) {
      const bytes = new TextEncoder().encode(text);
      if (bytes.length > maxFileBytes) throw new GitHubError("The encrypted vault exceeds the 6 MiB file limit. Keep a local export.");
      // Recheck access, identity and privacy immediately before every upload.
      sameRepository(repo, await inspect(repo.owner, repo.name));
      const result = await request(pathFor(repo.owner, repo.name) + "/contents/" + vaultFile, "PUT", {
        message: "Initialize Keyvault storage", branch: repo.branch,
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
      const count = legacyFileCount(files);
      if (!count) throw new GitHubError("No numbered backup files found.");
      const entries = [];
      for (let i = 0; i < count; i++) {
        entries.push((await read(repo, "entries/" + i + ".enc", sha)).text);
      }
      return entries;
    },
  };
}
export type Api = ReturnType<typeof github>;
