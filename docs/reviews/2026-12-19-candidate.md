# Chrome 0.7.0 candidate checks · December 19, 2026

## Build 28b4dc8

**Hold upload.** [Source](https://github.com/lousydropout/keyvault/commit/28b4dc8547f2cb7ec0f3dd39b68b7366ffbad477) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50569853299) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50569853254) · [Backup announcement regression and reruns](2026-12-19-release-followup.md#replacement-28b4dc8)

On Linux, extract two independent Git archives, run `bun install --frozen-lockfile` in each root, then `bun run package:chrome` in each browser-extension directory. Set TZ to Pacific/Auckland for the second build. Both ZIPs matched byte for byte with SHA-256 `6bbf1c5601fdcfa43808f35d5009a720d4649da395cc351cadc564a077b8b52e`. Compared all 23 unique entries with the extraction and verified the PNG dimensions at 16, 32, 128 and 192 pixels. The manifest and all four icons are byte-identical to c290825. After normalizing generated JavaScript chunk filenames and references, only the dashboard bundle differed.

**Signed locally, no submission.** [Public CI and security checks passed](2026-12-19-release-followup.md#regression-review-on-28b4dc8). The Chromium ZIP digest matched both local builds. The replacement CRX SHA-256 is `5ae69f315de2dbacc4bf652299eb01a5d87faf9994d5113e63e20e404667d985`. Used the [existing upload key procedure](../releases/chrome-0.5.0.md) against the tested ZIP. Verified both CRX3 signatures, continuity with the trusted 0.5.0 upload key and all 23 files before and after staging. The superseded files are retained separately. See [109 functional runs](0.7.0-28b4dc8-runs.json).

```sh
(cd browser-extension/packages && sha256sum -c keyvault-chrome-0.7.0.sha256)
p=browser-extension/packages/keyvault-chrome
python3 -O scripts/verify-chrome-release.py "$p-0.5.0.crx" "$p-0.7.0.crx" "$p-0.7.0.zip" 6bbf1c5601fdcfa43808f35d5009a720d4649da395cc351cadc564a077b8b52e
```

## Build c290825

**Superseded following the C07 screen reader finding.** [Source](https://github.com/lousydropout/keyvault/commit/c290825b36415b47b8f7f22cfdd7bdb2e430195e) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50564430694) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50564430667)

Two clean source archives with separate frozen installs produced byte-identical ZIPs, SHA-256 `2cd8947d00c16194b8d34244410a56af176fe693796644ca9e3506350befb84b`. The 23-file extraction passed `frontend/test/e2e/github-vault.mjs --backups` in Linux Chrome, Brave and Chromium. All three passed the unchanged 240, 280, 320, 360 and 480 px comparison assertions and 54 axe scans each. The public 360 px failure on e7d8246 supersedes that build’s local visual result.

All 23 ZIP paths were unique and each file matched its extraction byte for byte. The 16, 32, 128 and 192 px PNG dimensions match the manifest, including all three toolbar sizes. Compared with e7d8246, the only package changes were the stylesheet and its filename references in the dashboard bundle and side panel HTML. Replacing the old CSS hash in those two files produced byte-identical copies of the new ones. See the [200% zoom checks](2026-12-19-release-followup.md#replacement-comparison-c290825).

All seven public test suites and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50564430667) passed. The [public Chromium log](https://github.com/lousydropout/keyvault/actions/runs/50564430694/job/156022079375) reported the same ZIP digest as both clean builds. Chrome signed a fresh extraction after a recursive comparison with the tested files. The CRX SHA-256 is `c55aaafe7845593f73839a9c98cd3d92e94b20e1c01b52be6ec4d2221358f32f`. The verifier passed before and after copying the package, including with Python optimizations. Both CRX3 signatures, continuity with the 0.5.0 upload identity and all 23 files passed verification. The previous signed pair and checksum file are archived locally under `superseded-cef3091`.

```sh
(cd browser-extension/packages && sha256sum -c keyvault-chrome-0.7.0.sha256)
python3 -O scripts/verify-chrome-release.py \
  browser-extension/packages/keyvault-chrome-0.5.0.crx \
  browser-extension/packages/keyvault-chrome-0.7.0.crx \
  browser-extension/packages/keyvault-chrome-0.7.0.zip \
  2cd8947d00c16194b8d34244410a56af176fe693796644ca9e3506350befb84b
```

## Build e7d8246

**Superseded after the public Chromium failure at 360 px.** [Source](https://github.com/lousydropout/keyvault/commit/e7d82461f671728317c3f095af8005f58adab7e6) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50563437741) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50563437820)

Two independent clean archives and frozen installs produced identical ZIPs with SHA-256 `ee95f5d89bd6cbc005efd8dfe483ae71ada77cb362a8ce372ecc309b6b0a259a`. All 23 extracted files matched their ZIP entries. The manifest and packaged icons matched cef3091. See the [comparison regression](2026-12-19-release-followup.md#narrow-backup-comparison).

## Build cef3091

**Superseded by e7d8246.**

**Hold submission.** [Source](https://github.com/lousydropout/keyvault/commit/cef3091) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50561284064) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50561284113)

Two independent Git archives with frozen workspace dependencies produced byte-identical ZIPs. SHA-256 `2ddeece69eb9e6b16562c2b87a508ea134b9376f229d20380c0e43b3861012f3`. The extraction matched all 23 entries. The manifest and all packaged icon sizes match 21977e8. The [storage retest](2026-12-19-release-followup.md#compact-local-snapshots-cef3091) uses isolated Linux profiles and simulated providers.

**Signed locally, no submission.** All seven public jobs passed for `cef30910719eee19bdca3585d2346f20a7f56086`. The [Chromium job](https://github.com/lousydropout/keyvault/actions/runs/50561284064/job/156012220932) reported the same ZIP digest as both local builds. A fresh extraction matched the test directory. The signed Chrome 0.7.0 CRX SHA-256 is `5f4143b85139f4da02232f3f6ce13c84225e8c308d439ad7191ed777ba8afd5a`. Verification passed with normal and optimized Python. Both CRX signatures, the original upload identity and all 23 files matched. From the checkout containing the private local packages, repeat with

```sh
(cd browser-extension/packages && sha256sum -c keyvault-chrome-0.7.0.sha256)
python3 scripts/verify-chrome-release.py browser-extension/packages/keyvault-chrome-0.5.0.crx browser-extension/packages/keyvault-chrome-0.7.0.crx browser-extension/packages/keyvault-chrome-0.7.0.zip 2ddeece69eb9e6b16562c2b87a508ea134b9376f229d20380c0e43b3861012f3
```

## Superseded build 21977e8

**Hold submission.** [Source](https://github.com/lousydropout/keyvault/commit/21977e8) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50559209449) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50559209337)

Local ZIP SHA-256 `9683c816d516184635516fb4817766589dfe2a4076cd617dcf6655c3e7448fb9`. Two clean builds matched byte for byte. See the [65 local runs](2026-12-19-release-followup.md#import-completion-replacement-21977e8), [native reader retest](0.7.0-adf-final.md#packaged-retest-21977e8) and [integrated review](2026-12-19-extension-review.md#integrated-review-of-21977e8). Superseded before signing.

## Unsigned build 6156a16

**Hold submission.** [Source](https://github.com/lousydropout/keyvault/commit/6156a16) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50557896177) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50557896258)

Two clean local builds and the [public Chromium job](https://github.com/lousydropout/keyvault/actions/runs/50557896177/job/156001405973) matched ZIP SHA-256 `9dad9f5e27b98a8a22f5fc7000eb270244895a858510764a4f196f781eec337e`. The [packaged results](2026-12-19-release-followup.md#post-import-speech-replacement-6156a16) cover 47 functional runs, 12 additional browser runs and six simulated recovery runs. [Native Orca results](0.7.0-adf-final.md#integrated-zip-6156a16) confirm CSV export speech in direct and post-import flows. Chrome missed one import completion announcement.

All seven offline verifier tests passed with `python3 scripts/test_verify_chrome_release.py`. The verifier tests use generated fixtures. The actual upload artifact still requires comparison with CI and signature verification.

## Unsigned build 7551aeb

**Hold signing and submission.** [Source](https://github.com/lousydropout/keyvault/commit/7551aeb) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50556557127) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50556557120)

Two local builds and the [public Chromium job](https://github.com/lousydropout/keyvault/actions/runs/50556557127/job/155997172796) produced ZIP SHA-256 `1fd926c5df70fdc1e6e98892b7703068f28c030ebd8222b340655ca57eb704f7`. The [packaged results](2026-12-19-release-followup.md#csv-speech-replacement-7551aeb) include 47 functional runs and six simulated recovery runs. The [Orca walkthrough](0.7.0-adf-final.md#replacement-zip-7551aeb) isolated remaining missed announcements to Chrome CSV export following import. Verify this sequence again on any replacement build.

## Unsigned build afd6998

**Hold signing and submission.** [Source](https://github.com/lousydropout/keyvault/commit/afd6998) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50554543826) · [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50554543793)

Local ZIP SHA-256 was `514d5c06fd4c924e9bd43f98fb0d8a4f91ecde11178481644c3a172e90ece554`. An [independent rebuild](0.7.0-docs-final.md#setup-and-csv-illustrations-on-afd6998) matched all 23 files and the archive itself. The [packaged tests](2026-12-19-release-followup.md#replacement-zip-afd6998) passed 47 functional runs and six simulated recovery runs. [Orca missed CSV warnings and errors](0.7.0-adf-final.md#integrated-speech-check). Rebuild after correcting those failures and use the new commit’s CI digest for signing.

**Package comparison passed.** The [Chromium job](https://github.com/lousydropout/keyvault/actions/runs/50554543826/job/155990877881) reported the same SHA-256 for the ZIP as both local builds. The Tests and Security workflows passed. This digest applies only to afd6998.

Compare the four permission arrays in the 0.5.0 and afd6998 ZIP manifests. Required permissions gained `activeTab` and `scripting`. Optional permissions gained `favicon` and optional host permissions gained `https://*/*`. Required hosts stayed unchanged. These changes match the [Store disclosure draft](../releases/chrome-store-0.7.0-privacy.md). The four PNGs listed in the new manifest matched their files in `browser-extension/public/icons` byte for byte. Their square PNG dimensions matched the declared sizes of 16, 32, 128 and 192 pixels.

## Replacement build f09d390

**Superseded. Do not upload this signed build.** [Source](https://github.com/lousydropout/keyvault/commit/f09d390) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50549562517) · [Security](https://github.com/lousydropout/keyvault/actions/runs/50549562444)

The replacement includes HOTP target spacing, an intact Deny label and stacked login and note deletion actions below 280 CSS pixels. On Linux, a clean Git archive with a fresh frozen Bun install produced ZIP SHA-256 `deeb171fca6a7263621cf162220939bb2a7cae943acf7edd78b318218245d0d5`. The extracted directory matched the build output except for the intentionally excluded favicon.ico and vite.svg. The manifest and packaged icons matched f9aafa5 byte for byte. All seven CI suites and security checks passed. The [hosted Chromium digest](https://github.com/lousydropout/keyvault/actions/runs/50549562517/job/155975369846) matched before local signing. Chrome packed the clean extraction with the existing upload key. The signed CRX SHA-256 is `9990787b43fedc11b9409a71e966f896564644dc770df412be0f307fe807201b`. Both signatures, signed IDs, matching public keys and 23 files verified again after copying. The prior package is under superseded-f9aafa5.

From the repository root with Python 3, cryptography and a trusted local 0.5.0 CRX, run the [verifier](../../scripts/verify-chrome-release.py).

```sh
p=browser-extension/packages/keyvault-chrome
python3 scripts/verify-chrome-release.py "$p-0.5.0.crx" "$p-0.7.0.crx" "$p-0.7.0.zip" deeb171fca6a7263621cf162220939bb2a7cae943acf7edd78b318218245d0d5
```

A second clean archive of f09d390 with a fresh frozen install and `TZ=Pacific/Auckland bun run package:chrome` in browser-extension produced the same ZIP byte for byte. All 23 extracted files matched the first build.

The [replacement runs](2026-12-19-release-followup.md#replacement-f09d390) passed 27 browser checks, six additional OTP interruption and unpacked upgrade checks, and six simulated storage matrix runs. The [accessibility report](2026-12-19-release-followup.md#replacement-accessibility-scans-in-chrome-and-brave) records 212 automated scans. These checks used isolated profiles and synthetic data.

## Integrated build f9aafa5

**Signed locally · Hold submission.** [Source](https://github.com/lousydropout/keyvault/commit/f9aafa5) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50546016839) · [Security](https://github.com/lousydropout/keyvault/actions/runs/50546016964)

The follow-up walkthrough found that Generate code touches Show setup QR in an expanded HOTP login. At 240 CSS pixels and 200% zoom the passkey Deny label also wraps mid-word. Chrome and Brave both reproduced these issues. The verified package is on hold. Recheck the affected flows and repeat packaging and signature verification after integrating the layout changes.

Local ZIP SHA-256 is `a39dd5cd5e4630e9bbee2a633e372b3826ff55a2987fc536b18deba9d55eca61`. Extract a fresh Git archive on Linux, run `bun install --frozen-lockfile` at its root and `bun run package:chrome` in browser-extension. All seven test jobs and the security workflow passed. The [hosted Chromium job](https://github.com/lousydropout/keyvault/actions/runs/50546016839/job/155964246213) printed the same ZIP digest and repeated packaging in a second time zone before local signing.

Signed CRX SHA-256 is `a58c5dd535669052ed4837c4b83a95a730125137537d47a9ca78648fc07dd91c`. Use the [upload key procedure](../releases/chrome-0.5.0.md#sign-an-update) on an empty directory populated by extracting the verified ZIP. In browser-extension/packages run `sha256sum -c keyvault-chrome-0.7.0.sha256`. Both files passed after copying. The old package is under superseded-f94237b.

Verified both CRX3 RSA signatures over the signed headers and embedded archives. The signing public key matched the 0.5.0 upload. The signed ID matched the first 16 bytes of the public key digest (local CRX ID `fmgialnobknebgkcpikfpjghpognoija`). Keep the existing Store listing `mgdcnfdccekpbegddnhalbibogjohfoo` separate from that local ID. Compared the names and uncompressed bytes of all 23 files with the CI-matched ZIP and rejected duplicate names. Store acceptance and public upgrade remain unverified.

The ZIP matched the separate clean build of `fadcce8` byte for byte. Its extracted files matched the build directory except for the two intentionally omitted development icons. The packaged manifest and extension icons matched `a7f7194`. The UX changes altered runtime files, so the earlier ZIP and any earlier CRX are unsuitable for upload.

Chromium with KEYVAULT_DIST set to the extracted UX build passed `credential-memory.mjs`, `browser-import.mjs` and both [simulated storage matrix commands](2026-12-19-release-followup.md#integrated-simulated-recovery-on-chrome-and-brave) under frontend/test/e2e. This covers six primary and backup combinations using synthetic data. Review the [remaining checklist](../releases/chrome-0.7.0.md) before any release decision.

## Superseded candidate f94237b

**Do not submit this build.** The clean archive originally reused installed modules. Normalizing ZIP metadata alone did not reconcile the different viem and dashboard chunks. A separate clean archive of 8e601b2 with a fresh frozen-lockfile install matched [hosted packaging](https://github.com/lousydropout/keyvault/actions/runs/50541586495/job/155950439495) and [the next CI run](https://github.com/lousydropout/keyvault/actions/runs/50541733235/job/155950898237) byte for byte at ZIP SHA-256 `6631597b6a0ced94cc30d0d5599d4ef0fd16e29879f92aeffbcc3862c3d11a83`. This was a reproducibility check only. Generate and sign a new release candidate after integration.

[Source](https://github.com/lousydropout/keyvault/commit/f94237b) · [Tests](https://github.com/lousydropout/keyvault/actions/runs/50540933298) · [Security](https://github.com/lousydropout/keyvault/actions/runs/50540933333). All seven suites, the aggregate report and security checks passed for f94237b. The Chromium job exercised an extracted CI build and used a separate development build for simulated device authorization. Rerun after integrating the release branches. See the [scope and regression report](2026-12-19-release-followup.md#release-scope-change-and-tools-menu).

Built on Linux from a clean Git archive of f94237b with installed workspace dependencies. Run `bun run package:chrome` in browser-extension. All 22 extracted runtime files matched the preliminary ZIP tested with simulated GitHub and S3. The packaging guard rejects the deferred messaging worker, UI and scanner. The OpenPGP record format remains readable for sync. Signed the extracted directory using the [existing upload key procedure](../releases/chrome-0.5.0.md#sign-an-update) for version 0.7.0. Both CRX3 signatures verified against the same public key as 0.5.0. All 22 files matched between CRX and ZIP. Run `sha256sum -c keyvault-chrome-0.7.0.sha256` in browser-extension/packages.

```text
cf90ae0cf1114d9a71093bd99e15774f9aa28132444ab582932b47afd103b383  keyvault-chrome-0.7.0.zip
75ffbb8d16a07e281db8ca71dc4d5bbcfabd3f884ac96f03cca61fc0ac4f1a65  keyvault-chrome-0.7.0.crx
```

## Historical candidates

Do not upload 889eb11. The results below apply to the earlier builds.

Linux candidate [889eb11](https://github.com/lousydropout/keyvault/commit/889eb1134f35b73f599cd6d93a24d440840b7ade) fixes [S3 keyboard focus](2026-12-19-release-followup.md#s3-keyboard-focus-under-the-navigation-bar). Only the stylesheet and its filename references changed in the package. All seven [test suites](https://github.com/lousydropout/keyvault/actions/runs/50537338834) and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50537338897) passed for this exact commit.

Previous candidate [9d12419](https://github.com/lousydropout/keyvault/commit/9d12419268d79e2e84af6f1da8031ff6550a68b1) fixes [site access after revocation](2026-12-19-release-followup.md#a12--site-access-after-revocation). Earlier results retain their original build attribution. See the [replacement test record](2026-12-19-release-followup.md#replacement-package).

Previous candidate [c1945ed](https://github.com/lousydropout/keyvault/commit/c1945ed4fa3f0133bebec53488b554d9a5f3e6f9) supersedes [2a0c083](https://github.com/lousydropout/keyvault/commit/2a0c083ac151c8c64dbe5f1269d3b8f9ae281498). The only extension change between them removed stale instructions from the GitHub setup screen. Native Chrome/Brave permission prompts and live AWS results below refer to 2a0c083. The manifest and provider implementations did not change. Tests used disposable profiles and fictional logins. This is a project self-review. See the [journey inventory](../guide/flows.md) and [earlier test record](2026-12-18-journeys.md) for individual variants and limitations.

## Package identity

```text
17d46599ead726c0663814d27a6a4a6db4278fa2af3c4f06dfa9558581b478c5  keyvault-chrome-0.7.0.zip
372aaee638fe551d8fc17c3f59a51b3b2c8387763cff0be5378c45a81c9a6f85  keyvault-chrome-0.7.0.crx
```

- **Passed** — Build from a clean Git archive with the installed workspace dependencies. Run `bun run package:chrome` in browser-extension. Compare each packaged file with the local build. They matched. The packager excludes favicon.ico and vite.svg. ZIP timestamps can change the archive digest.
- **Passed** — Sign the extracted candidate using the [existing upload key procedure](../releases/chrome-0.5.0.md#sign-an-update) with version 0.7.0. Verify the CRX3 signature and compare the public key with the signed 0.5.0 package. All 25 packaged files matched the tested ZIP byte for byte.
- **Previous candidate** — [Seven-suite run for c1945ed](https://github.com/lousydropout/keyvault/actions/runs/50468334143) and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50468334235). Check both conclusions before uploading.
- **Passed on 2a0c083** — [All seven jobs](https://github.com/lousydropout/keyvault/actions/runs/50467410633), including 1,547 passing tests in six suites and a separate Chromium job. [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50467410593) passed. GitHub reported zero open code or secret scanning alerts at review time. The extension runtime dependency audit reported zero advisories. The workspace scanner still flags Zod 3. See the [patch and limitations](2026-12-18-remediation.md).

## GitHub setup regression

**Failed, then passed** — On the previous candidate, open **Use GitHub → New vault**. A disclosure still directed users to a removed CLI. The new package assertion failed on that build. After removing the disclosure, packaging passed. The [updated screen](2026-12-19-recovery/narrow-github.png) offers browser setup and manual instructions. The package check now rejects the deferred CLI prompts.

**Passed** — Use Space to check the recovery acknowledgement and Enter to activate focused controls through protection, storage selection, S3, Back and GitHub setup. In Chromium and Brave at 320 CSS pixels, none of these screens needed horizontal scrolling. Repeated in Chromium at 400 pixels with 125% CSS zoom. Confirmed the icon button exposes “Copy repository link” in the accessibility tree. This does not establish full keyboard or screen-reader coverage.

## Profile and permission checks

- **Passed** — In 0.5.0 seed a pending synthetic login, encrypt the profile and check that local storage no longer contains its plaintext password. Restart on the extracted 0.7.0 files at the same path and extension ID. Unlock, select All sites, edit and compare both fields. Chromium 143 and Brave 159 preserved the login. Open the panel to wake the worker before waiting for it.
- **Passed** — Run protection tests covering timed unlock, simulated wake, multiple panels, restart, removal of idle permission, recovery and logout. Test automatic passkey approval, denial, navigation and fallback. Physical OS lock and store-managed install remain **untested** here.
- **Passed** — Load the unpacked candidate in fresh Chrome 159 and Brave 159 profiles. Request optional favicon and test HTTPS host access from the panel. Deny and check access stays off, grant and check access, then remove favicon and change site access to On click. The host was no longer granted. Idle could be granted without a dialog and removed. The manifest has no native messaging or Google identity permission. See [Chrome host](2026-12-19-recovery/chrome-host.png), [Chrome favicon](2026-12-19-recovery/chrome-favicon.png), [Brave host](2026-12-19-recovery/brave-host.png) and [Brave favicon](2026-12-19-recovery/brave-favicon.png).

## Recovery checks

- **Passed, live with a test bridge** — Restore the [private GitHub rehearsal vault](2026-12-19-recovery/github.png) using its original key and checkpoint. The browser used a synthetic token and a restricted read-only bridge to GitHub. This tests real reads without putting the operator token into the test profile. Direct fine-grained token authorization remains untested.
- **Passed, live GitHub write and restore** — On c1945ed, use a temporary branch of the same synthetic repository. A restricted bridge routes branch references to the temporary branch while keeping the original vault identity. Update a fictional password in Brave. GitHub accepted the tree, commit and non-forced branch update. Restore in a fresh profile, compare the changed password and confirm all restore requests were GETs. Verify the original branch tip stayed unchanged and remove the test branch. In a separate negative check on the earlier build, changing the reported default branch instead of routing references invalidated checkpoint verification and stopped import.
- **Passed, live AWS** — In Brave grant access to the isolated bucket and make an S3 backup. In a new profile restore [the backup alone](2026-12-19-recovery/backup.png). The login matched, with three S3 GETs and no writes. Separately, create an S3 primary, edit the synthetic note and icon, and [restore independently](2026-12-19-recovery/primary.png). Both edits and the login matched, with five GETs and no writes. Used short-lived credentials. Confirmed the temporary bucket was removed. Retained only the pre-existing private synthetic GitHub repository for later rehearsals.
- **Passed, fixtures** — With GitHub primary and two S3 backups, fail one destination, retry and verify convergence. Reject a checkpoint for another destination. Restore each backup independently while GitHub is offline. See the [verification report](../guide/images/verification.png).
- **Passed, local Hardhat and simulated GitHub** — Exercise 12 same-login races across profiles, including deletion orders, ties, unrelated writes and fresh restore. Three manual GitHub backups preserved pending edits without a blockchain write. One approved publication brought both profiles up to date. These are development rehearsals with local builds.

Drive is deferred. Before leaving an experimental Drive build, verify a separate copy using the [guide](../guide/keyvault-user-guide.md). Earlier screenshots and test records describe their respective builds. A separate physical device, live wallet publication, screen-reader walkthrough, full site compatibility and Chrome Web Store distribution remain **untested** in this rehearsal.
