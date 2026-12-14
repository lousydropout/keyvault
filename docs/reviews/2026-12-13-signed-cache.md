# Accountless cache authorization review

December 13, 2026

**Historical report.** The [single-backup model](2026-12-13-vault-secret.md) supersedes the per-device authorization design below. Current personal vaults use one shared signing identity.

## Decision

Use Ed25519 signatures to authorize off-chain writes. Each device signs with its own key. The vault owner approves the device list with a separate key. The existing AES-GCM key encrypts credentials and the wallet still authorizes blockchain transactions. No user account or wallet signature is required for a cache edit.

Reads require an enrolled device by default. An owner can sign a policy with `publicRead` enabled to allow anonymous retrieval of encrypted records. This choice is opt-in because a cache observer can learn device public keys, record sizes, revision relationships and timing. Switching back to private reads cannot recall earlier downloads.

## What was verified

The working-tree suite passed 816 tests across five suites. Chrome and Firefox production builds passed. Only Chromium ran the end-to-end scenario.

The Chromium integration ran with SQLite and again with Turso staging behind a local API. The owner profile enrolled two distinct device keys. The second profile retained its key across restart. Both profiles exchanged signed edits, preserved the conflict and converged on the resolution. A third profile with the same AES key could neither read private history nor write to the cache. It could still restore from the local blockchain after the cache stopped. Five signed synthetic records were added to Turso. The five earlier unsigned test records remain in a separate namespace.

The [authorization tests](../../cache/signing.test.ts) cover wrong owners, modified policies, obsolete revisions, explicit anonymous reads, revocation, retained signatures, expired requests, replay, changed ordering and ciphertext substitution. The [mounted storage tests](../../frontend/test/extension-hooks/persistence.test.tsx) exercise simultaneous key creation, encrypted storage, lock and unlock. Production key enrollment, manual wallet prompts and public infrastructure were outside the test.

## Trust and recovery

1. The [extension](../../browser-extension/src/sync/signingKey.ts) stores signing material under the local vault's encryption. Locking invalidates old signing handles. The owner profile has an additional key. Backing up the AES key alone does not restore owner authority.
2. The [owner policy](../../shared/signing.ts) binds tenant, vault, key epoch, owner public key, revision, enrolled devices, read visibility and retained historical signatures. The client and API need an independently trusted owner key and current revision. The test runner supplies both. Never let the cache choose its own trust anchor.
3. Each append carries a device signature over the exact encrypted operation, including its IDs and parents. A separate signature binds the ordered request, policy revision, timestamp and nonce. The [API](../../cache/http.ts) verifies both before storage. The [receiving client](../../browser-extension/src/sync/httpCache.ts) verifies every stored signature before the protocol authenticates and commits decrypted content. A signature identifies the device that staged the record. That device can also import existing chain history.
4. Signed records use a separate cache namespace. The chain still receives the original encrypted wire strings, so existing readers and wallet verification remain compatible. No unsigned cache record is silently upgraded.
5. Revocation requires a new owner-signed policy and updated trusted revision at each verifier. Remove the device and retain only signatures for its previously verified records that should remain readable. Missing approvals stop a pull at the affected page. A revoked device may still possess copies and the AES key. Rotate the encryption key and epoch when confidentiality requires it.
6. Requests allow 60 seconds of clock skew. Each API process remembers accepted request signatures for the validity window. A fresh request can retry the same immutable operations. The storage transaction prevents duplicate appends across restarts. Private read replay protection across multiple API instances requires shared replay tracking.

## Before public deployment

- Add a pairing and recovery flow. Authenticate the owner key out of band, display the joining device fingerprint and persist the latest policy revision independently of Turso. Never automatically trust the first key presented to an open endpoint.
- Implement durable policy distribution and atomic revocation across workers. Address in-flight writes, owner key recovery and a scalable alternative to retaining individual historical signatures.
- Add rate limits and shared replay protection. Keep the database token server-side. Treat cache deletion, omission and divergent histories as possible even with signature checks.
- Reconcile external blockchain publications before offering another signature. The signed cache cannot certify chain finality.

## Reproduce

Run `bun run test:cache` and `bun run test:publication` for local coverage. The [staging guide](2026-12-13-turso.md) explains the explicit hosted test. Every hosted run writes synthetic data. The [Web Crypto implementation](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/sign) uses Ed25519 with separate message prefixes for policy, request and record signatures.
