# Keyvault publication and restore review

December 13, 2026

## Release decision

Keep versioned writes behind the integration boundary. The frontend now verifies the exact encrypted batch before advancing its queue. The extension can import mixed history programmatically. Normal Sync still prepares legacy records, and users have no guided restore or hosted cache yet.

## What changed

- The [publication handler](../../frontend/src/machines/publication.ts) checks the RPC chain and wallet destination, serializes submissions across tabs and records a checkpoint before opening the wallet. It checks the receipt, transaction input, canonical block hash, finalized height and exact contract entries at the expected range. Local Hardhat skips the finalized-height check.
- The website stores a fingerprint and either a pending marker or transaction hash. The fingerprint covers the network, contract, wallet and ordered encrypted strings. It stores no credential contents. A definite wallet refusal or a verified finalized revert allows another signature.
- If a wallet response is lost, check wallet activity and supply the transaction hash. The form checks the transaction against the batch before saving the hash. A mismatched transfer leaves the form available. Retry checks a saved transaction without signing again.
- The [migration procedure](../plans/sync-protocol.md) preserves existing chain bytes, pending changes and authenticated operation IDs. Two independent restores can reconcile differently encrypted copies of a legacy ancestor while retaining competing edits.

## Verification

All 792 tests passed in the working tree, including 536 extension tests, 202 frontend tests, 17 mounted extension hook tests and 37 contract tests. Frontend TypeScript and production builds passed. Chrome and Firefox production builds passed in isolated directories, including a classic-script parse check for the content script.

The [frontend integration tests](../../frontend/src/hooks/useBatchSubmission.integration.test.tsx) simulate wallet and RPC responses. The [protocol tests](../../browser-extension/src/sync/protocol.test.ts) use synthetic credentials and an in-memory cache. No live wallet transaction, real vault migration or hosted database was used.

## Remaining risks and next steps

1. Persist the exact encrypted batch, destination and expected range in the extension before opening the website. Link the returned hash to the journal intent and independently verify it on restart. Today a reload requires redelivery of identical encrypted strings. Re-encryption, changed batching, another browser profile or cleared site data can bypass the checkpoint. An unresolved broadcast without a recoverable hash remains blocked.
2. Add trusted vault and epoch recovery. Test two browser profiles against a local contract with interrupted publication, concurrent appends and a stale expected range. If the range moved, reconcile actual chain history before allowing another signature. Confirm production RPC support for finalized blocks and historical reads. Missing support can leave verification pending.
3. Connect one authenticated database adapter. Test competing writes, rollback, unavailable history and deliberate conflict resolution. Measure sync latency, wallet prompts and total publication cost before making savings claims. Cache acknowledgements alone cannot establish chain confirmation.
