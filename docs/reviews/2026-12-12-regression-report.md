# Regression coverage and staging decision report

Date: December 12, 2026. Follow-up to the [original review](2026-12-12-report.md).

## Outcome

Added 32 tests and corrected two existing assertions that treated an older saved credential as confirmation of a newer pending edit. The full suite now contains 748 tests: **729 pass and 19 fail**. The failures are ordinary assertions of required behavior, exposing existing defects without changing application code. This completes the test-first milestone; it does not complete the fixes or make remote staging available.

The accepted architecture is recorded in [ADR-004](../../memory-bank/decisions/adr-004-encrypted-remote-staging.md): optional encrypted remote staging, a durable encrypted local outbox, explicit chain submission, and exact confirmation at the intended chain/contract/wallet. Cache success never clears pending chain work. The first release retains encrypted copies and has no automatic garbage collection.

## Coverage delivered

| Test file | New cases | Behaviors covered |
|---|---:|---|
| [Credential preservation](../../browser-extension/src/utils/credentials-preservation.test.ts) | 12 | Newer edits, tombstones, conflicting content with the same timestamp, exact acknowledgements, empty/unrelated/partial refreshes, modified ciphertext |
| [Frontend integration](../../frontend/src/hooks/useBatchSubmission.integration.test.tsx) | 9 | Real message hook and XState machine; chain routing, same-sized requests, origin/source checks, rejection/retry, receipt gating, revert, wallet changes between batches |
| [Mounted extension hooks](../../frontend/test/extension-hooks/persistence.test.tsx) | 4 | Same-render updates, two mounted consumers, remount persistence, active-key revocation |
| [Contract batches](../../contract/test/BatchStorage.ts) | 7 | Maximum batch, atomic rejection, empty batch, ordering/pagination, sender isolation, reset/reuse/extension, duplicate retries |

The existing [credential tests](../../browser-extension/src/utils/credentials.test.ts) now require newer pending edits to survive old on-chain records. Existing [chain-read tests](../../browser-extension/src/utils/getEntries.test.ts) now assert real ABI decoding and chain destination selection against a mocked HTTP transport. They no longer succeed merely because a live RPC request throws. Their isolated verification passed all 16 tests.

No new dependency was installed. A separate [Vitest configuration](../../frontend/vitest.extension.config.ts) reuses the frontend's installed DOM tooling and imports the actual extension hooks. The [root runner](../../scripts/test-all.mjs) executes all four suites even after an earlier failure and exits nonzero if any fails. Contract testing always specifies `--network hardhat`.

## Measured results

Command: `bun run test`, from the repository root. Exit status: 1.

| Suite | Total | Pass | Fail |
|---|---:|---:|---:|
| Browser extension, Bun | 513 | 502 | 11 |
| Frontend, Vitest/jsdom | 194 | 189 | 5 |
| Mounted extension hooks, Vitest/jsdom | 4 | 1 | 3 |
| Contract, isolated Hardhat | 37 | 37 | 0 |
| **Total** | **748** | **729** | **19** |

Failures grouped by behavior:

- **11 credential assertions:** five direct pruning checks (including the two corrected existing cases), five refresh/partial-confirmation cases, and one tampered-record case. AES-GCM correctly rejects the modified ciphertext, but reconciliation still removes the pending revision.
- **5 submission assertions:** a chain switch uses the old contract address; a second request of the same size is ignored; foreign-origin and missing-source messages are accepted; a changed wallet account does not pause the next batch.
- **3 mounted-hook assertions:** two same-render updates lose one value; two consumers overwrite each other's updates; clearing the stored JWK leaves the active CryptoKey reference available.

Positive controls cover exact acknowledgements, valid transaction routing, rejected-request retry, receipt gating, reverted-transaction preservation, persistence across remount, and every new contract case. The contract permits duplicate ciphertext on retry; the test documents this existing protocol constraint, not an exactly-once guarantee.

## Other validation

- ESLint passed for the new frontend integration test, mounted-hook test, and extension Vitest configuration.
- `git diff --check` passed.
- Frontend and extension full TypeScript checks still fail in pre-existing source/test areas. No diagnostics named the new credential-preservation test, new frontend integration test, or modified chain-read test after resolving a test-mock typing issue. The mounted-hook suite is executed by Vitest; this is not a claim of a clean repository-wide typecheck.
- Initial full execution exposed two live-RPC timeouts in old tests. After replacing their transport, the final full run contained only the 19 behavior failures above. A subsequent type-only mock adjustment was verified by rerunning all 16 chain-read tests.
- No wallet transaction, hosted database creation, contract deployment, production-code change, commit, or push was performed in this milestone. Local contract fixtures deploy only to the isolated test network.

## Limits

These tests are executable acceptance criteria for the immediate repairs, not complete security coverage. Two mounted consumers simulate concurrency in one JavaScript runtime; actual extension tabs/background contexts and multi-device writes need browser integration tests. RPC and wallet boundaries are mocked, so a successful simulated receipt does not prove finality, correct real-world account/chain behavior, or resistance to reorganizations. Clearing a CryptoKey reference is not proof of memory zeroization or complete vault locking.

The provider-neutral cache, durable operation IDs, crash recovery, authenticated envelope metadata, conflict resolution, uncertain/replaced transactions, actual Chrome/Firefox packaging, safe autofill, and end-to-end recovery remain future work. No coverage percentage is claimed.

## Recommended next work

1. Fix exact-revision reconciliation first. Keep the confirmed input separate from pending work and acknowledge exact content/revision identity; do not weaken the new tests to ID-only matching.
2. Replace read/modify/write storage races with serialized durable mutations, including cross-context coordination and explicit persistence errors. Revoke usable key state on lock without deleting unsaved work.
3. Validate message origin/source, identify each request independently of size, freeze the submission destination, and revalidate before every batch/retry. Keep uncertain work retryable.
4. Once these tests are green, define authenticated envelopes and a durable outbox, then test a fake staging adapter under faults. Choose and integrate one provider only after those guarantees are executable.

The broader security fixes in the original review remain prerequisites for relying on KeyVault as a primary password store. The [implementation plan](../plans/2026-12-12-remote-staging.md) tracks those gates alongside the accepted staging scope.
