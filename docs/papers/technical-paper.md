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

## Profile lifecycle and key rotation

Consider two windows that share an unlocked profile. Window A starts reading a repository. Window B changes the unlock policy. A successful HTTP response tells A nothing about whether its original key is still authorized to update this browser. The extension must check the local session again before committing the result.

### Recover a session

A passphrase header (version 1) contains two wrapped copies of the same random local key. A device header (version 2) relies on a non-extractable key in IndexedDB. For current headers, the client authenticates a proof containing the header identity, using the policy in the field name. This catches a key from a different profile or policy before trusting it with the stored fields.

| Unlock choice | Evidence checked on return |
|---|---|
| Short idle lock | The panel requires a new unlock after the session ends. |
| Fixed duration | The remembered grant and local marker must agree on header identity and start time. The start must be in the allowed interval. |
| Browser session | Remembered access depends on session storage. Screen-lock mode additionally checks permission and lock state. |
| Device access | The stored key must still be available and pass the profile checks. Losing it can require a restore. |

An hourly grant opened at 09:10 expires at 10:10. Reading a password at 10:09 buys no additional time. These checks depend on the computer clock. A missing remembered grant in a passphrase profile leads back to unlock. A missing device key cannot be fixed by inventing another key for the existing ciphertext.

### Change the protection boundary

After verifying a passphrase profile, switching its prompt interval can retain the local key. The client changes the header identity, replaces the proof and retires the old grant. Moving into or out of device mode generates a new local key and re-encrypts protected fields. The transient edit buffer is discarded. This operation leaves the portable vault key unchanged. A previously exported key file still opens the corresponding remote history.

## Repository setup and migration

A repository name is a locator. The numeric ID identifies the storage target even when a name is reused. During setup the client checks the authenticated account and repository metadata. It expects a personal private repository owned by that user and rejects forks, archives and disabled repositories. The linked configuration includes the ID and default branch. Rechecking them limits accidental writes to a replacement target. The signature binds the numeric ID. The branch check is a separate client rule.

### Choose the direction before transferring

**Restore** starts with an empty destination. Keyvault refuses to silently replace local vault data. It checks repository access, opens the downloaded file with the supplied backup key, validates the log and establishes the first checkpoint. A wrong key and a corrupted file both stop the import. The access token stays in the local encrypted configuration.

**Move** starts with an existing vault. The [storage coordinator](../../browser-extension/src/github/storage.ts) checks that automatic cache sync is off, gathers the source history and accounts for pending changes. Complete revision identities prevent a pending entry that already appears in the source from being imported twice. An ID alone would collapse a series of password changes into one row.

### Close the gap between two stores

The first upload omits a prior SHA. If GitHub reports a creation conflict, the client can accept an existing file only after verifying it and comparing its history with the intended rows. This covers a first upload whose success response never arrived. A different vault at the path requires intervention.

There is no atomic transaction across GitHub and a browser. While the upload runs, the user may edit a login. Under the local queue lock, the coordinator compares the source again before installing the new provider, rows and checkpoint. If the source changed, the remote file may already exist while the browser still uses its previous provider. Preserve both copies and compare the histories before proceeding. A provider change leaves earlier blockchain publications intact.

## GitHub replication

