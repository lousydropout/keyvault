# Remote staging: test-first implementation plan

Date: December 12, 2026. Direction accepted in [ADR-004](../../memory-bank/decisions/adr-004-encrypted-remote-staging.md). The regression repairs pass. The database adapter and multi-device staging protocol remain planned.

## First milestone: make the missing guarantees executable

The review baseline passed 716 tests but missed dangerous lifecycle behavior. Increase behavioral coverage rather than pursuing an arbitrary line-coverage percentage. New regressions assert the desired behavior and may initially fail. Do not turn assertions into snapshots of the defect or hide failures with skipped/expected-failure tests.

| Layer | Required cases | Why this layer |
|---|---|---|
| Credential units | Unrelated refresh preserves pending additions; old revisions cannot acknowledge edits/deletions; exact revisions can be acknowledged; partial/tampered reads preserve unconfirmed work | Exercises existing reconciliation directly |
| Mounted extension hooks | Same-render and separate-context updates survive; reload restores persisted state; clearing the key revokes the active key reference | Pure helper tests miss React/storage timing |
| Frontend integration | Real message hook + real submission machine; reject wrong-origin/source messages; select request's contract after chain switch; equal-sized requests both submit; rejection/revert retain work; receipt gates success; wallet changes pause later batches | Mock only wallet/RPC boundaries, not the state machine being verified |
| Contract integration | Batch limit and atomic rejection; exact ordering/read-back; isolation by sender; reset semantics; retry duplicates | Use an isolated Hardhat network, not a production wallet |

Correct existing tests that incorrectly expect old on-chain revisions to delete newer pending edits. Preserve valid happy-path tests. Run all package suites even when an earlier suite fails, and record the red baseline transparently.

## Repairs following the first test run

1. Separate confirmed records from pending reconciliation and acknowledge exact revisions.
2. Serialize durable local writes and handle storage failures; lock must revoke active key material without destroying pending records.
3. Bind requests to origin/source and immutable destination; give requests unique identity and explicit acceptance/backpressure.
4. Keep failed, uncertain, and partially confirmed work retryable. Add secure local storage/recovery and the report's origin-safe autofill fixes as prerequisites to broad use.

Each fix should make the corresponding regression green without weakening it. The initial tests do not constitute a complete release gate: real browser packaging, safe autofill, encrypted storage, recovery, and reorg behavior still require verification.

## Next milestone: define and test staging without choosing a host

Specify a versioned authenticated record envelope, operation IDs, durable outbox/submission intent, and the provider-neutral adapter. Use a fake adapter with controlled completion and faults before a hosted integration.

Required scenarios:

- Cache upload succeeds: records remain pending for chain publication.
- Cache upload fails/times out/deletes its data: retained local data survives and can still be submitted directly.
- An update arrives while another snapshot uploads: the later update remains pending.
- Cache modifies ciphertext, reuses an ID with different content, substitutes a different vault, or replays old data: authenticate, reject/quarantine, and preserve known state.
- Two devices edit the same credential: preserve both revisions and surface a conflict; cache order does not select a silent winner.
- Race two conditional writes from the same parent. Exactly one advances the current revision. Preserve the rejected branch through restart and resolve it against the verified winner. Repeat with delete versus edit, stale resolution, duplicate delivery and independent credentials.
- Compare immediate publication with staged sync and batched publication over identical edits. Record median and p95 time to verified visibility on the second device, wallet prompts, transaction count, gas, provider costs and time to finality separately. Include offline catch-up and report any extra costs.
- The process stops after remote success but before local acknowledgement: restart reconciles safely.
- User submits on preferred chain A while changing preference to B: the intent/receipt remains bound to A.
- Transaction response is lost, replaced, reverted, or reorganized: no premature confirmation/eviction; reconcile before retry.
- Exact operation is confirmed elsewhere or in a different bundle: confirmation matches authenticated content and the intended destination, not count equality.
- Fresh device restores key/access, downloads valid staged records, and persists them locally; incomplete cache history is not falsely labeled complete or on-chain.

## Next milestone: one provider and one complete browser flow

Choose hosted service versus bring-your-own storage, then choose one provider. Candidate evaluation belongs after the common correctness tests. Implement scoped access, encrypted uploads/downloads, explicit status, and a tested recovery path. Keep plaintext names/passwords/URLs out of server-visible metadata where feasible.

End-to-end acceptance: device A saves offline, reconnects and stages; device B authenticates/restores access and reads the staged update; the user publishes to the chosen chain; only the exact confirmed operations leave the pending queue; both devices retain recoverable encrypted records. Repeat with network failures and concurrent edits.

## Release limits and open decisions

- No automatic eviction in the first release; retention/cleanup follows proven recovery and chain-finality behavior.
- No general multi-provider authoritative reconciliation or hash-only checkpoint redesign in this milestone.
- Choose chain-specific finality rules, cache ownership/access model, conflict UI, and operation-envelope migration before shipping.
- Database-only authenticated-record integrity is the initial threat model. Independent signing/device revocation is a separate design decision; cache authentication is never equivalent to chain confirmation.
- Run all suites plus actual Chrome/Firefox installation and recovery tests. Keep the original [security review](../reviews/2026-12-12-report.md) as the remaining-release-risk checklist.

## Execution record

The [repair run](../reviews/2026-12-12-regression-report.md#repair-results) passed all 764 tests. The next staging milestone is a fault-injected adapter with per-credential conditional writes and a two-device benchmark. The earlier results below document the original failures.

### Original baseline

December 12, 2026: added **32 tests** (12 credential units, 9 frontend integration cases, 4 mounted extension-hook cases, 7 contract cases), corrected two unsafe existing pruning expectations, and replaced live RPC calls in the existing chain-read tests with deterministic transport responses.

`bun run test` now runs every suite and reports **729 passing / 19 failing / 748 total**:

| Suite | Passing | Failing |
|---|---:|---:|
| Extension units | 502 | 11 |
| Frontend | 189 | 5 |
| Mounted extension hooks | 1 | 3 |
| Contract, isolated Hardhat network | 37 | 0 |

The 19 failures assert desired behavior; they are not skipped or marked as expected failures. They expose pending-revision loss, concurrent-write loss, key retention, unvalidated messages, incorrect destination selection, ignored same-sized requests, and wallet changes bypassing later-batch validation. This is a deliberately red regression milestone, not a deployable release.

See the [regression implementation report](../reviews/2026-12-12-regression-report.md) for test locations, validation limits, and the repair order. No application fixes or provider provisioning were performed.
