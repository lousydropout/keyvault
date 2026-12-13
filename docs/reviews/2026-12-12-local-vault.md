# Local vault protection and autofill

December 12, 2026 · Working-tree implementation following commit `e55e7a7`

## First use and migration

The side panel starts locked. On the first launch after upgrade, choose a unique passphrase of at least 15 characters. Store the displayed local recovery code separately before continuing. Existing browser records remain in their previous format until setup completes. Close older extension windows before upgrading.

The extension generates a separate random AES-256 key for the browser profile. It wraps that key twice using the existing PBKDF2-SHA-512 and AES-KW helpers, with independent random salts and one million iterations. One copy uses the passphrase and one uses a random 256-bit recovery code. The passphrase and code are never written to extension storage. The local key stays in memory while unlocked.

Setup encrypts and checks each existing protected value in memory before submitting the header and replacements together in one browser storage write. It never clears the original store first. A rejected write leaves setup incomplete. An existing header prevents a second setup from replacing the key. If the header is missing and sealed records exist, setup refuses to overwrite them. No guarantee of secure deletion of earlier profile files or backups is possible.

Protected values include the chain JWK, pending and cached credentials, keypairs, private keys, secret shares, GitHub repository configurations including tokens, and edit records written through the hook. Each uses AES-GCM with a fresh 96-bit IV and authenticated field name and version. The wallet address, selected chains, counts, navigation state and already encrypted chain blobs remain outside this layer. Browser storage still reveals sizes and access patterns. See [OWASP storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html) and [Web Crypto AES-GCM parameters](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams).

## Lock and recovery

- **Lock vault** unmounts the panel contents, drops the active local key reference and broadcasts a lock to other open panels. Each panel also locks on page hide or after five minutes without pointer-down or keyboard input. Pending work stays stored. Stale setters reject writes after a session changes.
- **Use recovery code** verifies this profile's records and wraps the same local key with a replacement passphrase. The existing recovery code stays valid. Anyone with the code and profile can unlock the data.
- **Encryption key export** remains a separate unencrypted chain-key backup. Keep it private. It can restore published records on a new device. The local recovery code cannot reconstruct a deleted browser profile, and a chain key alone cannot recover unpublished edits. Losing both local unlock methods can make those edits inaccessible.

The former destructive logout has been removed. Locking keeps the configured wallet. A separate verified account-switch or erase flow remains future work.

## Autofill and browser packaging

New credentials default to the active HTTPS origin. A saved explicit HTTPS URL must match the scheme, hostname and port of the current tab. The content script checks the live top-level origin again before filling. Ambiguous hostname-only records remain in All Credentials. Edit their URL to include the correct HTTPS origin. The content script no longer asks the browser credential manager to store the submitted password.

Chrome and Firefox builds passed in isolated directories. Both generated content scripts parsed as classic scripts. Automated tests exercise migration, failed writes, invalid passphrases and codes, recovery, stale sessions, tampering, panel lock/unlock, origin matching and navigation before fill. Run `bun run test` from the root.

## Limits and next checks

The storage tests use Web Crypto and simulated browser storage and locks. Before a rollout, exercise a copied legacy profile with synthetic records in installed Chrome and Firefox, including browser restart, simultaneous panels, inactivity lock, quota failure, key export/import and recovery. Keep independent backups. No live user profile was migrated during development.

Locking does not guarantee memory erasure or cancel every already-started browser operation. Authenticated encryption does not detect deletion or rollback of a complete valid snapshot. Compromise of the running extension or the destination website is outside this protection. The database staging adapter, cross-device conflict resolution, durable submission recovery and finality verification remain separate milestones.
