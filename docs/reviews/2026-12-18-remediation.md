# Keyvault 0.6.1 follow-up checks

18 December 2026 · Chrome development build

This follow-up covers KV-01 through KV-06 from the [security audit](2026-12-18-security-audit.md). The original evidence describes the earlier build. Both builds report 0.6.1. The build checked for these fixes produced the following digest before the [optional passkey popup](../plans/passkeys-with-panel-closed.md) was added. The popup is outside the scope of this review.

```sh
(cd browser-extension/dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)
# 39a9d0f9b669111da7d706762ab3a2b3642df698f4bd2a1ea49073fd8ee143f1
```

## KV-01 · Existing keys and plaintext exports

[The export prompt](../../browser-extension/src/components/SensitiveExport.tsx) captures the current session when opened. [The local vault](../../browser-extension/src/utils/localVault.ts) verifies the passphrase against the open key on each request, checks the stored header under the vault lock and checks the session and expiry again before download. Canceling invalidates the pending attempt. A passphrase-free profile requires confirmation and carries no independent identity check.

The check applies to existing keys in Settings, logout, GitHub migration and resumed wallet setup, including legacy keys. It also applies to plaintext CSV. First-time key creation and encrypted login export remain available without reauthentication. This change cannot invalidate previously exported files or prevent someone from using an already unlocked login.

## KV-02 · GitHub conflict resolution

[Conflict review and resolution](../../browser-extension/src/github/history.ts) now compare decimal HOTP counters as integers across both histories. The login ID, type, secret, algorithm and digits must match. Only the newly appended winning revision can receive a higher counter. A lower counter on either side cannot request a reset. The review warns about counter adjustments, replacement or removal of an authenticator, and lost passkeys. Deleted factors stay deleted when that version wins.

Replaying the [audit example](2026-12-18-evidence/README.md) produced one conflict and four rows. The initial counter was 41, the other device advanced to 42, and a fresh restore after keeping the offline description showed 42. The earlier build restored 41. This rule applies to GitHub conflict decisions. It cannot prevent disconnected devices from using the same counter, detect a missing history on a fresh restore or repair all existing records.

## KV-03 · Manual chain publication

[Manual publication](../../browser-extension/src/sync/publication.ts) uses a digest of the ordered wire entries before the planned suffix. The browser binds requests to the configured contract and chain. [Prefix checks](../../browser-extension/src/sync/finality.ts) compare the wallet’s history in pages of 20 against a pinned finalized block and the latest head. Local Anvil uses the latest block. The encrypted outbox remembers the verified count and digest per network, contract and wallet. A new request that conflicts with the saved prefix, has missing evidence or uses an incomplete local copy stops before approval. A matching count in the UI is labeled unverified.

The receipt check verifies the appended range and the preceding entries before advancing to another batch. An already sent request can look up a transaction in recovery mode. Older interrupted publications without a prefix digest cannot advance automatically. A first observation cannot distinguish a previously reset empty account from a new one. The existing contract has no atomic compare-and-append operation. A competing transaction during wallet approval can therefore still change history. Post-transaction checks can detect a mismatch but cannot undo a write. Keep GitHub-to-chain publication disabled.

## KV-04 · Independently held GitHub receipt

[GitHub history](../../browser-extension/src/github/history.ts) can now export a signed receipt for the verified local checkpoint after sync. It binds the vault ID, repository ID, branch and encrypted revision count and digest. A restore with a receipt compares the exact canonical prefix before committing anything locally or starting automatic migration. An older, forked or mismatched history fails. Later authenticated additions are allowed.

The latest independently saved receipt establishes a lower bound. It cannot prove freshness beyond that revision. Users without one must acknowledge this limitation before restoring a signed vault. The old unsigned numbered-file import remains a separate operation. Store receipts outside the repo and retain independent backups.

## KV-05 · Recovery-code rotation

[Browser protection](../../browser-extension/src/components/Protection.tsx) offers rotation with the current passphrase. Recovery with the previous code now requires saving a new code. The [vault](../../browser-extension/src/utils/localVault.ts) generates a fresh data key, re-encrypts the protected fields, verifies the new boxes, and writes the fields and header together. The new header invalidates older sessions. Old remembered grants are revoked. An explicit rotation preserves the schedule. Passphrase recovery returns to the five-minute policy.

A failed local write leaves the original header and encrypted fields usable. Old codes cannot open the new data. Previously copied headers and data, exported vault keys and remote credentials are outside the scope of local rotation.

## KV-06 · Hardhat dependency mitigation

The [advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) lists 4.6.6 as fixed. The current Hardhat 3.25.0 and four plugins require Zod ^3.23.8. The latest 3.x resolution available during review was 3.25.76. The [local Bun patch](../../patches/zod@3.25.76.patch) applies the relevant [upstream early rejection behavior](https://github.com/colinhacks/zod/commit/a0ebf97) to the v3 array maximum, exact length and set maximum checks, in ESM and CommonJS. The v3 map schema has no equivalent built-in maximum. Unbounded input still needs independent size limits.

Use Bun at the workspace root. The [Hardhat tests](../../contract/test/Validation.ts) check all five dependency paths in both module formats with synchronous and asynchronous parsing. The npm lockfile was regenerated separately and matched the existing file. npm does not apply the Bun patch. Both workspace audits still report the version-based advisory, including eleven npm package records. Keep this item open for a compatible upstream update. Remove the patch after validating the replacement. The Chrome production dependency audit reported zero findings.

## Verification

- Extension type checking, Chrome build and frozen Bun install passed.
- All 1,028 tests passed in the six repository suites. Agent 15, cache 13, extension 653, frontend 204, extension hooks 101 and contract 42.
- Chromium passed `github-vault.mjs`, `protection.mjs`, `panel.mjs` and `authenticators.mjs` against the production-mode Chrome build. This included the receipt download and restore, explicit no-receipt choice, code rotation and passphrase reset.
- The local Chrome build passed `automatic-sync.mjs`. The publication suite used a local Anvil deployment and checked that a different prefix with the same count produced no wallet write. The suite also completed valid publication, restart recovery and restore.
- Regression tests covered divergent and reset chains, a changed latest head, missing evidence, stale signed GitHub histories, authenticated forks, failure before migration, quota failures, revoked codes and retained data.

These checks used disposable profiles and synthetic records. No personal vault, live chain, hosted sync deployment or production wallet was used. The working tree is a development build. Repeat the release checks from committed source before packaging.
