# Keyvault 0.7.0 internal review

This follow-up revisits the [December 18 findings](2026-12-18-security-audit.md) and [extension review](2026-12-18-extension-review.md). It combines regression tests with a review of the recorded browser evidence. It is an internal review. No independent assurance is implied.

## Scope and reproduction

The [c290825 review](#integrated-review-of-c290825) and [follow-up checks](2026-12-19-release-followup.md#journey-coverage-reconciliation) record the latest packaged evidence. The original interim review below covers Linux candidate `f94237b`. Evidence from earlier builds is identified separately. Recheck affected areas after integrating branch changes. See the [candidate record](2026-12-19-candidate.md) for package identity and the [rehearsal log](2026-12-19-release-followup.md) for browser versions, test modes and limitations. Run `bun run test:browser-extension` from the repository root. All 854 tests across 56 files passed with 3,629 assertions. Separately, `bun run test:extension-hooks` passed 359 cases across 32 files. These counts include development-only coverage.

## Sync integrity and restore

| Risk | Evidence and remaining boundary |
| --- | --- |
| KV-02 · HOTP rollback | Both conflict choices in [history tests](../../browser-extension/src/github/history.test.ts) preserve the advanced counter after retry and restore. Extracted 889eb11 also passed both choices in Chrome and Brave. Offline devices can still independently use the same counter before syncing. |
| KV-03 · Divergent chain history | [Publication tests](../../browser-extension/src/sync/publication.test.ts) reject equal-length divergence and unavailable evidence before requesting wallet approval. They recheck the prefix at the receipt. Local Hardhat exercises the transaction path. Physical wallet checks and live transactions were deferred. |
| KV-04 · Stale restore | Tests reject rollback against a retained receipt and reject a vanished manifest during sync. Without a separately held checkpoint, a fresh device cannot distinguish the latest valid history from an older valid copy. |
| KV-06 · Dependency regression | The [hosted contract job](https://github.com/lousydropout/keyvault/actions/runs/50539620712/job/155944248312) passed all 42 tests on aa4f4b1. Five dependency checks were absent from the original candidate run. They cover Hardhat tooling, separate from the packaged browser runtime. |
| KV-09 · Wallet backup destination | [Uploader tests](../../browser-extension/src/utils/__tests__/github.test.ts) block forks and archived destinations and recheck privacy between writes. Separate API requests cannot guarantee that repository settings remain unchanged between a check and a write. |
| KV-10 · Legacy backup limits | The uploader tests include a full 999-file directory. The [legacy reader](../../browser-extension/src/github/api.ts) limits numbered files to 999. This protects new writes but does not recover an existing oversized directory. |

## Browser and package boundaries

| Risk | Evidence and remaining boundary |
| --- | --- |
| KV-01 · Sensitive downloads | [Session tests](../../frontend/test/extension-hooks/localVault.test.ts) cover incorrect passwords, session changes during export and explicit device confirmation. The extracted GitHub walkthrough checked separate confirmations for key and CSV downloads. A passphrase-free device has no independent identity check. |
| KV-05 · Recovery code reuse | The same suite exercises key rotation and rejects the earlier code. Rotation cannot revoke a previously downloaded key file. |
| KV-07 · Fill target | [Protection checks](../../frontend/test/e2e/protection.mjs) cover new-password fields and changed targets. The earlier 889eb11 browser result cannot establish complete coverage after integration. |
| KV-08 · Clipboard | [Isolated X11 checks](2026-12-19-release-followup.md#interrupted-password-copy) on 889eb11 tested cancellation before delivery. A completed copy can outlive the unlocked session. |
| KV-11 · Network discovery | The [panel walkthrough](../../frontend/test/e2e/panel.mjs) compared provider request counts before and after expanding wallet settings. Brave and Chromium passed on the revised build. Opening Settings alone produced no additional chain requests in that fixture. |
| KV-12 · Diagnostics | [Logger tests](../../browser-extension/src/utils/logger.test.ts) check structured and serialized values. These fixtures cannot establish that every browser diagnostic is free of sensitive data. |

### Package verification

The signed CRX payload and the local ZIP contained 22 identical runtime files. Both published digest entries in the candidate record matched local artifacts. The 0.5.0 and 0.7.0 CRX3 signatures verified with the same public key.

On a temporary copy of the build, run [the packager](../../scripts/package-chrome.mjs) before and after each change. Adding an empty pageDecrypt-test.js under assets, appending the Page messages label to the panel bundle, or appending inspectPageMessages to contentScript.js each prevented packaging. Reverting the fixtures restored successful packaging. A separate full-directory comparison detected individual byte changes to manifest.json, contentScript.js, side_panel/index.html and icons/icon16.png. The packaged build omits favicon.ico and vite.svg. These checks cover known packaging regressions. The historical record format remains intentionally available.

### CI and local package comparison

The [GitHub device authorization test](../../frontend/test/e2e/github-device.mjs) builds an isolated chrome-local variant with a synthetic client ID. That step exercises an optional development path. The release packager rejects the device-code button. Neither this test nor the GitHub fixture establishes direct live token authorization.

The packaging change at 8e601b2 stages runtime files with fixed timestamps and permissions. A separate Linux Git archive build in the Asia/Tokyo time zone produced the same normalized ZIP digest as a local America/Los_Angeles packaging run, `9b552b13255ae46c60df242ecb937a03daffc0eaba15b9f425b693b2ef1d28c5`. All extracted files matched the signed f94237b payload. The normalized archive is a reproducibility test only. The [candidate record](2026-12-19-candidate.md) identifies the actual release files. Compare hashes again after integration.

## Deferred live authorization check

**Deferred by the owner for 0.7.0.** The [storage review](0.7.0-storage-final.md#coverage-and-skipped-live-configurations) distinguishes simulated results from live observations. The following procedure is retained for future work and requires a dedicated grant. The prior [live rehearsal](2026-12-19-candidate.md) used a restricted test bridge. A direct token check must exercise the packaged extension using its normal GitHub endpoint. Never place the developer's general GitHub CLI credentials in the test profile. Do not include tokens, vault keys, authorization headers or raw request bodies in evidence.

1. Use a disposable extension profile with the exact extracted candidate and the retained synthetic repository. Confirm the matching test key and checkpoint are available. Record the repository's default-branch commit before starting. Do not change the default branch.
2. Use a short-lived fine-grained token restricted to the synthetic repository with Contents read/write and required Metadata read access. Enter it only into the extension. Avoid screenshots or network traces during entry.
3. Restore the existing vault with the test key and checkpoint. Stop if the extension proposes migration or any write during the read-only rehearsal. Check expected synthetic records and compare the remote commit before and after restore. A matching commit alone does not prove there were no write requests. Record request methods separately, without headers or payloads.
4. Record direct write access as a separate result. Only with authorization to modify the test history, edit a synthetic login and confirm one new revision, then restore it in another fresh profile. Compare the value locally and record only the match result.
5. Remove disposable profiles and confirm revocation or expiry of the test grant. Record browser version, source revision, ZIP digest, observed operations and outcome. Do not infer S3 results from a GitHub pass.

## Integrated regression evidence for f9aafa5

These Linux checks use the [integrated artifact](2026-12-19-candidate.md#integrated-build-f9aafa5) and synthetic fixtures. The earlier results above retain their original scope. With a fresh frozen install, `bun run test:browser-extension` passed all 867 tests, including rollback with a retained receipt, equal-length history divergence and logger redaction. The [public workflow](https://github.com/lousydropout/keyvault/actions/runs/50546016839) includes the contract job.

- **KV-02 and KV-04.** In Chrome, run `frontend/test/e2e/github-vault.mjs --hotp-race` with Node and each of `--keep-local` and `--keep-remote`. Both choices preserved the highest HOTP counter after a fresh restore. The simulated provider checks rejected tampered restores before saving settings.
- **KV-03, KV-09 and KV-10.** The [wallet regression record](2026-12-19-release-followup.md#wallet-regression-checks-on-f9aafa5) distinguishes package checks from local contract tests. The stale push at the legacy directory limit preserved the pending edit.
- **KV-05, KV-07 and KV-12.** With KEYVAULT_DIST set to the extracted ZIP, Brave passed protection.mjs, form-fields.mjs, credential-memory.mjs and browser-import.mjs in frontend/test/e2e. Rotation invalidated the old recovery code. Extra fields stayed out of child, one-time and exact linked fills. After garbage collection, the idle list retained usernames but no sampled password, note or masked-field markers. Lock during editing cleared sampled heap and DOM markers. This sample does not establish that every plaintext copy is erased.

**KV-01, KV-08 and KV-11.** On the same frozen install, `cd frontend && bun run test:extension-hooks --maxWorkers=2` passed 380 tests in 32 files, including confirmation and session-change checks for exports. Chrome, Brave and Chromium passed `node frontend/test/e2e/panel.mjs` against the extracted ZIP. The panel checks cover wallet discovery, masked values, logout and layouts at 320, 360 and 480 CSS pixels. In all three browsers, `node frontend/test/e2e/clipboard.mjs` on isolated X11 displays confirmed that navigation and locking prevented a delayed password copy. Interrupted Fill delivered nothing and an explicit retry filled once. A completed copy remains on the clipboard after lock.

## Integrated regression evidence for f09d390

The [replacement disposition by finding](0.7.0-security-final.md#replacement-disposition-by-finding) maps KV-01 through KV-12 to fixes, mitigations and test scope. The [focused evidence](0.7.0-security-final.md#reproduction-and-results) records 28 browser runs and 395 source tests. These overlap other runs in this review and should not be summed. KV-06 remains a development dependency advisory with a tested mitigation. Live rehearsals and the remaining compatibility variants were explicitly deferred.

The [replacement package](2026-12-19-candidate.md#replacement-build-f09d390) passed CI and local signature verification. [Automated scans](2026-12-19-release-followup.md#replacement-accessibility-scans-in-chrome-and-brave) missed a [transient overlap](2026-12-19-release-followup.md#rapid-repeat-protection-change-on-f09d390) observed in a separate rapid protection edit. Keep submission on hold until the affected walkthrough and release checks are repeated.

## Follow-up after the signed f09d390 build

The signed build is superseded. Use the following evidence to identify which checks to repeat on the next upload candidate. Each result applies to the build named in its linked procedure.

| Area | Observed result | Required repeat on the replacement |
| --- | --- | --- |
| Protection, export and Fill | [Keyboard and speech checks](0.7.0-adf-final.md) covered repeat edits, wrong passphrases and Fill feedback. [Integrated checks](2026-12-19-release-followup.md#combined-de56fb1-checks) exercised the fixes together. | Repeat protection, import, sensitive export and login Fill. Check the setup mismatch and both CSV error states at narrow widths. |
| Wallet and connection transfer | [Chrome and Brave on f9b3cee](2026-12-19-release-followup.md#f9b3cee-browser-and-wallet-recheck) preserved the primary when secondary access was denied. Connection checks made zero remote writes. Wallet contrast automation has incomplete results. | Repeat simulated wallet and connection flows using the packaged extension and matching local wallet site. |
| Backup management | [Three browsers on c835857](2026-12-19-release-followup.md#backup-target-size-correction) passed focus and hit testing for both copies. [Illustration review](0.7.0-docs-final.md) found the guide and Store images still usable. | Repeat the two-copy keyboard and accessibility checks on the final ZIP. Check changed screens against the guide and listing. |

Do not carry the earlier signature or CI digest forward to a different package. Record the exact replacement files and their source in the [candidate record](2026-12-19-candidate.md).

## Integrated review of 6156a16

The [packaged evidence](2026-12-19-release-followup.md#post-import-speech-replacement-6156a16) covers 47 functional runs, 12 additional browser runs and six simulated recovery runs. Counts are separate invocations, not unique journeys. The earlier signed builds are historical.

Compared with 7551aeb, the extension changes are confined to the CSV warning and rejection announcements in SensitiveExport and the optional field detail reference in controls. The warning and correction use predefined text. Neither includes the passphrase or record contents. The confirmation warning remains linked, and the changes leave the proof and download checks in place. The manifest and packaged icons are unchanged. The packaged CSV test covered interruptions, cancellation and a single successful download after fresh confirmation in three browsers.

Chrome and Brave each announced the warning, confirmation and rejection in all four post-import attempts. One Chrome import completion announcement was missed despite the successful queue update. Wallet checks have incomplete contrast and focus results. Retain these limitations in the release decision. Public CI digest verification, signing, Store declarations and owner approval remain separate.


**Import completion follow-up.** The [speech record](0.7.0-adf-final.md#integrated-zip-6156a16) shows that Chrome can leave a screen-reader user unsure whether an import finished after retry. Before repeating an import, read the focused heading and summary, then check the imported logins in Vault. The observed successful write changed the queue and showed the completion screen. Check both the spoken outcome and the stored result when repeating this case.

## Integrated review of 21977e8

The extension diff from 6156a16 is confined to BrowserImport. The existing state machine still decides when the import has succeeded. The view keeps the previous action unavailable while moving focus to the heading and then renders the existing result and Done button. The stored data, permission requests, export authorization and provider interfaces are unchanged.

[All 65 local runs](2026-12-19-release-followup.md#import-completion-replacement-21977e8) passed with synthetic fixtures. The [packaged speech retest](0.7.0-adf-final.md#packaged-retest-21977e8) resolved the missed import completion and confirmed export feedback in both browsers. The startup limitation affects setup focus during automatic Orca reading. Let that reading finish before submitting. Wallet background contrast remains only partially assessed. See the [measured controls and keyboard checks](2026-12-19-release-followup.md#post-import-speech-replacement-6156a16) on the unchanged wallet code. These results are internal testing, with no independent audit or Store-managed installation claim.

## Integrated review of cef3091

The [storage change](../plans/github-storage.md#encrypted-history-and-concurrency) separates the confirmed local snapshot from the remote checkpoint. Login, note, contact and icon revisions resolve by type, ID, timestamp and then log order. The local snapshot retains deletion markers and legacy keys and shares. Regular edits append after the snapshot. Sync verifies the local digest, compares the remote prefix before merging changes and rechecks the live queue under its lock before replacing the protected fields. A stale or unreadable prefix stops publication. Deep and recovery checks continue to read originals.

The smaller footprint trades local storage for extra reads when history changes. Moves and backups need a readable source of the full verified prefix. Current icons, large current notes, pending edits and the wallet cache still consume quota. The release requests no extra permissions. [Synthetic tests](2026-12-19-release-followup.md#compact-local-snapshots-cef3091) cover the new boundary. Earlier native reader results apply to their named package only.

## Integrated review of e7d8246

The runtime changes since cef3091 are confined to the verification table wrapper, the column count derived from the existing result array and container styles for widths up to 270 CSS pixels. No provider requests, record codecs, verification comparisons, permission declarations or approval handlers changed. [Recovery and zoom checks](2026-12-19-release-followup.md#narrow-backup-comparison) confirmed all three locations, row labels and native cell roles with synthetic records. The captures cover a primary and two backups. They do not test every possible number of destinations or prove speech output.

## Integrated review of c290825

The only extension change from e7d8246 is two CSS declarations in the backup comparison. The row header stays on one line and the stacked layout now covers container widths up to 340 px. The extracted manifest matched the previous candidate byte for byte. The update changes neither storage nor authorization. [Packaged zoom captures and accessibility tree checks](2026-12-19-release-followup.md#replacement-comparison-c290825) cover the wider breakpoint. Publisher dashboard preview and disclosure review remain open.

## Integrated review of 28b4dc8

Compared with c290825, the extension diff touches only BackupChecks.solid.tsx and VerificationResult.solid.tsx. The visible heading and the persistent announcement derive their outcome from the same report. Pending changes, a browser behind its primary, problem rows and outstanding deep warnings still prevent a success headline. The action remains disabled while running and its label stays stable. The progress text appears separately. No permission, storage, network, proof or retry policy changed. See the [extracted ZIP speech and backup checks](2026-12-19-release-followup.md#replacement-28b4dc8).

Repeated the Chromium [verification capture](2026-12-19-release-followup.md#guide-check-on-c290825) with the extracted ZIP, GitHub and two synthetic backups. At 400 × 2100 the section remained 368 × 1090. Exactly 213 differing pixels were confined to the time of day on the verification line. The completed state still matches the guide. No listing image shows the changed progress state. Publisher preview and certifications remain unverified.

**Local listing comparison passed.** Read manifest.json from the signed candidate's matching ZIP and compare the name, description, four required permissions and two optional permissions with the [publisher worksheet](../releases/chrome-store-0.7.0-privacy.md). All matched. Read the PNG header dimensions for all seven assets. The five screenshots are 1280 × 800, the small tile 440 × 280 and the marquee 1400 × 560. See [signed-out checks](2026-12-19-release-followup.md#signed-out-checks-after-2b6bf37). No public result substitutes for the [publisher dashboard review](2026-12-19-release-followup.md#publisher-review-access).
