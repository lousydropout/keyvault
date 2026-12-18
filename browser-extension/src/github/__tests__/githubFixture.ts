import { GitHubError, snapshotFile, vaultFile, type Api, type Repository } from "../api";
import { hash } from "../../utils/encryption";

const blobId = (text: string) => hash("blob " + text.length + "\0" + text);

export function githubFixture(repo: Repository) {
  const files = new Map<string, string>();
  const reads: string[] = [];
  let writes = 0;
  const api: Api = {
    async verify() {}, async account() { return repo.owner; }, async inspect() { return repo; },
    async create() { return repo; }, async legacy() { return []; },
    async head() {
      const entries = new Map<string, string>();
      for (const [name, text] of files) if (name.startsWith("keyvault-entries/")) entries.set(name, await blobId(text));
      const id = async (path: string) => files.has(path) ? blobId(files.get(path)!) : undefined;
      return { sha: String(writes), tree: "tree", index: await id(vaultFile), snapshot: await id(snapshotFile), files: entries };
    },
    async read(_repo, path = vaultFile) {
      reads.push(path);
      const text = files.get(path);
      if (!text) throw new Error("missing");
      return { text, sha: await blobId(text) };
    },
    async write() { throw new Error("unexpected bootstrap"); },
    async publish(_repo, head, index, changes) {
      if (String(writes) !== head.sha) throw new GitHubError("stale", 409);
      if (head.snapshot) files.delete(snapshotFile);
      for (const [path, data] of changes) {
        if (data === null) files.delete(path);
        else files.set(path, data);
      }
      files.set(vaultFile, index);
      return String(++writes);
    },
  };
  return { api, files, reads, writes: () => writes };
}