> This section describes the 0.5.0 release. The 0.6.1 source build uses [numbered batches and a signed index](../plans/github-storage.md#encrypted-history-and-concurrency).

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

## Concurrent edits and lost replies

The [interactive example](https://www.blockchainkeyvault.com/home#design) compresses a race into four rows. Let A be the last agreed revision of login 7. Both clients remember a count of one and the digest of the serialized list containing A. The laptop publishes B at time 110. The desktop saves C offline at time 120. Times below are illustrative milliseconds.

```text
verified prefix       [A]
GitHub                [A, B]          blob s1
desktop               [A, C]          digest d1
decision              keep B          bound to s1/d1
proposed history      [A, B, C, B']   B' time = max(now, 111, 121)
```

At local time 115, B′ gets time 121. This makes the selected value newer than both candidates even when the clock runs behind. It leaves the rejected change in the log. A deletion competes with a password edit under the same item key. If C belongs to login 8 instead, the item keys differ and the merged list ends at C.

### Three points where the answer can change

1. **Before the user chooses.** A new desktop edit changes the local digest. A new GitHub blob changes the SHA. Either change invalidates the decision for this pair of histories. Recompute the differences before applying a choice.
2. **After choosing, before writing.** Another client can win the update. The expected SHA makes the write conditional. A failed condition requires a fresh read. Retrying with a newer SHA and the old body could discard the other writer’s work.
3. **After writing, before acknowledgment.** Suppose GitHub stored all four rows but the reply was lost. The desktop still has A and C. On retry, C is already in the verified remote suffix. With no new local work, the client adopts all four rows without appending another C.

One more check protects edits made during the network round trip. The coordinator takes the local queue lock and rechecks its input before saving the result. A browser lock can serialize local writers. Only the provider sees writers on other machines.

## Snapshot size and work per edit

The GitHub path authenticates a complete log. The [file reader](../../browser-extension/src/github/api.ts) checks the requested path, size and blob identity. It can fetch a separate blob if the contents response omits inline data. The client checks encoding and uses strict UTF-8 decoding before parsing the envelope. Its 6 MiB ceiling applies to the file, including textual encodings and signature.

### Count the bytes

The [empty example](mathematics.md#7-a-complete-signed-snapshot) has 40 Base64 characters for the encrypted payload and 214 other ASCII bytes. Keep the same compact serializer, 12-byte IV and hex signature. With a MessagePack plaintext of P bytes, the file size in bytes is

```math
F(P)=214+4\left\lceil\frac{P+16}{3}\right\rceil .
```

For a 1,024-byte plaintext, 1,040 bytes enter Base64. The result takes 1,388 characters. The file is 1,602 bytes. At the ceiling of 6,291,456 bytes, at most 1,572,810 complete groups of four characters fit after the fixed fields. Multiplying by three and deducting the tag leaves 4,718,414 plaintext bytes. This is a format bound. JSON escaping, variable field sizes and retained revisions make a fixed login count misleading.

### Count repeated transfers

Suppose every edit adds exactly 600 plaintext bytes and triggers its own upload. Ignoring the initial log, the first 100 uploads process 600 times the sum of 1 through 100, or 3,030,000 added plaintext bytes. One upload after all 100 changes would process 60,000. Both end with the same growth in history. Batching delays visibility on other clients.

This model counts snapshot bytes before transport encoding. It excludes reads, verification downloads, request overhead and retries. The client also holds decoded histories, serialized text and comparison sets during a merge. Measure memory separately. A small last edit can still encounter the file limit. Removing a login adds a deletion revision and cannot reclaim all its earlier bytes.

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

## Revision ancestry and cache signatures

In blockchain mode a revision names its item and parents. For one item, start with the set of all accepted revision IDs and remove every ID mentioned as a parent. The remainder is the set of tips. This calculation depends on checking that each parent is already known and belongs to the same item. An arbitrary reference to a different login must never retire its current value.

```text
accepted in order     parents         tips after insertion
A                     []              A
B                     [A]             B
C                     [A]             B, C
D                     [B, C]          D
```

B and C are concurrent. An edit prepared against B alone misses C once both have arrived. The local writer must check its proposed parents against the current tips. A resolution names both. Timestamps cannot substitute for that ancestry check.

### What each signature covers

The identity tuple contains tenant, vault, epoch and public key. In this shorthand I expands to those four consecutive values. Each preimage is UTF-8 compact JSON of an ordered array. Quotes around the domain labels are significant.

```text
["keyvault-policy",2,I,revision,publicRead]
["keyvault-cache-record",1,I,key,wire]
["keyvault-cache-request",1,I,revision,key,time,nonce,action,argument]
```

The policy is checked against a trusted identity and revision. A record authenticates the wire string. A request binds the read cursor or write batch to one action. Verification rejects timestamps more than 60 seconds away from the verifier’s clock. A clock window bounds age. It cannot by itself prove a request has never been presented before.

### Advance only after validation

The client verifies a page before accepting the new cursor. It detects cursor loops and allows a terminal empty result to stay at the same position. A bad last record must leave the previous cursor usable for retry. A server that withholds a whole branch can still return individually valid records. Checking every signature establishes authenticity of what arrived, with no guarantee that all concurrent tips arrived.

## From publication intent to finality

A browser can close during a wallet prompt, after broadcast or after inclusion. Each interruption leaves different evidence. The extension keeps a journal so an unresolved submission can outlive a panel session.

### Reserve an exact batch

Before sending, identify the chain, contract, wallet and ordered revision IDs. A batch reserves one to twenty distinct revisions. Check parent order, exclude already reserved entries and resolve competing tips before publication. Two valid children can each descend from the same parent while still needing a choice. A topological order alone cannot settle that choice.

| Observation | Safe next action |
|---|---|
| Rejection known to precede broadcast | Release the unsent reservation. |
| Submission outcome unknown | Keep the intent. Look up the wallet transaction and reconnect its hash. |
| Hash available | Verify sender, contract and exact encoded call. A matching account alone is insufficient. |
| Matching transaction reverted | Wait for evidence of a finalized revert before making a fresh attempt. |
| Matching transaction succeeded | Check canonical inclusion, finality and stored entries before retiring pending work. |

### Read a consistent range

The [chain reader](../../browser-extension/src/sync/finality.ts) selects a finalized block on production networks. Local chain 31337 uses the latest block for development. If the observed count exceeds the local range available for comparison, the reader cannot certify that range from the current copy. It needs the missing entries. For a comparable range, the reader checks batches of at most twenty and confirms the block hash again after the reads.

A transaction receipt alone would miss a later reset of the contract’s logical count. A count alone would miss different strings at the same indices. A block number alone could refer to a replacement block after a reorganization. The verifier needs the values and their context. If the supporting evidence changes, re-evaluate publication before using an earlier success to authorize more work.

## Authentication and other clients

- [One-time codes](../../browser-extension/src/utils/otp.ts) use a time step or an unsigned 64-bit counter stored as decimal text. Generating HOTP advances state. Concurrent offline generators can reuse a counter. Use one device at a time.
- [Passkeys](../../browser-extension/src/utils/passkeys.ts) use ES256 and no attestation. Approval is scoped to the active origin and relying party. A fresh passphrase check supplies user verification when required. Encrypted exports can include the private key.
- [Mobile](../../mobile/docs/user-guide.md) exchanges encrypted snapshots manually. It retains OTP and passkey fields for transfer. Its device unlock and backup recovery code are separate from browser protection.
- [Agent host](../../agent-cli/USER_GUIDE.md) uses dedicated provider tokens and a scoped local socket. Isolate the owner environment. A socket label cannot authenticate an agent with access to that socket.

### A credential has more than one kind of state

Consider two restored browsers holding the same HOTP seed and counter 41. If both display a code offline, they compute the same value and can both save counter 42. A later merge sees no evidence that two displays occurred. A successful merge cannot reserve counters at the relying party. If that service has advanced farther, a recovered backup may be behind even when its vault signature verifies. A single active generator reduces this risk.

A passkey assertion has a different dependency. The relying party supplies a fresh challenge. The browser supplies an origin. Keyvault must constrain the request to the active site and eligible credential before signing. The relying party must independently validate the challenge, origin, relying-party hash, flags and signature. A valid signature for an earlier challenge is insufficient for a new session.

Restoring the same software key on a second device creates another place capable of making valid assertions. Disconnecting that browser from GitHub ends one storage path. To retire a compromised sign-in credential, remove its registration at the relying party and enroll a replacement.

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


### Reproduce failures deliberately

1. Run `bun test browser-extension/src/github/paper.test.ts`. The fixed public fixture opens on repository 174. Change only the repository ID to 175 and signature verification must fail. The second test unwraps the browser slot and compares all 32 recovered bytes.
2. In a mock repository, accept an upload but drop the response. Repeat sync from the unchanged profile. Count the occurrences of the pending revision and check the stored digest against the verified remote list. Expect one occurrence.
3. Give a previously synced browser a signed snapshot shorter than its checkpoint. Repeat in a clean test profile with the same portable key. Only the former has independent evidence of truncation.
4. On a local chain, interrupt after broadcast. Preserve the intent and recover using the matching hash. Compare the stored range with the encoded call. A second payment should be unnecessary.

The last three are experiments for a controlled environment. A passing fixture checks a particular serialization and cryptographic path. It says nothing about how many revisions a remote service might be hiding.
