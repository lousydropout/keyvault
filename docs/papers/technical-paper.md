# Keyvault technical paper

**Storage, synchronization and failure recovery** · December 2026

[Read online](https://www.blockchainkeyvault.com/papers/technical-paper) · [PDF](../../output/pdf/keyvault-technical-paper.pdf) · [White paper](white-paper.md) · [Mathematics](mathematics.md) · [User guide](../guide/keyvault-user-guide.md)

## Abstract and scope

Keyvault has two replication paths with different units of consistency. GitHub stores a signed snapshot of a revision log. Blockchain mode publishes batches of encrypted entries and can use an independent server to exchange edits before publication. A single “saved” flag cannot describe both paths. This paper identifies the verification point for each operation and what survives interruption.

The baseline is the [v0.5.0 extension](https://github.com/lousydropout/keyvault/tree/v0.5.0/browser-extension). Relative source links track the current repository. The wallet page is deployed separately. Mobile and agent previews on the main branch are separate clients, outside the Chrome package.

## Component boundaries

| Component | Data and authority | Boundary |
|---|---|---|
| Chrome side panel | Unlocked records, vault keys, GitHub authorization and approvals | Trusted extension context. Locks and logout invalidate session handles. |
| Content scripts | Active origin, selected fill values, WebAuthn requests and responses | Page input is untrusted. A page can read a password filled into its fields. |
| GitHub API | Token, repository metadata and signed encrypted snapshot | Controls access and availability. A repository write alone cannot sign new vault contents. |
| Wallet page and MetaMask | Address, target chain, transaction data and encrypted entries | The user approves network writes. This page does not need the vault key. |
| Optional cache | Signed policy, requests and encrypted records | Can delay or omit records. A successful cache write leaves publication pending. |

See [Chrome permissions](../../PRIVACY.md) and the [source manifest directory](../../browser-extension/manifests).

## Local persistence

The [local storage adapter](../../browser-extension/src/utils/localVault.ts) seals selected fields under a profile key, including credential data, the portable key, GitHub configuration and sync journals. A sealed box contains a version marker, IV and ciphertext. The field name is authenticated. Settings outside the protected list can remain readable.

The profile header records the unlock policy. Passphrase profiles can unwrap the same key through either of two slots. [Remembered access](../../browser-extension/src/utils/rememberedKey.ts) stores session or persistent key material according to policy. A timed interval runs from unlock. Policy changes can re-encrypt local data without rotating the portable secret.

The adapter serializes mutations under a browser lock and checks the session when committing work. Logout clears the profile’s local state. A restored profile must independently establish access to the provider and import the portable key. A new passphrase alone cannot do that.

## GitHub replication

The [API adapter](../../browser-extension/src/github/api.ts) checks the account and private repository, including its numeric identity and default branch. The normal flow uses a fine-grained token with Contents read/write on one repository. The extension reads and writes `keyvault-v1.json`. The signed snapshot contains four fields.

| Field | Encoding |
|---|---|
| `format` | Literal `keyvault-github-v1` |
| `iv` | Base64 of a fresh 12-byte IV |
| `ciphertext` | Base64 of encrypted MessagePack data and GCM tag |
| `signature` | Hex Ed25519 signature covering format, repository ID, vault ID, IV and ciphertext |

The [history implementation](../../browser-extension/src/github/history.ts) validates credentials and includes deletions. See the [exact signing input](mathematics.md#4-authenticity-and-freshness-on-github). The repository token and local passphrase are outside the snapshot.

### Read, merge and commit

1. Check the local history against its saved prefix checkpoint. Recheck repository identity and fetch the remote file and its blob SHA.
2. Verify the signature, decrypt, validate each row and verify the same prefix on the remote history. A missing linked file stops sync.
3. Compare the local and remote suffixes by complete revision identity. Omit local revisions already present remotely. This handles a previous write whose response was lost.
4. Compare the latest distinct changes for each credential type and ID. Disjoint changes merge automatically. For a collision, present both versions. Bind the choice to the remote SHA and local digest so a stale choice cannot silently resolve a different conflict.
5. Preserve both histories. For each explicit resolution, append the selected value with a timestamp later than both alternatives. Write against the observed SHA. A concurrent update can invalidate that write.
6. Read the result back and match both SHA and exact contents before accepting the upload checkpoint. A read with no local additions can adopt the verified remote log without writing.

**Example.** Both browsers start at `[A]`. One edits A to B while the other edits A to C. If B arrives first, the other browser compares B and C. Selecting C yields `[A,B,C,C′]` where C′ records that decision. If C had instead been a new login, no resolution row would be necessary.

The client processes the whole file. Transfer and history validation grow with the serialized log, even for a single edit. The adapter limits file size to 6 MiB. A new profile lacks the previously trusted checkpoint. A valid older snapshot can therefore pass initial verification. Independent exports and a second profile help detect loss.

## Blockchain publication

The [wire codec](../../frontend/src/lib/wire.ts) accepts legacy IV-plus-ciphertext strings and versioned records. In a versioned record, `binding` is itself compact JSON text.

```text
binding = JSON.stringify(["keyvault-sync", 1, vault, epoch, item, id, parents])
wire    = JSON.stringify([binding, iv, ciphertext])
```

The [sync protocol](../../browser-extension/src/sync/protocol.ts) decrypts the inner binding and credential, compares the binding to the transmitted header and validates the credential. Parent references describe revision ancestry. Exposed identifiers reveal relationships even though the login values are encrypted.

**Optional server.** The [signing module](../../shared/signing.ts) uses distinct labels for policy, request and record signatures. Request proofs cover the policy revision, timestamp, nonce, action and its arguments. The service can use local SQLite or a hosted database. The extension talks to a sync endpoint. Database credentials belong on the server. Disabling this path stops new automatic transfers from that profile.

**Manual publication.** The extension sends encrypted entries to the configured wallet page. The [submission machine](../../frontend/src/machines/batchSubmission.machine.ts) checks the expected wallet and chain before submitting. The [contract](../../contract/contracts/Keyvault.sol) accepts at most 20 entries per batch under the sender. It does not validate the off-chain credential schema or guarantee that an account keeps its history. Resetting the count permits later writes to reuse slots. Historical transaction input remains public.

The [publication verifier](../../frontend/src/machines/publication.ts) checks receipt identity, sender, destination, exact calldata and canonical block. It checks finality outside the local development chain and compares the stored range against the submitted entries. The extension also tracks [publication state](../../browser-extension/src/sync/browserPublication.ts). If broadcast status is unknown, check wallet activity and reconnect the transaction hash before sending again. Retrying blindly can duplicate writes and fees.

## Authentication and other clients

- [One-time codes](../../browser-extension/src/utils/otp.ts) use a time step or an unsigned 64-bit counter stored as decimal text. Generating HOTP advances state. Concurrent offline generators can reuse a counter. Use one device at a time.
- [Passkeys](../../browser-extension/src/utils/passkeys.ts) use ES256 and no attestation. Approval is scoped to the active origin and relying party. A fresh passphrase check supplies user verification when required. Encrypted exports can include the private key.
- [Mobile](../../mobile/docs/user-guide.md) exchanges encrypted snapshots manually. It retains OTP and passkey fields for transfer. Its device unlock and backup recovery code are separate from browser protection.
- [Agent host](../../agent-cli/USER_GUIDE.md) uses dedicated provider tokens and a scoped local socket. Isolate the owner environment. A socket label cannot authenticate an agent with access to that socket.

## Verification

Use a disposable checkout with Node.js 24 and Bun. Run from the repository root. Browser scripts rebuild the extension. Never point a personal vault at a test build.

| Command | Evidence |
|---|---|
| `bun install --frozen-lockfile` then `bun run test` | Unit and integration checks including key derivation, OTP vectors, merge logic, hooks and contract behavior |
| `bunx playwright-core install chromium` then `bun run test:protection` | Browser lock, recovery and remembered-access transitions |
| `bun run test:authenticators` | Synthetic origin, registration and assertion checks |
| `bun run test:github-vault` | Disposable browser profiles and mock GitHub API |
| `bun run test:publication` | Local Anvil, simulated wallet, transaction recovery and multiple profiles. Build contract artifacts with `bun run test:contract` first. |

These checks cannot establish production provider availability, behavior on every relying party, device integrity or absence of vulnerabilities. For release-specific packaging and permission checks see the [Chrome release notes](../releases/chrome-0.5.0.md).
