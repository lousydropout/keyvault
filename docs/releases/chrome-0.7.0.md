# Keyvault 0.7.0 release checklist

**Hold upload.** The [28b4dc8 replacement](../reviews/2026-12-19-candidate.md#build-28b4dc8) is signed locally. All seven public suites and security checks passed. Publisher review, approval and publication remain open.

## Remaining priorities in release order

This order groups the open checks below. Run independent work in parallel and keep the results tied to the exact package tested.

1. **Recovery passed on the [c290825 ZIP](../reviews/2026-12-19-release-followup.md#replacement-comparison-c290825).** All six simulated GitHub and S3 matrix runs passed with zero, one and two backups. The release owner deferred [live GitHub and S3 checks](../reviews/0.7.0-storage-final.md#coverage-and-skipped-live-configurations) for 0.7.0.
2. **Passed [replacement CI](https://github.com/lousydropout/keyvault/actions/runs/50569853299).** All [111 local browser runs](../reviews/2026-12-19-release-followup.md#variant-evidence-disposition-for-28b4dc8) passed. The public ZIP digest matches both local builds.
3. **[Regression review complete](../reviews/2026-12-19-release-followup.md#regression-review-on-28b4dc8).** Retain the recorded limits on live and physical testing.
4. **[Publisher review blocked](../reviews/2026-12-19-release-followup.md#publisher-review-access).** Confirm the existing item, Verified CRX Uploads, preview, permission justifications and privacy declarations in the developer dashboard.
5. **Signing complete.** Preserve the verified replacement while reviewing evidence.
6. **Obtain approval and publish.** Only after approval, tag, attach verified artifacts and provenance, submit the CRX and verify the published install and upgrade.

## Physical checks and deferrals

- Vincent deferred the [physical checks](chrome-0.7.0-hands-on.md), including second computer, screen lock, phones, camera and hardware wallet. Use isolated profiles, browser fixtures and emulators for this release.
- **Explicitly deferred by Vincent on December 19** — Live blockchain transactions. No signing, spending or live publication is needed for this release. Keep local Hardhat tests required.

## Prepare a store draft

1. Use the existing item `mgdcnfdccekpbegddnhalbibogjohfoo`. In `browser-extension/packages`, run `sha256sum -c keyvault-chrome-0.7.0.sha256` and compare with the recorded hashes. Upload **keyvault-chrome-0.7.0.crx** using the registered upload key signature. Keep the matching ZIP for unpacked installs.
2. Confirm version 0.7.0. Use the [description](chrome-store-0.7.0.txt), [screenshots and promo tiles](chrome-store-0.7.0/) and the [public policy](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md). Check permission changes and review the public data disclosures and certifications before submission.
3. In a fresh profile choose passphrase protection, save the recovery code and choose a private test repository or S3 bucket. Save a fictional login, verify sync and test a restore in another profile. Never send reviewers a personal vault, key or token.
4. For upgrades from 0.5.0, follow the [GitHub migration steps](../guide/keyvault-user-guide.md#upgrade-github-storage) before syncing. For experimental Drive profiles, first move to a supported destination in the previous build and test recovery. No Drive authorization is available in this candidate.

## Evidence so far

The release remains open until each requirement has evidence or an explicit deferral. Open grouped items can contain passing variants. Track the [additional conflict and clipboard checks](../reviews/2026-12-19-release-followup.md) alongside the original candidate report.

- [x] Migrate extension workflows to XState 5 and both dashboards to Solid 2. Keep the CLI, terminal menus, native helpers, agent host and MCP on `codex/cli-native-agents`. The browser retains encrypted connections files and backup verification.
- [x] Enumerate [99 user journeys](../guide/flows.md), including six mobile preview journeys. The inventory identifies relevant suites and manual checks. Individual variants still need results.
- [x] Confirm the [public seven-job workflow](https://github.com/lousydropout/keyvault/actions/runs/50457609357). The [updated baseline](https://github.com/lousydropout/keyvault/actions/runs/50458081424) passed 1,529 tests and a separate Chromium job. The workflow now compares the packaged assets against the build directory and tests the extracted ZIP.
- [x] Record [recovery tests, screenshots and video](../reviews/2026-12-18-storage-rehearsal.md). Live GitHub and S3 restores passed on the development build before CLI separation. Drive used a fixture. The [wallet tests](../../browser-extension/README.md) use local Hardhat and simulated GitHub.
- [x] Complete the [internal development review](../reviews/2026-12-18-extension-review.md). Repeat the review on the release candidate.

## 1. Close test gaps and fix confirmed bugs

- [x] Map all 99 journeys in the [development test record](../reviews/2026-12-18-journeys.md). Each has at least one passing variant, including Chrome Autofill on an Android emulator. Follow up on remaining in-scope variants before sign-off.
- [x] Record the exact test or manual procedure, build or commit, ZIP digest where applicable, platform, provider, live or simulated environment, expected and observed outcome, status and sanitized evidence. Use **passed**, **failed**, **blocked** or **untested** for each variant. Explain exclusions.
  - [126 named assertions across 58 journeys](../reviews/0.7.0-c290825-assertions.md) identify the exact command and browsers for each observed result. The [variant register](../reviews/2026-12-19-release-followup.md#variant-evidence-disposition-for-28b4dc8) separates failed attempts, manual and development results, blocked checks and untested paths.
- [x] [Regression record](../reviews/2026-12-19-release-followup.md#regression-review-on-28b4dc8). For every confirmed bug, reproduce it, add a failing regression test, fix the cause and rerun the test and related journeys. If automation is impractical, record a repeatable manual regression. Link the finding, fix and passing rerun. Keep sensitive details private until safe to disclose.
- [x] Run checks on pushes and pull requests to main with read-only permissions and synthetic data. Keep direct pushes enabled. Review failures before release.
- [x] Add automated Chromium checks for lock, fill, permissions and clean-profile recovery. Publish separate unit and mounted UI coverage in the development record.

## 2. Verify credential protection and privacy

See the [December 19 protection checks](../reviews/2026-12-18-journeys.md#december-19-protection-checks) for development results and manual checks still needed.

- [x] **A03 and D03.** Verify actual clipboard behavior in Chromium and Brave on an isolated X11 display. Lock removes controls but leaves copied values in the clipboard.
- [x] **A06 and A11.** Close the panel while drafting a protection change. Confirm logout during a delayed GitHub acknowledgement. [Results](../reviews/2026-12-19-release-followup.md#interruptions-during-setup-logout-and-backup-checks).
- [x] **A02, C01.** [Upgrade unpacked 0.5.0 in place and download the original vault key](../reviews/2026-12-19-release-followup.md#a02-unpacked-upgrade) in Chromium and Brave. Check changed-ID isolation separately.
- [x] **A10, F04.** [Interrupt JSON file operations](../reviews/2026-12-19-release-followup.md#a10-and-f04-interrupted-file-operations) and [check native Save and Cancel after locking](../reviews/2026-12-19-release-followup.md#a10-native-save-dialog).
- [x] **F01, F03.** [Round-trip a login through Brave Password Manager](../reviews/2026-12-19-release-followup.md#f01-and-f03-brave-csv-round-trip) and compare the username, quoted password and note.
- [x] **F04, same profile.** [Reject damaged JSON and restore the password, HOTP counter and passkey](../reviews/2026-12-19-release-followup.md#f04-encrypted-login-export) in Chromium and Brave. Physical recovery is deferred.
- [x] **F02.** [Test overlapping CSV imports in two unlocked panels](../reviews/2026-12-19-release-followup.md#f02--overlapping-browser-imports), stale batch rejection and keeping both logins in Chromium and Brave.
- [x] **D03, D08.** [Interrupt Copy and Fill](../reviews/2026-12-19-release-followup.md#interrupted-password-copy) during a pending login read by switching to Settings or locking. Verify explicit retry and clipboard retention on Linux Chrome, Brave and Chromium.
- [x] **A01–A12, D01–D12, F01–F04.** [Integrated checks and limitations](../reviews/2026-12-19-release-followup.md#integrated-protection-and-fill-on-f9aafa5). Test upgrade, lock, timeout, restart, recovery-code rotation and logout across panels. Interrupt fill, copy, import and export by locking or navigating. Verify destination checks for subdomains, linked sites, one-time fills and extra fields. Check for unintended disclosure in previews, logs, clipboard and storage.
- [x] Run `bun run test:protection` and `bun run test:credential-memory`. Inspect which decrypted records the unlocked panel retains. Compare observed behavior with the [credential security explanation](../papers/white-paper.md#who-can-read-a-saved-password).
- [x] **E01–E12.** [Three-browser matrix and regression results](../reviews/0.7.0-authentication.md) cover OTP import and export, HOTP counter continuity, passkey registration and approval, browser fallback and cancellation. [Merge verification](../reviews/2026-12-19-release-followup.md#authentication-merge) confirmed matching runtime files. [Integrated rerun](../reviews/2026-12-19-release-followup.md#integrated-authentication-matrix-on-f9aafa5) passed all 24 browser runs.
- [x] Review the packaged manifest and [real browser permission prompts, denial and revocation](../reviews/2026-12-19-release-followup.md#replacement-permission-prompts) in Chrome and Brave. Confirm no native messaging access.
- [x] [Check GitHub and S3 request isolation](../reviews/2026-12-19-release-followup.md#cloud-request-privacy) during simulated backups, imports and restores in Chromium and Brave.
- [x] [Reconcile observed wallet and server requests](../reviews/2026-12-19-release-followup.md#wallet-and-optional-server-requests) and cloud checks with the [permission disclosures](#chrome-store-permission-disclosures), threat model, key handling and privacy policy.
- [x] Run dependency checks and triage findings. Review dependency changes, CodeQL results and secret scanning alerts. Document remediation or the rationale for any accepted residual risk.

## 3. Prove sync, backup and recovery on the candidate

- [x] [Local compaction on cef3091](../reviews/2026-12-19-release-followup.md#compact-local-snapshots-cef3091) passed the recovery matrices, offline conflict checks and icon removal tests. The encrypted storage fixture verified repeated icon replacements.

- [x] **B07, B10 and D05.** Restart an offline browser, exercise both edit/delete orders and both resolution choices, and compare unrelated changes across three profiles using the GitHub fixture.
- [x] **C03, C06.** [Isolate the failed S3 backup and retry](../reviews/2026-12-19-release-followup.md#c03-first-backup-unavailable). [Recover a lost reply and keep a failed deep-check warning visible after a quick check](../reviews/2026-12-19-release-followup.md#c03--backup-committed-before-connection-loss) with simulated providers.
- [x] **B11, B15.** [Simulate rejected GitHub tokens](../reviews/2026-12-19-release-followup.md#b11-rejected-github-token) and [changed repository identities](../reviews/2026-12-19-release-followup.md#b15-destination-identity-during-reconnect) while a login is pending. Verify retry publishes the change once.
- [x] **B14, C05 and C15.** [Simulate denied S3 access, rollback, missing keys and damaged objects](../reviews/2026-12-19-release-followup.md#b14-and-c05--s3-reconnect-and-checkpoint-mismatch) in Chromium and Brave. Retry with the original key and intact history.
- [x] **C07.** Disable schedule controls during a manual deep check and enable them after it completes. Switching scheduled deep verification off during an automatic check persisted through the next sync in Chromium and Brave.
- [x] **B01–B15, C01–C16.** [Storage recovery](../reviews/0.7.0-storage-recovery.md) and [simulated provider rehearsals](../reviews/0.7.0-storage-final.md) passed. The [owner’s live check](../reviews/0.7.0-storage-final.md) confirmed automatic GitHub sync across browsers and a matching S3 quick check. The six full live rehearsals remain deferred for 0.7.0. Direct browser authorization and provider-side recovery behavior remain unverified on the replacement package.
- [x] [Clean-profile recovery](../reviews/2026-12-19-release-followup.md#clean-profile-recovery-on-f9aafa5) passed 18 checkpoint and 18 encrypted connections restores with the original key across three browsers. Verified destination order, all 12 revisions and no writes to the simulated providers. Full live rehearsals are deferred above.
- [x] **D13–D15, E01–E12, F05.** See [authentication continuity](../reviews/0.7.0-authentication-final.md), [wallet and mobile file compatibility](../reviews/0.7.0-wallet-final.md) and [replacement checks](../reviews/2026-12-19-release-followup.md#replacement-f09d390). Vincent deferred the remaining compatibility and migration work on December 19, including older clients writing to migrated repositories. Those cases remain unverified.
- [x] [58 simulated failure and recovery checks](../reviews/2026-12-19-release-followup.md#integrated-failure-and-retry-matrix-on-f9aafa5) passed in Chrome and Brave. Tested outages, expired tokens, interrupted and concurrent writes, missing objects, wrong keys, tampering and rollback. Healthy backups advanced, retries avoided duplicates and quick checks preserved deep-check warnings. Live checks remain separate.
- [x] **Local Hardhat and Anvil.** [Repeat conflict, manual backup and offline publication checks](../reviews/2026-12-19-release-followup.md#local-blockchain-reruns--g01g11).
- [x] Verify [hosted Turso staging, simulated loss of cache access, wallet rejection and lost replies](../reviews/2026-12-19-release-followup.md#hosted-staging-rejected-requests-and-lost-replies).
- [x] **G01–G11.** [Isolated profiles and local Hardhat results](../reviews/0.7.0-wallet.md#results-by-journey) agree with the [wallet guide](../guide/keyvault-user-guide.md#edit-a-wallet-login-on-two-devices) on accepted edits, ties, deletion, unrelated entries and blocked writes. Repeat on the integrated package and matching wallet site before release.

## 4. Audit usability and repeat affected tests

- [x] Check Orca-generated login announcements and keyboard expansion in Chromium and Brave. Run automated accessibility checks on 16 sampled states in each browser. [Results and limitations](../reviews/2026-12-19-release-followup.md#keyboard-and-accessibility--a03-and-d01).
- [x] [Check five setup and unlock screens at 200% browser zoom](../reviews/2026-12-19-release-followup.md#browser-zoom-and-keyboard-activation) in Chrome and Brave using the packaged panel document.
- [x] [Verify forward and reverse keyboard order in docked setup](../reviews/2026-12-19-release-followup.md#docked-panel-keyboard-order) in Google Chrome and Brave.
- [x] Walk every browser journey in Chrome and Brave. [85 in-scope journeys per browser](../reviews/0.7.0-c290825-assertions.md#chrome-and-brave-walkthrough-coverage) passed at least one path. Accessibility sampling and untested variants are listed separately. Include narrow panels, zoom, keyboard navigation, screen readers, focus, contrast, loading, empty states, permission failures and interrupted operations.
- [x] [Check collapsed Settings and Sync sections](../reviews/2026-12-19-release-followup.md#settings-and-backup-warnings), active storage labels, backup status and logout safeguards. Verify that warnings remain discoverable and that [backup results](../guide/keyvault-user-guide.md#verify-backups-in-the-extension) explain what to do next.
- [x] [Verify import completion and CSV export speech on 21977e8](../reviews/0.7.0-adf-final.md#packaged-retest-21977e8). Chrome and Brave each passed ten saves and four export sequences. The report documents early interruptions during automatic page reading. [Protection, backup export and direct CSV passed on 7551aeb](../reviews/0.7.0-adf-final.md#replacement-zip-7551aeb). Recheck the affected controls and retain the [earlier Chrome and Brave walkthroughs](../reviews/0.7.0-ux-final.md) on f09d390. Capture release screenshots and [short demonstrations](../reviews/2026-12-19-demos/backup-checks.mp4) with synthetic data. Record remaining limitations.

## 5. Complete the guide

The separate **keyvault landing site** session owns site review, recommendations, implementation, the Security & Reliability page and release refresh. These are tracked outside the extension checklist.

- [x] [Reviewed the illustrated guides against the journey inventory](../reviews/0.7.0-documentation.md#journey-review). Updated the [README and upgrade steps](../../README.md#upgrading-an-unpacked-extension), [PDFs](../reviews/2026-12-19-release-followup.md#illustrated-guide-artifacts), [privacy policy](../../PRIVACY.md), [store listing draft](chrome-store-0.7.0.txt) and [release notes](chrome-0.7.0-notes.md). Refreshed the PDFs and [Store artwork](chrome-store-0.7.0/) after removing messaging. All five screenshots and both promo tiles use the requested dimensions and 24-bit RGB.

## 6. Make the release decision

**Hold publication** for unresolved credential disclosure, unauthorized actions, silent data loss, failed recovery, a blocked or untested critical journey, failing required checks or a mismatch between tested and submitted packages. Record lower-risk exceptions with their impact, workaround and follow-up.

- [ ] Finish the [integrated internal review](../reviews/2026-12-19-extension-review.md#integrated-review-of-28b4dc8) and review all required evidence, including the clean build and three-browser authentication rerun recorded above. Complete the [final Store copy, screenshot, URL and disclosure checks](../reviews/0.7.0-documentation.md#before-submission). If a fix changes the package, regenerate the digest and rerun affected checks.
- [x] [Sign and verify 28b4dc8](../reviews/2026-12-19-candidate.md#build-28b4dc8). Two clean builds matched locally. Both CRX3 signatures, the original upload identity and all 23 files verified.
- [ ] Obtain release approval before tagging or submitting.
- [ ] Tag the approved commit, attach the tested ZIP, digest and provenance attestation, and submit the verified CRX with identical contents to the Chrome Web Store. Verify the public install and upgrade paths before changing the website's release label.

## After 0.7.0

- H01–H07 and OpenPGP messaging, contact management, key publication and page detection are deferred. Preserve existing encrypted records through sync and recovery.

- Revisit Google Drive authorization and renewal before restoring Drive support.

- Build an interactive guide from the flow IDs. Route by goal, installed version, storage and available recovery files. Show the next action, expected result and recovery branch. Keep choices local and accept no secrets or uploads.
- Revisit [Shamir recovery and further OpenPGP work](../plans/openpgp-and-recovery.md), including discovery and new key exchange features. Keep field-level merging, revision restore UI and the separate CLI branch outside this release.

## Chrome store permission disclosures

**Single purpose** — Keyvault manages sign-in credentials. Users save, fill and recover passwords, passkeys and one-time codes in an encrypted vault using storage they choose.

- **storage** keeps encrypted vault records, protected connection details, preferences and session unlock state in this browser.
- **sidePanel** displays the vault alongside the active tab for choosing a login, reviewing requests and managing backups.
- **idle** is optional. When screen-lock protection is enabled, Keyvault locks the vault when Chrome reports the locked state. It does not record idle or active history.
- **Host permissions** cover the GitHub API for private repository sync and backups. Optional HTTPS access lets users connect their own S3 endpoints. In wallet mode the extension can query Astar and Base providers. If users enable automatic server sync, it exchanges signed requests and encrypted edits with their chosen HTTPS server. Bundled top-frame scripts on permitted HTTPS sites match the current origin, inspect sign-in fields, fill chosen credentials, handle passkey requests and relay encrypted wallet updates on the wallet site. Keyvault does not record browsing history. Users can restrict site access in Chrome.
- **Remote code** — The extension bundles its executable code. Storage services provide data.

- **favicon** is optional. Keyvault reads a site icon from Chrome’s cache when a user chooses a favicon, or when they save a new login for the active HTTPS site after opting in. The image and site mapping sync in the encrypted cloud vault. No request goes to the site or a third-party favicon service.
- **activeTab** gives Keyvault temporary access when the user invokes the extension on a tab. It lets the vault verify the current HTTPS origin when site access is restricted and reconnect to pages opened before an extension reload. It may also use the current page path locally to find a cached favicon for that site when the user has authorized icon capture.
- **scripting** lets Keyvault check the origin in the isolated top frame when site access is restricted. This prevents a script left on an open page from authorizing Fill after access is revoked. Keyvault can also restore its bundled fill script if it is missing and Chrome grants access. Neither check nor reconnection sends credentials. The user chooses a login before filling.
