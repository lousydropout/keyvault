# Keyvault publication and restore review

December 13, 2026

See the [subsequent Chromium, SQLite and Anvil report](2026-12-13-cache.md) for the browser restart and cross-device results.

## Follow-up after connecting the extension

The [browser publication flow](../plans/sync-protocol.md#browser-publication-and-restart) now preserves the encrypted request in the extension and independently verifies the transaction before clearing it. The Sync panel can resume ordinary pushes and versioned intents prepared with a starting index. Deploy the updated website first. Older websites fail the readiness check.

The full working-tree run passed 540 extension, 204 frontend, 18 mounted hook and 37 contract tests. Two additional Chrome and Firefox message-handler tests passed separately, bringing the total to 801. Frontend type checking and all three production builds passed. The staged Chrome build also passed without the unrelated GitHub changes.

The remaining release check is a two-profile exercise with a real browser wallet on a local chain. The tests simulated browser storage, page messages, RPC responses and wallet behavior. They do not establish production RPC support or independent provider availability. The current outbox can stall if the expected range moves or a possible broadcast has no recoverable hash. Do not clear it to force a retry. Ordinary saves still use legacy bundles. Automatic migration, scope recovery and hosted sync remain open.

## Initial release decision

Keep versioned writes behind the integration boundary. The frontend now verifies the exact encrypted batch before advancing its queue. The extension can import mixed history programmatically. Normal Sync still prepares legacy records, and users have no guided restore or hosted cache yet.

## What changed

- The [publication handler](../../frontend/src/machines/publication.ts) checks the RPC chain and wallet destination, serializes submissions across tabs and records a checkpoint before opening the wallet. It checks the receipt, transaction input, canonical block hash, finalized height and exact contract entries at the expected range. Local Hardhat skips the finalized-height check.
- The website stores a fingerprint and either a pending marker or transaction hash. The fingerprint covers the network, contract, wallet and ordered encrypted strings. It stores no credential contents. A definite wallet refusal or a verified finalized revert allows another signature.
- If a wallet response is lost, check wallet activity and supply the transaction hash. The form checks the transaction against the batch before saving the hash. A mismatched transfer leaves the form available. Retry checks a saved transaction without signing again.
- The [migration procedure](../plans/sync-protocol.md) preserves existing chain bytes, pending changes and authenticated operation IDs. Two independent restores can reconcile differently encrypted copies of a legacy ancestor while retaining competing edits.

## Verification

All 792 tests passed in the working tree, including 536 extension tests, 202 frontend tests, 17 mounted extension hook tests and 37 contract tests. Frontend TypeScript and production builds passed. Chrome and Firefox production builds passed in isolated directories, including a classic-script parse check for the content script.

The [frontend integration tests](../../frontend/src/hooks/useBatchSubmission.integration.test.tsx) simulate wallet and RPC responses. The [protocol tests](../../browser-extension/src/sync/protocol.test.ts) use synthetic credentials and an in-memory cache. No live wallet transaction, real vault migration or hosted database was used.

## Initial risks and next steps

1. **Implemented in the follow-up above.** Persist the exact encrypted batch, destination and expected range in the extension before opening the website. Link the returned hash to the journal intent and independently verify it on restart. Before the follow-up a reload required redelivery of identical encrypted strings. Re-encryption, changed batching, another browser profile or cleared site data can bypass the checkpoint. An unresolved broadcast without a recoverable hash remains blocked.
2. Add trusted vault and epoch recovery. Test two browser profiles against a local contract with interrupted publication, concurrent appends and a stale expected range. If the range moved, reconcile actual chain history before allowing another signature. Confirm production RPC support for finalized blocks and historical reads. Missing support can leave verification pending.
3. Connect one authenticated database adapter. Test competing writes, rollback, unavailable history and deliberate conflict resolution. Measure sync latency, wallet prompts and total publication cost before making savings claims. Cache acknowledgements alone cannot establish chain confirmation.
