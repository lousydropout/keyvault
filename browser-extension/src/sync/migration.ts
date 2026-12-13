import { credentialRevisionKey, decryptEntry, type Cred } from "../utils/credentials";
import { hash, parseEncryptedText } from "../utils/encryption";
import { decodeEntry, type Scope, type Envelope } from "./protocol";

export type History = { legacy: { credential: Cred; id: string }[]; versioned: Envelope[]; pending: Cred[] };

// Build the snapshot without modifying legacy stores. Reject the entire import
// on an unreadable record, so a partial read cannot masquerade as a full vault.
export async function readHistory(key: CryptoKey, scope: Scope, entries: string[], pending: Cred[]): Promise<History> {
  const legacy = new Map<string, { credential: Cred; id: string }>();
  const versioned: Envelope[] = [];
  for (const entry of entries) {
    const encrypted = parseEncryptedText(entry);
    if (encrypted.wire) {
      versioned.push((await decodeEntry(key, scope, entry)).row);
    } else {
      const result = await decryptEntry(key, encrypted, 0, scope, true);
      if (!result.success) throw result.error;
      // Reconstruct the same virtual ancestor from the original encrypted
      // bundle on another device, without exposing a hash of the password.
      for (const [index, credential] of result.creds.entries()) {
        const revision = credentialRevisionKey(credential);
        if (legacy.has(revision)) continue;
        const seed = await hash(JSON.stringify(["legacy", scope.vault, scope.epoch, entry, index]));
        const id = [seed.slice(0, 8), seed.slice(8, 12), "4" + seed.slice(13, 16),
          "8" + seed.slice(17, 20), seed.slice(20, 32)].join("-");
        legacy.set(revision, { credential, id });
      }
    }
  }
  return { legacy: [...legacy.values()], versioned, pending: structuredClone(pending) };
}
