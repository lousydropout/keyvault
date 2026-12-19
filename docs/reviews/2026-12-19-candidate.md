# Chrome 0.7.0 candidate checks · December 19, 2026

Internal tests of [2a0c083](https://github.com/lousydropout/keyvault/commit/2a0c083ac151c8c64dbe5f1269d3b8f9ae281498) on Linux. Tests used disposable profiles and fictional logins. This is a project self-review. See the [journey inventory](../guide/flows.md) and [earlier test record](2026-12-18-journeys.md) for individual variants and limitations.

## Package identity

```text
6ee9b75f88ca7082a580467dbf95ab50290ad9ca65b41f7d607bbc287dfb6491  keyvault-chrome-0.7.0.crx
f1cfe48775d87b0e446cdb77693299035d9d57f4c4c7f2115f5c6ae50cefd84e  keyvault-chrome-0.7.0.zip
```

- **Passed** — Build from a clean Git archive with the installed workspace dependencies. Run `bun run package:chrome` in browser-extension. Extract both ZIPs and compare every file. The file trees matched. ZIP timestamps can change the archive digest.
- **Passed** — Sign the extracted candidate using the [existing upload key procedure](../releases/chrome-0.5.0.md#sign-an-update) with version 0.7.0. Verify the CRX3 signature and compare the public key with the signed 0.5.0 package. All 28 packaged files matched the tested ZIP byte for byte.
- **Passed** — [All seven jobs](https://github.com/lousydropout/keyvault/actions/runs/50467410633), including 1,547 passing tests in six suites and a separate Chromium job. [Security checks](https://github.com/lousydropout/keyvault/actions/runs/50467410593) passed. GitHub reported zero open code or secret scanning alerts at review time. The extension runtime dependency audit reported zero advisories. The workspace scanner still flags Zod 3. See the [patch and limitations](2026-12-18-remediation.md).

## Profile and permission checks

- **Passed** — In 0.5.0 seed a pending synthetic login, encrypt the profile and check that local storage no longer contains its plaintext password. Restart on the extracted 0.7.0 files at the same path and extension ID. Unlock, select All sites, edit and compare both fields. Chromium 143 and Brave 159 preserved the login. Open the panel to wake the worker before waiting for it.
- **Passed** — Run protection tests covering timed unlock, simulated wake, multiple panels, restart, removal of idle permission, recovery and logout. Test automatic passkey approval, denial, navigation and fallback. Physical OS lock and store-managed install remain **untested** here.
- **Passed** — Load the unpacked candidate in fresh Chrome 159 and Brave 159 profiles. Request optional favicon and test HTTPS host access from the panel. Deny and check access stays off, grant and check access, then remove favicon and change site access to On click. The host was no longer granted. Idle could be granted without a dialog and removed. The manifest has no native messaging or Google identity permission. See [Chrome host](2026-12-19-recovery/chrome-host.png), [Chrome favicon](2026-12-19-recovery/chrome-favicon.png), [Brave host](2026-12-19-recovery/brave-host.png) and [Brave favicon](2026-12-19-recovery/brave-favicon.png).

## Recovery checks

- **Passed, live with a test bridge** — Restore the [private GitHub rehearsal vault](2026-12-19-recovery/github.png) using its original key and checkpoint. The browser used a synthetic token and a restricted read-only bridge to GitHub. This tests real reads without putting the operator token into the test profile. It does not test new GitHub authorization or live writes with the candidate.
- **Passed, live AWS** — In Brave grant access to the isolated bucket and make an S3 backup. In a new profile restore [the backup alone](2026-12-19-recovery/backup.png). The login matched, with three S3 GETs and no writes. Separately, create an S3 primary, edit the synthetic note and icon, and [restore independently](2026-12-19-recovery/primary.png). Both edits and the login matched, with five GETs and no writes. Used short-lived credentials. Confirmed the temporary bucket was removed. Retained only the pre-existing private synthetic GitHub repository for later rehearsals.
- **Passed, fixtures** — With GitHub primary and two S3 backups, fail one destination, retry and verify convergence. Reject a checkpoint for another destination. Restore each backup independently while GitHub is offline. See the [verification report](../guide/images/verification.png).
- **Passed, local Hardhat and simulated GitHub** — Exercise 12 same-login races across profiles, including deletion orders, ties, unrelated writes and fresh restore. Three manual GitHub backups preserved pending edits without a blockchain write. One approved publication brought both profiles up to date. These are development rehearsals with local builds.

Drive is deferred. Before leaving an experimental Drive build, verify a separate copy using the [guide](../guide/keyvault-user-guide.md). Earlier screenshots and test records describe their respective builds. A separate physical device, live wallet publication, screen-reader walkthrough, full site compatibility and Chrome Web Store distribution remain **untested** in this rehearsal.
