# ADR-004: Encrypted remote staging before preferred-chain confirmation

## Status

Accepted direction — December 12, 2026. Implementation pending. This decision narrows the exploratory [storage-integrity discussion](../../docs/reviews/2026-12-12-storage-integrity-addendum.md); it does not declare the current GitHub feature safe or complete.

## Decision

Offer an optional remote staging service for encrypted credential updates before users publish them to their preferred blockchain. The selected chain is the authoritative publication destination. The cache provides transport and an extra copy of pending work; it does not certify an update as on-chain or replace verified recovery.

The extension keeps a durable encrypted local outbox. A cache acknowledgement never clears it. Only verification of the exact operation/revision at the intended chain, contract, and wallet namespace can mark it chain-confirmed. Confirmation removes work from the pending queue but does not erase its encrypted local record. The first release has no automatic local/cache garbage collection.

User-visible progression:

```text
Saved locally → Copied to remote cache → Submitted to chain → Confirmed on chain
```

These are separate facts, not a mandatory linear sequence: direct local-to-chain publication remains possible when staging is unavailable or disabled. Cache upload/download failures do not discard local work. Pending and conflicting updates remain visibly distinct from confirmed state.

## Required guarantees

1. Each revision has an immutable, collision-resistant operation ID. Credential ID alone, timestamps alone, array indices, and record counts are not acknowledgements.
2. Encrypt and authenticate a versioned envelope binding vault identity/epoch and operation identities to its contents. Preserve the exact envelope for retries; duplicate IDs with different authenticated content are errors. Keep plaintext credentials and usable vault keys out of persistent unprotected storage and out of the cache.
3. Serialize/transactionally persist local changes before reporting a save. Acknowledge only the exact uploaded or confirmed snapshot; edits made during a request remain pending.
4. Treat the cache as untrusted. Validate downloaded envelopes before use or submission. Unknown, invalid, or conflicting records are retained/quarantined for diagnosis; they never replace known good state silently.
5. Freeze chain ID, contract address, wallet namespace, and operation/bundle mapping in a durable submission intent before requesting wallet approval. Changing preferences does not retarget an in-flight request or reinterpret past receipts.
6. Track transaction hash, block identity, and chain-specific confirmation/finality policy. Verify the intended bytes/operations at the intended destination; a message acknowledgement, transaction hash, successful unrelated receipt, or increased count is insufficient. Receipt uncertainty or a reorganization leaves/restores pending status.
7. Retries reuse stable operation/request identities. The existing contract may append duplicate blobs; clients must deduplicate logical operations and reconcile an uncertain transaction before resubmitting. Do not promise exactly-once transactions across devices without protocol support.
8. Persist downloaded pending records locally before acknowledging acquisition. Concurrent edits preserve both revisions and expose conflicts; do not resolve them solely by device timestamps or cache counts.
9. A fresh device needs an independent way to obtain the vault key and backend access. Cache-account recovery does not recover a lost vault key. A cache-only record lacks the redundancy of a retained local copy.
10. Transport credentials are scoped to the relevant vault/user. Database authorization and cryptographic integrity are separate controls; neither guarantees availability of a hostile or deleted cache.

## Scope of the first release

- One configured staging provider and one preferred publication destination per vault.
- Provider-neutral storage interface with authenticated keyed records, paginated reads, idempotent uploads, and explicit errors. Provider selection remains open; database provisioning is not authorized by this document.
- Existing full-ciphertext chain storage remains the publication mechanism. No new checkpoint contract or contract redeployment is assumed.
- Bootstrap device trust through the existing explicitly verified key-recovery path, hardened before release. Separate device signatures require a later enrollment/revocation specification if author attribution is required beyond shared vault-key authentication.
- Preserve existing data during migration and support legacy decryption. Do not silently reinterpret 32-bit credential IDs as new operation IDs.

## Deferred

General multi-backend authoritative synchronization, multiple staging providers, automatic eviction, device-signing delegation, on-chain hash-only checkpoints, and new credential-sharing features. Existing multi-chain/GitHub code needs to be adapted to this protocol rather than serving as proof that it already exists.

## Consequences

Users can access staged work across devices without paying for every edit immediately. The chain remains a deliberate publication boundary. Staged data can still be withheld, replayed, or deleted by the cache; client authentication detects modification but does not prove complete/latest pending history to a fresh device. Retained local records and independent recovery mitigate availability loss. A wallet approving a transaction does not establish that cached plaintext was correct: client verification must happen first.

## Validation and implementation order

Follow the [test-first implementation plan](../../docs/plans/2026-12-12-remote-staging.md). First add regressions for the review's data-loss and destination bugs, then repair those behaviors, then build a fault-injected staging adapter and one provider integration. These are release gates, not claims about current behavior.
