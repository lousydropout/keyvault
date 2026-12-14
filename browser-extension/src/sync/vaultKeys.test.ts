import { expect, it } from "bun:test";
import { createVaultBackup, openVaultKeys, scopeForKey } from "./vaultKeys";
import { base64ToBuffer, decrypt, encrypt, importCryptoKey } from "../utils/encryption";
import { decryptEntry, encryptEntries, basePasswordCred } from "../utils/credentials";
import { signRecord, verifyRecord } from "../../../shared/signing";
import { serialize, emptyJournal, SyncProtocol, type Journal } from "./protocol";

// Fixed synthetic input. Expected values computed independently using Node crypto.
const master = { format: "keyvault-master-v1" as const, secret: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
  publicKey: "e1c2129c75ebeb903ee2c9d5a65748d78cdd18a8f9fb188341efccfae260ae75" };
const legacy = { kty: "oct", k: master.secret.slice(0, -1), alg: "A256GCM", ext: true, key_ops: ["encrypt", "decrypt"] };

it("derives stable, separate encryption and signing keys for a versioned vault", async () => {
  const { key, signing, scope } = await openVaultKeys(master);
  expect(key.extractable).toBe(false);
  expect(signing.publicKey).toBe(master.publicKey);
  expect(scopeForKey(key)).toEqual(scope);
  const sample = await crypto.subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, key, new TextEncoder().encode("test"));
  expect(Buffer.from(sample).toString("hex")).toBe("69d080af83eea411d89dc8ca236945238284a042");
  const original = await importCryptoKey(legacy);
  await expect(decrypt(original, await encrypt(key, { sample: true }))).rejects.toThrow();
});

it("preserves the exact historical AES key and derives a separate legacy signing identity", async () => {
  const old = await importCryptoKey(legacy);
  const original = await encryptEntries(old, [{ ...basePasswordCred, id: 9, url: "https://example.test" }]);
  const restored = await openVaultKeys(legacy);
  expect(restored.signing.publicKey).toBe("40c0603499cd433d9ee7045a9858d047aab40617235b09740d45118b8f33d834");
  expect(await decryptEntry(restored.key, original)).toMatchObject({ success: true, creds: [{ id: 9 }] });
  expect(await decrypt(old, await encrypt(restored.key, { sample: true }))).toEqual({ sample: true });
  expect((await openVaultKeys(legacy)).scope).toEqual(restored.scope);
});

it("restores signed cache and chain records from the same file with no journal or enrollment", async () => {
  const backup = await createVaultBackup();
  expect(base64ToBuffer(backup.secret).byteLength).toBe(32);
  const first = await openVaultKeys(backup);
  const journal = emptyJournal(first.scope);
  const protocol = new SyncProtocol(first.scope, first.key, {
    async update<T>(change: (state: Journal) => T) { return change(journal); },
  });
  const row = await protocol.save({ ...basePasswordCred, id: 42, url: "https://example.test" });
  const wire = serialize(row);
  const policy = { ...first.scope, publicKey: backup.publicKey, revision: 1, publicRead: false, tenant: "test" };
  const signed = await signRecord(policy, first.signing, wire);
  const second = await openVaultKeys(JSON.parse(JSON.stringify(backup)));
  expect(second.scope).toEqual(first.scope);
  expect(await signRecord(policy, second.signing, wire)).toEqual(signed);
  expect(await verifyRecord(policy, signed)).toEqual(row);
  expect(await decryptEntry(second.key, { ...row, wire })).toMatchObject({ success: true, creds: [{ id: 42 }] });
});

it("rejects corrupted or ambiguous backups before replacement", async () => {
  const other = await createVaultBackup();
  for (const invalid of [{ ...master, publicKey: other.publicKey }, { ...master, secret: "short" },
    { ...legacy, ...master }, { ...legacy, format: "future" }, { ...legacy, k: "AA" }]) {
    await expect(openVaultKeys(invalid as typeof master)).rejects.toThrow();
  }
});
