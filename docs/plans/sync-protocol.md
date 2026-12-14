# Encrypted sync protocol v1

The [protocol](../../browser-extension/src/sync/protocol.ts), [browser journal](../../browser-extension/src/sync/browserJournal.ts) and [in-memory reference adapter](../../browser-extension/src/sync/memoryCache.ts) implement the first provider-independent milestone of [ADR-004](../../memory-bank/decisions/adr-004-encrypted-remote-staging.md). The extension and website independently check publication through their configured RPC clients. The extension saves ordinary legacy submissions and can resume prepared journal intents. The [Turso staging test](../reviews/2026-12-13-turso.md) uses a local API with a hosted database. Normal extension use does not contact Turso.

## Device lifecycle

1. After unlock, open the [single vault backup](../reviews/2026-12-13-vault-secret.md) with `openVaultKeys`. Each browser derives the same signing key, routing UUID, initial epoch and encryption key. Provisioning the service trust anchor and rotating a compromised secret remain integration work. Construct a SyncProtocol with that scope, key and browserJournal(scope). The journal supports one scope per browser profile. Drop the protocol instance on lock and construct a new one after unlock.
2. Save a new credential offline with save(credential). Keep its generated opaque item UUID with the UI model. For an edit or deletion pass the item and the heads observed when the form opened. An outdated local form fails without mutating history. Preserve the form for resolution.
3. Call pull(cache) on reconnect and push(cache, item) for items with uncopied work. Uploading marks only the snapshot as copied. Call status() to inspect pending IDs, copy acknowledgements, per-item heads and outstanding or confirmed intents. Copy status records historical acceptance. It cannot establish current availability.
4. When two edits share a parent, the second upload returns conflict and pulls remote history. Show both authenticated values using credential(id). Save a deliberate resolution referencing all current heads. Push the resulting branch, including any missing ancestors. Repeat if another writer has advanced the head. A failed pull leaves the original local edit intact.
5. Keep the entire encrypted journal. The current implementation rewrites one protected browser storage value under a Web Lock. Measure storage quota, memory, and write latency before rolling out to large vaults. A write failure rejects the operation. Never report success before the promise resolves.

## Cache contract

Use the [signed cache protocol](../reviews/2026-12-13-vault-secret.md) for HTTP access. Partition every read and write by tenant, vault and epoch. Enforce authorization independently of caller-provided IDs. The server sees opaque identifiers, parent relationships, size and timing. The encrypted payload contains a copy of the routing metadata and the credential. The client authenticates both and rejects mismatches.

Append a branch in a single transaction. Require a single item, immutable operation IDs and existing or earlier same-item parents. The previously committed head must be an ancestor of the new tip. It may be several revisions behind after offline editing. Return stored for an exact retry, conflict for a stale branch and an error for reused IDs with different bytes. Serialize competing writes to one item while allowing separate items to advance independently.

Return stable pages in append order with parents first and an opaque cursor. A page and its cursor commit together locally after verification. Invalid pages stop the pull without advancing past them. No automatic quarantine or repair service exists yet. The cache may omit data or present different histories. A fresh device cannot infer completeness from a successful pull.

## Restoring existing records

Call `migrate(entries, pending)` on an empty journal with a trusted, ordered chain snapshot and copied local pending credentials. Retain the original stores. Replaying the same snapshot is safe. Changing it after import requires reconciliation. A failed import leaves the journal unchanged.

The [reader](../../browser-extension/src/sync/migration.ts) accepts legacy concatenated IV and ciphertext strings and [versioned envelopes](../../shared/wire.ts). Only the extension authenticates the encrypted binding against the trusted vault and epoch. Never infer the trusted scope from an incoming record.

Legacy revisions are grouped by type and numeric ID in snapshot order. Keep original bundle bytes and order across devices. Each virtual ancestor ID depends on the scope, encrypted bundle and position. Distinct histories with reused numeric IDs may require manual review. Import pending work on one primary device first. Other devices should pull before editing. Two independent imports can produce different ciphertext for one virtual ancestor. On pull, a device can adopt the cached encoding once for an uncopied synthetic ancestor after authenticating both records and comparing every credential field and the complete parent binding. Ordinary operation IDs remain immutable. If simultaneous first uploads collide, pull again and resolve divergent heads before retrying.

## Publication boundary

