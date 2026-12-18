import { decrypt, encrypt, hash } from "../utils/encryption";
import { InvalidVaultFile, maxFileBytes, partPath, requireActive, StorageError, vaultFile,
  type Destination, type Head, type ObjectStore, type Repository, type VaultStorage } from "./types";

export async function location(destination: Destination): Promise<Repository> {
  const s3 = destination.kind === "s3";
  const parts = s3 ? ["s3", destination.url, destination.region] : ["drive", destination.account];
  const branch = await hash(JSON.stringify(["keyvault-objects-v1", ...parts]));
  return { destination, id: 0, branch, owner: destination.kind, name: s3 ? destination.url : "Keyvault app data" };
}

const invalid = () => new InvalidVaultFile("Could not verify the encrypted storage data. Check the location and original vault backup.");
const blob = (text: string) => hash("blob " + text.length + "\0" + text);
type Entry = { id: string; sha: string };
type Manifest = { location: string; index: string; files: [string, Entry][] };

// Publish immutable objects first. Only the conditional manifest write makes
// them visible to readers. A failed race can leave unreferenced ciphertext.
export function objects(store: ObjectStore, destination: Destination, key: CryptoKey, active: () => boolean): VaultStorage {
  let snapshot: { head: Head; index: string; entries: Map<string, Entry> } | undefined;
  async function verify(repo: Repository) {
    const target = await location(destination);
    requireActive(active);
    if (repo.id !== target.id || repo.branch !== target.branch) throw invalid();
  }
  return {
    verify,
    async head(repo) {
      await verify(repo);
      snapshot = undefined;
      const version = await store.latest();
      requireActive(active);
      const entries = new Map<string, Entry>();
      const head: Head = { sha: version?.sha ?? "empty", tree: "", files: new Map() };
      let index = "";
      if (version) {
        try {
          const data = await decrypt(key, JSON.parse(version.text)) as Manifest;
          if (data.location !== repo.branch || !Array.isArray(data.files) || typeof data.index !== "string" || !data.index)
            throw invalid();
          index = data.index;
          head.index = await blob(index);
          for (const [path, entry] of data.files) {
            if (!partPath.test(path) || entries.has(path) || !/^[a-zA-Z0-9_-]{1,256}$/.test(entry.id) ||
                !/^[a-f0-9]{64}$/.test(entry.sha)) throw invalid();
            entries.set(path, entry);
            head.files.set(path, entry.sha);
          }
        } catch { throw invalid(); }
      }
      snapshot = { head, index, entries };
      return head;
    },
    async read(repo, path, version) {
      await verify(repo);
      if (!snapshot || snapshot.head.sha !== version) throw invalid();
      if (path === vaultFile && snapshot.head.index) return { sha: snapshot.head.index, text: snapshot.index };
      const entry = snapshot.entries.get(path);
      if (!entry) throw invalid();
      const text = await store.get(entry.id);
      requireActive(active);
      if (await blob(text) !== entry.sha) throw invalid();
      return { text, sha: entry.sha };
    },
    async publish(repo, base, index, changes) {
      await verify(repo);
      if (!snapshot || snapshot.head !== base) throw invalid();
      // Reject incompatible or underprivileged destinations before uploading any vault batches.
      if (!base.index) await store.prepareCreate?.();
      const entries = new Map(snapshot.entries);
      for (const [path, body] of changes) {
        requireActive(active);
        if (!partPath.test(path)) throw invalid();
        if (body === null) entries.delete(path);
        else entries.set(path, { id: await store.put(body), sha: await blob(body) });
      }
      const text = JSON.stringify(await encrypt(key, { location: repo.branch, index, files: [...entries] }));
      if (text.length > maxFileBytes) throw new StorageError("The encrypted file list exceeds 6 MiB. Keep a local export.");
      requireActive(active);
      return store.commit(base.index ? base.sha : null, text);
    },
  };
}
