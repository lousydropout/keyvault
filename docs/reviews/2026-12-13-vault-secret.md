# One backup for a personal vault

December 13, 2026

## What to save

Download **Vault backup** during setup or in Settings. New vaults use `keyvault_backup.json`. Existing vaults keep their original `encryption_key.json` file. Either file is unencrypted. Store it somewhere private and recoverable. Anyone with the file can decrypt records and sign cache updates. Keep wallet recovery material separately for blockchain publication.

On another browser, set a local passphrase, select your wallet and choose **Import vault backup**. Select the original file or paste its complete JSON. There is no pairing request, device list or separate owner key. Use a current browser with Web Crypto support for Ed25519 and HKDF. Earlier extension versions do not understand the new master backup format.

The local recovery code resets a browser's passphrase only while its profile data survives. It cannot replace the vault backup. The backup restores keys, not the contents of pending work saved only on a lost device. The extension still publishes legacy bundles. [Automatic sync](2026-12-13-automatic-sync.md) can fetch encrypted updates from a configured service while the panel is unlocked.

## What changed

- A new vault generates a random 32-byte secret. [Key derivation](../../browser-extension/src/sync/vaultKeys.ts) uses [HKDF-SHA-256](https://www.rfc-editor.org/rfc/rfc5869.html) with salt `keyvault/v1` and separate labels `master/aes-256-gcm` and `master/ed25519`. Each output is 32 bytes. The file includes the public signing key as a consistency check. Protect the source of the file because someone could replace the whole backup.
- A legacy AES-256 JWK retains its exact AES key for past and future records. It derives a signing seed with the label `legacy-jwk/ed25519`. There is no automatic re-encryption or on-chain rewrite. Anyone who previously received that JWK can derive the same signing authority.
- The full Ed25519 public key identifies the signer. A deterministic UUID derived from it routes versioned records using the existing wire format and initial epoch 1. The [signed cache](../../shared/signing.ts) retains request replay checks and an explicit, signed public-read setting. Reads default to private. A signature identifies the vault and cannot distinguish users or devices.
- The experimental device-based cache and its random scopes remain separate. No old staging rows were deleted, migrated or silently trusted. Old encrypted signing material, if present in a profile, stays protected and unused. A prior experimental journal with a different UUID requires explicit reconciliation before reuse. The new file cannot reconstruct historical random identifiers.

## If a device or backup is lost

Public chain data is encrypted. Losing the secret to someone else lets them decrypt those historical records and sign new cache updates. Changing a local passphrase does not invalidate their copy. A device-specific signing system could still block future writes, but this design intentionally gives every copy of the backup equal authority.

If the secret may have leaked, treat affected credentials as exposed. Change them with their providers, revoke affected sessions, and move future work to a fresh vault secret and identity. There is no automatic rotation or migration tool yet. Preserve a known-good backup before changing anything. A fresh key cannot make public historical ciphertext inaccessible to someone who already copied the old key.

## Verification and limits

The working-tree suite passed 820 tests. Both Chrome and Firefox production builds passed. [Fixed test vectors](../../browser-extension/src/sync/vaultKeys.test.ts) cover AES and signing derivation, legacy decryption and corrupted backups. The Chromium test ran against local SQLite and again with Turso staging. A second profile received a single exported backup, reproduced the vault identity and resumed an interrupted publication without receiving the backup again. A wrong secret failed authentication. The synthetic profiles converged after conflicting edits, and a clean profile restored the resolved record from the local chain with the cache offline.

The [test runner](../../frontend/test/e2e/publication.mjs) drives the vault APIs and supplies the local service with a trusted public key and read-policy revision. It uses a test wallet and Anvil. A [subsequent integration test](2026-12-13-automatic-sync.md) verified recognition of another browser’s blockchain confirmation. Production service provisioning, a deployed API and a manual review of the recovery UI remain open. No production deployment or real credential migration occurred.