Prepare up to 20 unique operations for one destination before requesting a signature. The current encoding uses one canonical string per operation and exposes opaque metadata on chain. Publish ancestors in order so another device can reconstruct the history. The extension can read them with a trusted journal scope. Its ordinary Sync action still creates legacy bundles.

- Persist the returned transaction hash with submitted(). After a restart use resume() to inspect the same destination and bytes. Reconcile any possible broadcast before repeating a request.
- Use rejectedBeforeBroadcast() only for a definite wallet refusal. An unknown outcome keeps the reservation. A verified finalized revert for the exact call releases it.
- Supply verify() with an independent chain reader. It must establish canonical block membership, chain-specific finality, sender, contract, successful execution and the actual stored entries. For a revert return the decoded attempted entries. Never use cache responses as evidence. The protocol compares those facts to the intent. A null observation revokes confirmation. A thrown transport error leaves the last observation unchanged and requires a retry.
- The protocol retains confirmed data and deduplicates locally by operation ID. Another device still needs chain discovery and matching before publication. The contract can append duplicates.

## Browser publication and restart

Deploy the website before distributing the updated extension. The [browser bridge](../../browser-extension/src/sync/browserPublication.ts) checks readiness on the configured origin in the active tab. The [publisher](../../browser-extension/src/sync/publication.ts) persists the original destination, expected starting index and ordered encrypted bytes in a protected local outbox before requesting a signature. The outbox accepts one outstanding publication at a time. Large legacy requests advance in batches of up to 20 after verified read-back.

For versioned operations use `prepare(destination, ids, startIndex)` with a trusted starting index. The Sync panel exposes prepared, open intents for the selected wallet. The extension checks the returned transaction input and destination before persisting the hash. Once the journal owns the hash, it can recover independently of the temporary outbox. A page reply alone never confirms publication.

After restarting, unlock the vault and open Sync with the original wallet. Use **Check confirmation** for a saved hash. Otherwise open the updated website and use **Resume** to deliver the original encrypted batch. If the website lost its checkpoint after a possible broadcast, supply the transaction hash from wallet history. A missing hash and an uncertain broadcast block further signing. A mismatched range requires manual reconciliation. A definite wallet refusal permits retry on the website.

## Verification and rollout

Run `bun run test` from the repository root. The [protocol tests](../../browser-extension/src/sync/protocol.test.ts) exercise concurrent writes, explicit resolution, pagination, lost responses, malformed pages, failed persistence, restored intents, wrong destinations, reorgs, refusal and revert. The [mounted test suite](../../frontend/test/extension-hooks/persistence.test.tsx) uses the actual encrypted journal over simulated browser storage.

The [SQLite and browser report](../reviews/2026-12-13-cache.md) covers local restart, migration and concurrent edits. Next, reconcile publication from another device before prompting for a signature. Benchmark verified device-to-device latency, prompts, gas and hosting costs before estimating savings. No performance or cost improvement has been measured yet.

## Two-profile browser test

Run `bun install`, install Chromium using `bunx playwright-core install chromium`, then run `bun run test:publication` with Node 24 and Anvil on PATH. Leave loopback ports 8545 and 5173 free. The runner starts its own chain and website and creates disposable Chromium profiles. It does not use an existing wallet or browser profile.

The [runner](../../frontend/test/e2e/publication.mjs) builds a temporary extension with a [fixture page](../../frontend/test/e2e/profile.ts) to provide a synthetic shared key and trusted scope, invoke extension operations and inspect the journal. The real content script, frontend, encrypted browser storage and contract run together. A test wallet provider forwards approvals to Anvil. The second profile closes after the journal records a hash and before mining. The test resumes without a website, checks the confirmed block and restores the mixed history on the first profile. The fixture does not exercise manual onboarding, real wallet prompts or public chain finality.


The second half of the test starts a disposable [SQLite HTTP fixture](../../frontend/test/e2e/cache.ts) on a random loopback port. Profiles restore the same signing authority from one backup. The runner supplies the trusted vault public key and signed read policy to the API. The server rejects a different secret. There is no device roster. Both profiles stage competing revisions, resolve the conflict and check that the wallet write count stays unchanged. The test stops the server, batches the three pending operations and restores them in a third, clean profile. Run `bun run test:cache` for the shorter SQLite and HTTP tests. These also run under `bun run test`. The browser test is separate because it requires Chromium and Anvil.
