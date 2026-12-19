# Keyvault extension security model

Scope is the 0.7.0 Chrome candidate. See the [privacy policy](../../PRIVACY.md), [format details](../../docs/papers/mathematics.md) and [internal test evidence](../../docs/reviews/2026-12-19-release-followup.md). Earlier installations may still contain unprotected legacy data until migration succeeds.

## Which key do I need?

| Material | What it allows | What to keep separate |
|---|---|---|
| Local passphrase or recovery code | Unlock or recover this browser’s protected copy while its data exists | A recovery code cannot reconstruct a cleared profile. |
| Vault key file | Decrypt matching vault history and derive signing material | Keep the file away from encrypted history and connection exports. Treat the file as a secret. |
| GitHub token or S3 credentials | Access provider data within the account grant | Revoke these at the provider. Disconnecting in one browser does not revoke other copies. |
| Encrypted sync connections export | Restore provider settings and credentials using the matching vault key | This file and the key together may give someone both storage access and vault access. |

## Browser and local protection

[The background worker](../../browser-extension/src/scripts/background.chrome.ts) requests trusted-context access to extension local storage. Ordinary websites cannot read that namespace directly. Content scripts interact with the extension through messages. This boundary depends on Chromium enforcing isolation and on trusted extension code handling requests correctly.

[Local protection](../../browser-extension/src/utils/localVault.ts) encrypts sensitive fields with a separate AES-GCM data key and fresh random 12-byte IVs. With passphrase protection, Keyvault wraps the data key separately for the passphrase and recovery code. [Each wrap](../../shared/vaultCrypto.ts) derives an AES-KW key using PBKDF2-HMAC-SHA-512 with one million iterations and a fresh salt. Public settings and counts may remain readable. Session-based unlock uses browser session memory. Timed unlock uses a non-exportable key in extension IndexedDB. The extension checks the deadline. No-passphrase mode retains a key without an expiry. Someone controlling a usable profile can exercise remembered access.

The unlocked extension needs plaintext for requested operations. A compromised browser, operating system or extension update can expose it. Locking limits further use but cannot erase prior copies, guarantee memory erasure or clear system clipboard history. Fill shares selected fields with the page and its scripts. CSV exports contain plaintext. Software passkeys and authenticator seeds can share a vault with passwords. Keep an independent recovery method.

## Remote copies and trust

[New vaults](../../browser-extension/src/sync/vaultKeys.ts) start with 32 random bytes. HKDF-SHA-256 derives separate AES-256-GCM encryption, Ed25519 signing and transfer material. Legacy JWK imports retain their original encryption key. Changing local protection does not revoke an exported vault key.

GitHub and S3 receive encrypted vault records and authentication information needed for access. GitHub receives a bearer token. S3 receives signed requests including the access key ID and any temporary session token. The S3 signing secret stays local during requests. Use a trusted endpoint. Providers can observe paths, sizes and timing. The optional sync server receives signed requests, encrypted updates and identifiers. Wallet publication exposes public addresses, transactions and encrypted history. Public records and provider versions can outlast deletion.

Authenticated records can detect changed data. They cannot force a provider to return all records or the newest valid history. Keep a signed checkpoint independently to detect rollback through that revision. Later updates still need independent verification. A provider outage, lost key, unavailable wallet or contract failure can prevent recovery. Test restoration in a fresh profile before relying on backups.
