# 0.7.0 release follow-up · December 19

Unless otherwise specified, these checks used the [previous signed candidate’s matching extracted ZIP](2026-12-19-candidate.md) from c1945ed on Linux. The ZIP SHA-256 is `67160612ce870950f288565ae4e08c68ec0970bab8d69c51240985e772f84d48`. Use synthetic records in isolated profiles. The broader [journey record](2026-12-18-journeys.md) still applies to variants without newer evidence.

## B07, B10 and D05 · Restart during an edit/delete conflict

Two independent profiles start at the same GitHub revision. B loses provider access, changes a login and adds another. Close the entire browser, restart with the same profile, unlock and verify sync is paused. A publishes the opposite change. Reconnect B and verify that conflict review blocks writes until the user chooses a version. Compare both browsers with a third, freshly restored profile.

| First published by A | Pending in B | B chooses | Expected and observed on all three profiles | Chromium | Brave |
|---|---|---|---|---|---|
| Delete | Edit | This device | Edited login and OTP control present | Passed | Passed |
| Delete | Edit | GitHub | Login absent | Passed | Passed |
| Edit | Delete | This device | Login absent | Passed | Passed |
| Edit | Delete | GitHub | Edited login and OTP control present | Passed | Passed |

Each run preserved the unrelated login and wrote one resolution batch. The password stayed hidden on the initial conflict screen. These tests use the GitHub fixture. Live simultaneous pushes remain open. The first harness used browser offline mode, which did not stop a mocked route from responding. The revised harness rejects that profile’s routes until reconnect.

Run from the repository root with KEYVAULT_DIST pointing to the extracted ZIP. Repeat with KEYVAULT_BROWSER pointing to Brave.

```bash
for order in --delete-first --edit-first; do
  for choice in --keep-local --keep-remote; do
    node frontend/test/e2e/github-vault.mjs --edit-delete "$order" "$choice" || exit 1
  done
done
```

## A03 and D03 · System clipboard

**Passed in Chromium and Brave** using the real clipboard of a disposable X11 display. Revealing and hiding a recovery code preserved a sentinel. Explicit copy selected the correct code, username and password. Locking removed the copy control. Both browsers left the last copied password in the clipboard after lock. Use Fill when available and clear clipboard history separately. This test does not cover third-party clipboard managers or other operating systems.

Run `node frontend/test/e2e/clipboard.mjs` with the same environment on Linux with xvfb-run, xauth, xclip and dbus-run-session. The script starts its own display and prints no clipboard values.

## Interruptions during setup, logout and backup checks

All three checks passed in Chromium and Brave with the same extracted ZIP. Use the environment above and run the commands below from the repository root. The storage tests use simulated providers.

| Journey | Test | Expected and observed |
|---|---|---|
| A06 | `node frontend/test/e2e/protection.mjs` | Start removing a passphrase, enter the current passphrase and acknowledge the warning. Close the document before saving. Reopen in the same browser. Hourly protection and the encrypted header stayed unchanged. The passphrase field was empty and the checkbox cleared. |
| A11 | `node frontend/test/e2e/github-vault.mjs --independent` | Hold the provider response after accepting an edit. Review logout, check the pending-change warning and confirm. Release the response. A fresh profile recovered the edit. The old profile retained no local or session entries and remained on setup after reload. Exactly one write occurred. |
| C07 | `node frontend/test/e2e/github-vault.mjs --backups` | Delay S3 reads during a manual deep check. The weekly schedule and check type were disabled. The schedule became editable after completion and could be switched off. Both backups matched. No remote writes occurred. |

The first C07 harness intercepted the same request twice. Moving the delay into the cloud fixture let the existing route handle the request once. The manual check temporarily disables the schedule control.

On extracted 9d12419, Chromium and Brave also passed `node frontend/test/e2e/github-vault.mjs --scheduled --disable-during-check`. Pause the simulated S3 manifest read while the browser holds the verification lock, then switch Weekly to Off. The automatic deep check finished and the next sync ran a quick check. Both reports matched both backups, Off survived both reports and neither check wrote to storage providers.

## Keyboard and accessibility · A03 and D01

**Passed for the inspected controls** — Load the extracted ZIP in Chromium and Brave, one browser at a time on an isolated Linux X11 display. Use Orca 49.4 and AT-SPI 2.58.1 with speech output muted. Inspect generated utterances for a synthetic profile. Tab through setup, unlock the test vault, choose **All sites** with Enter, expand the test login, tab through actions and activate **Lock vault**.

Orca generated the site count, fictional domain, collapsed and expanded states, and names for copy, edit and delete controls. Neither synthetic password nor passphrase occurred in generated utterances. The lock action returned both browsers to unlock. This check did not confirm an audible lock announcement. The first parallel run could start only one reader. Sequential runs succeeded.

**Passed for sampled states** — In both browsers at 320 CSS pixels use axe-core 4.10.3 with WCAG 2.0, 2.1 and 2.2 A/AA rule tags. The setup, storage picker, S3, GitHub, vault, expanded login, editor, wallet sync, tools, settings, passkeys, import/export, vault backup, logout section, logout confirmation and unlock states returned no violations or incomplete checks. The scanner was loaded only in disposable test documents. These results cannot establish accessibility of every journey, keyboard sequence, theme or native browser surface.

## Local blockchain reruns · G01–G11

The owner deferred live blockchain transactions on December 19. Hardware connection and read-only physical checks remain open. These runs use a temporary local development build with a simulated wallet and no live transaction.

| Command | Observed result |
|---|---|
| `bun run test:wallet-race` | Passed. Two profiles preserved an in-flight edit, converged across 12 same-login cases, kept unrelated changes and restored without duplicate uploads. |
| `bun run test:wallet-backups` | Passed. Three GitHub fixture backups left the queue pending with zero wallet writes. A single explicit Hardhat publication confirmed all three revisions in both profiles. |
| `bun run test:publication` | Passed. Anvil and local SQLite recovered after restart, reconciled competing changes, rejected the wrong secret, mirrored a pending edit, restored with the cache offline and blocked a divergent history before submission. |

The hosted server and physical hardware wallet remain separate checks.

## Hosted staging, rejected requests and lost replies

- **Passed** — `bun run test:publication:turso` used the configured hosted Turso staging database, a loopback cache service, synthetic profiles and a local Anvil chain. Both concurrent edits were preserved through resolution. A fresh profile recovered the signing identity and rejected an unrelated secret. Automatic sync mirrored a pending edit without a wallet write. Stopping the loopback cache simulated loss of access. A fresh profile restored the confirmed data and a pending unrelated edit survived on the other browser. The test did not shut down the hosted database or broadcast on a live network.
- **Passed** — In frontend, `bun run test src/hooks/useBatchSubmission.integration.test.tsx` passed 19 tests. Simulated wallet rejection followed by an account change blocked retry. A disconnected wallet stopped later batches.
- **Passed** — In browser-extension, `bun test src/sync/publication.test.ts src/sync/protocol.test.ts` passed 24 tests. A lost response kept the original pending batch for retry. The retry preserved an edit made during upload. Unexpected acknowledgements and failed read-back did not authorize clearing the pending data.

## D02 · Manual address on a restricted tab

**Passed in Chromium and Brave** — Run `node frontend/test/e2e/login-fill.mjs` with KEYVAULT_DIST set to the extracted candidate. With chrome://extensions active, choose New login. The website field started blank and Add credential was disabled. Type the synthetic manual.example login and cancel. The original eight entries remained. Reopen the form, enter the same details and save once. All sites showed nine entries, the editor retained the chosen HTTPS address, and neither Fill nor Refresh page appeared on the restricted tab. The remaining linked-site and reconnection scenarios passed in the same run.

## A09 · Recovery after logout

**Passed in Chromium and Brave** — `frontend/test/e2e/protection.mjs` saved a fresh recovery code before logout on the extracted candidate. Logout cleared local and session storage and left zero remembered keys. Setup offered no recovery action. After creating a new vault with the same passphrase, the previous code failed to reset it. The new vault header stayed unchanged and the passphrase still unlocked the storage chooser.

## A12 · Site access after revocation

**Passed after reload in Chromium and Brave** — Run `node frontend/test/e2e/login-fill.mjs` against the extracted candidate, setting `KEYVAULT_BROWSER=/usr/bin/brave-browser` for Brave. In each disposable profile the synthetic HTTPS login initially offered Fill. The test switched the browser’s site access control to **On click**, verified the setting persisted, then reloaded the login page. Fill disappeared and the password input stayed empty. Behavior before the page reload and branded Chrome with this form remain open.

**A12 follow-up · reproduced on c1945ed** — In fresh Chromium, Google Chrome and Brave profiles, switch from On all sites to On click while a routed synthetic HTTPS password form is open. Return to the unchanged tab and reopen Vault from Settings. All three still showed Fill and a deliberate click filled the synthetic password through the existing listener. Reloading removed Fill in all three. No automatic submission was observed.

**Fix verified on the local build** — The new retained-listener unit test failed before the fix. Keyvault now checks current host grants and requires a matching isolated top-frame probe for restricted access. The 17 active-site tests and 47 mounted login form and vault list tests passed. The updated login-fill suite passed before and after reload in Chromium, Google Chrome and Brave on Linux. The replacement package results follow.

## Replacement package

Built from a clean Git archive of 9d12419 on Linux. Superseded package digests were c0958fb31506a5f07c7f207890f36cbd48a7eaa9d4890888fa994efcddea866d, 012cea264819d94e44d8e407eeba922f70d664f8dfeb67b670dfa31ede726589 (CRX and ZIP respectively). CRX3 signature verification passed with the same public key as 0.5.0. All 25 files matched the extracted ZIP. The other three CRX entries are directories.

- **Passed** — Run `node frontend/test/e2e/login-fill.mjs` with KEYVAULT_DIST pointing to the extracted ZIP. Repeat with KEYVAULT_BROWSER set to /usr/bin/google-chrome and /usr/bin/brave-browser. Chromium, Chrome and Brave all withheld Fill before and after page reload following site access removal. Matching, navigation and linked-site checks also passed.
- **Test fixture corrected** — Three passkey UI checks failed on 9d12419 because their browser mock omitted the permission API. Commit e84795c changed only the fixture. All 359 mounted tests passed locally. Check the [test run](https://github.com/lousydropout/keyvault/actions/runs/50519933827) and [security run](https://github.com/lousydropout/keyvault/actions/runs/50519933818) before release.
- **Passed in Chromium** — With KEYVAULT_DIST set to the extracted replacement, run `protection.mjs`, `passkey-popup.mjs` and `form-fields.mjs` under frontend/test/e2e. Confirm logout and recovery isolation, passkey denial and fallback, lock during approval, mapping preview and exact-origin reuse. These checks use isolated profiles and synthetic forms.
- **Passed in Brave** — The extracted replacement passed protection, passkey-popup, browser-import, otp-transfer and cloud-storage with synthetic data and simulated storage.
- **Local setup privacy** — Run `frontend/test/e2e/local-setup.mjs` on the same three browsers. In six isolated profiles, Playwright intercepted zero HTTP or HTTPS requests from extension load through two seconds after reaching the storage chooser, with and without a passphrase. This observation covers routed traffic during setup only. Provider connections require separate checks.
- **Passed in Chromium** — The replacement passed authenticators, browser-import and otp-transfer. Checks include HOTP counter advancement, passkey registration and fallback, an interrupted CSV import, conflict handling, QR transfer and duplicate prevention.
- **Passed in Chromium** — The extracted replacement passed the simulated cloud-storage and github-vault scenarios, including logout, recovery without remote writes, 0.5.0 migration and CSV restoration in a separate profile. [All seven jobs](https://github.com/lousydropout/keyvault/actions/runs/50519933827) and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50519933818) passed for e84795c.

## C06 · Weekly verification after restart

**Passed in Chromium and Brave** on the extracted 9d12419 candidate. Run `node frontend/test/e2e/github-vault.mjs --scheduled` with a simulated GitHub primary and two S3 backups. Select Weekly after a quick check, close the browser and reopen the same profile offline. Restore the simulated grants and reconnect. The first sync ran the due deep check and [reported matching histories](2026-12-19-recovery/weekly-restart.png). The next sync ran a quick check. Both used read-only requests. This exercises the first due check without waiting seven days.

## C08 and C10 · Interrupted recovery and access rejection

**Passed in Chromium and Brave** on the extracted replacement with `node frontend/test/e2e/github-vault.mjs --connections`. Each single-file selection was rejected. Changing modes cleared the selected key. Supplying both files completed the rehearsal. After restoring into a fresh profile, the second simulated S3 backup [returned HTTP 401 during import](2026-12-19-recovery/connections-access-lost.png). The saved provider configuration stayed unchanged and retry succeeded when access returned. No remote writes occurred. Live revocation remains open.

## H01–H05 · Message keys and contacts

**Passed in Chromium and Brave** on 9d12419 using `node frontend/test/e2e/github-vault.mjs --contacts`. In disposable profiles with simulated GitHub, viewing a public key made no clipboard writes. Clicking Copy public key wrote exactly the displayed public block once to a test clipboard. Both browsers passed contact restore, withdrawal of trust, historical signature checks, re-verification and deletion. The [hands-on checks](../releases/chrome-0.7.0-hands-on.md#browser-and-clipboard-checks) still cover the physical clipboard and native browser fallback.

**H05 replacement passed in both browsers.** Replace one signed message with a second from the same sender on the same synthetic mail page. The next scan cleared the original plaintext and sender selection. Decrypting the replacement required choosing the sender again and clicking Decrypt and verify. Restoring the original message repeated the reset. Neither plaintext appeared in the page.

**H05 scan limits passed in both browsers.** Six visible blocks exposed five selectable messages and a partial-scan warning. An armored message body over 262,144 characters was skipped. Replacing it with one normal message cleared the warning. A text node over 524,288 characters triggered the warning without offering decryption. This fixture exercises the page scanner on synthetic HTTPS content, without a live email account.

## D13–D14 · Restored cloud items

**D13 passed** on the extracted 9d12419 ZIP with Chromium and Brave. Run `node frontend/test/e2e/cloud-storage.mjs` and `node frontend/test/e2e/github-vault.mjs --cloud-items` against simulated S3 and GitHub. After restore, a unique body-only search returned no results. Clearing the search restored the title. An uppercase title fragment matched without displaying the body. Opening the note showed the edited value.

**D14 passed** in the same four browser and provider combinations. After restoring a 16×16 icon, choose a truncated copy containing only the 33-byte PNG header. The editor rejected it, kept the original preview, and cancellation preserved the original icon. Explicit removal then restored the domain initial. This covers a corrupt local replacement after recovery.

## D04 and D12 · Overlapping note edits and changed forms

Both scenarios passed in Chromium and Brave on the extracted 9d12419 package.

- **D04** — Run `node frontend/test/e2e/github-vault.mjs --note-edit`. Delay the simulated GitHub acknowledgement for a note-only change, save another note on the same login and release the reply. Both updates reached the provider. A clean profile restored the second note, original username and password, and the one-time code control.
- **D12** — Run `node frontend/test/e2e/form-fields.mjs`. Change both the name and ID of the synthetic account field. The stale mapping skipped it while the username filled. Rebind the account field and test all three matches without filling. After saving, Fill used the new target. A new login inherited the updated target without copying the previous account value, username or password.

### D08 · Moving the target tab during Fill

Google Chrome, Chromium and Brave each passed all 14 Fill and permission checks on the extracted 9d12419 package with `node frontend/test/e2e/login-fill.mjs`. Pause field discovery, move the intended tab to another window and activate a different tab on the same origin in the original window. After discovery resumes, neither password field receives a value and the panel sends no password. Move the original tab back and explicitly request Fill again. Only that new request delivers the password.

### D03 · Generated passwords on the clipboard

On extracted 9d12419, Chromium and Brave passed the extended `node frontend/test/e2e/clipboard.mjs` check on isolated X11 displays. Generate kept the password masked and left the clipboard alone. Copy placed the selected generated password on the clipboard. Regenerating left that copy unchanged. Lock removed the copy control.

## B14 and C05 · S3 reconnect and checkpoint mismatch

Chromium and Brave passed on extracted 9d12419 with `node frontend/test/e2e/cloud-storage.mjs`. Simulate HTTP 403 during reconnect, verify the object map stays unchanged and retry with access restored. After logout, supply a signed checkpoint newer than the simulated bucket snapshot. Restore rejects it with a checkpoint mismatch. Returning the bucket to the current revision lets the same key and checkpoint restore the login. This tests denial and retry without expiring a live AWS key.

## C15 · Missing and damaged S3 objects

On the same build in Chromium and Brave, return HTTP 404 for encrypted objects, then HTTP 200 with a damaged body. Each attempt stopped with a distinct error. Neither the stale snapshot above nor either object failure saved a vault key, primary configuration or pending logins. No S3 PUT requests occurred during those attempts. Removing the fault restored the login, contacts, note and icon.

With the endpoint offline, select only the signed checkpoint and provide synthetic S3 settings. Restore stays disabled. Selecting the checkpoint as the key produces a file error. Selecting the original vault backup enables Restore and clearing the file disables it again. Neither browser attempted an S3 request during these steps.

## F02 · Overlapping browser imports

Chromium and Brave passed with `node frontend/test/e2e/browser-import.mjs` on extracted 9d12419. In two independently unlocked panels of the same disposable profile, preview updates to the same login. Include an unrelated new login in the first batch. Confirm the second panel first. Confirming the older preview then displayed the vault-changed warning and left the encrypted queue unchanged. A fresh preview classified the second panel's password as a duplicate and the unrelated login as new. This covers a local conflict, without provider sync.

Choosing **Keep both as separate logins** on a fresh conflict also passed. A new file containing each distinct password once showed two duplicates and disabled Review changes.

For the provider case, run `node frontend/test/e2e/github-vault.mjs --import-during-sync` on extracted 9d12419. Chromium and Brave passed. Hold the simulated GitHub reply after accepting a note edit. Import a replacement password for that login and a second login together. Release the reply after local confirmation. One additional commit delivered both changes. A fresh profile restored both passwords, the note and the authenticator setup.

## Replacement permission prompts

On Linux, load the extracted 9d12419 files into disposable Google Chrome 159.0.8154.112 and Brave 159.1.101.66 profiles. Use the extension panel's permission API with real browser dialogs on isolated X11 displays and block external hostname resolution. This isolates browser grants from provider authorization.

| Request | Chrome | Brave | Observed in both |
|---|---|---|---|
| Optional favicon | [Prompt](2026-12-19-recovery/9d12419-chrome-favicon.png) | [Prompt](2026-12-19-recovery/9d12419-brave-favicon.png) | Deny left access off. Allow granted access. Removing it succeeded. |
| Optional HTTPS access to objects.example.test | [Prompt](2026-12-19-recovery/9d12419-chrome-host.png) | [Prompt](2026-12-19-recovery/9d12419-brave-host.png) | Deny left access off. Allow granted access. The browser rejected programmatic removal as required access. Setting Site access to On click in extension details removed the grant. |
| Optional idle | No prompt | No prompt | Request succeeded and removal cleared access. |

Check each transition with `chrome.permissions.contains`. The packaged manifest includes HTTPS content scripts, optional HTTPS origins, required GitHub API access and no native messaging permission. The bundle mentions `sendNativeMessage` in browser API argument metadata only. No extension source calls it.

## Cloud request privacy

Chromium and Brave passed both commands on the extracted 9d12419 package with disposable profiles and intercepted requests.

- `node frontend/test/e2e/github-vault.mjs --backups` exercised a GitHub primary, two S3 destinations, a failed backup, retry and independent restores.
- `node frontend/test/e2e/github-vault.mjs --import-during-sync` exercised a delayed write, password replacement, new login and fresh restore.

Seed synthetic cookies for the GitHub API and S3 origins. Inspect headers, URLs and bodies before the simulated providers reply. GitHub API requests carried the expected bearer authorization. S3 requests carried signed authorization. Neither sent cookies or referrer headers. The tests rejected selected plaintext login markers and checked that the other provider's test secrets were absent. These checks cover the exercised requests and known markers. They cannot establish what a provider retains or cover every extension network path.

The [GitHub client](../../browser-extension/src/github/api.ts) and [S3 transport](../../browser-extension/src/storage/http.ts) omit browser credentials and reject redirects. A provider still sees connection metadata, request paths, sizes and timing. S3 also receives an access key ID and any temporary session token. Use a trusted endpoint.

Both browsers also passed the full `node frontend/test/e2e/github-vault.mjs` scenario with the same checks, including migration from signed 0.5.0 history and fresh restore after CSV import. The [extension security model](../../memory-bank/security/encryption-model.md) distinguishes profile protection, provider authorization, vault recovery and plaintext shared with websites.

## Wallet and optional server requests

Chromium and Brave passed `node frontend/test/e2e/automatic-sync.mjs --packaged` on the extracted 9d12419 build. Use disposable profiles, a synthetic wallet address and a test hostname intercepted by Playwright. Relay the sync endpoint to the loopback SQLite service only. Simulate blockchain responses. This exercises the release build's HTTPS URL validation without contacting a public chain or testing a production TLS deployment.

An invalid URL containing a token and an unavailable server both left sync off. Enabling sync sent a signed read. Encrypted edits reached the server and appeared in a second profile after server restart. Both profiles disconnected. The test observed only eth_call for blockchain reads. Neither the wallet requests nor sync requests contained the synthetic login, password, website or local passphrase in plaintext. The sync requests omitted seeded browser cookies, referrers and HTTP Authorization headers. Request bodies included vault identifiers and proofs.

The [privacy policy](../../PRIVACY.md#blockchain-and-optional-server-sync) and [store disclosures](../releases/chrome-0.7.0.md#chrome-store-permission-disclosures) now describe the wallet network calls and opt-in server. The [security model](../../memory-bank/security/encryption-model.md) distinguishes browser unlock material, the vault backup and provider access. These internal checks cover the named flows and synthetic markers. They do not establish provider retention practices.

## Settings and backup warnings

Google Chrome and Brave passed on extracted 9d12419. Run `node frontend/test/e2e/github-vault.mjs --backups` with KEYVAULT_DIST set to the extracted package and KEYVAULT_BROWSER set to the browser executable. Set KEYVAULT_LOAD_CDP=1 for Chrome. Both runs used disposable profiles and simulated storage.

- [Settings](2026-12-19-recovery/settings-collapsed.png) kept passkeys, icons, import/export, key backup and logout collapsed. Enter opened logout review, Cancel received focus, the destructive action required acknowledgement and Escape dismissed the dialog.
- Sync opened with GitHub marked primary. Simulate HTTP 401 for the second S3 backup. The collapsed backup group showed Needs attention. The [expanded report](2026-12-19-recovery/verification-unreadable.png) identified the affected endpoint, explained the unknown count and suggested checking connectivity and access. It offered no overwrite shortcut for an unreadable copy. Restoring access and retrying updated that copy. Both backups then restored independently with GitHub offline.
- These screens fit at 320, 360 and 480 CSS pixels without document-level horizontal overflow. Screenshots show Google Chrome at 360 CSS pixels.

## Browser zoom and keyboard activation

[Compare Google Chrome (top) and Brave (bottom) at 200% zoom](2026-12-19-recovery/zoom-200.png). The five columns show protection setup, storage selection, S3, GitHub and unlock. Both Linux browsers passed on extracted 9d12419.

1. Open the packaged panel document as an extension tab in a disposable profile. Start at 640 × 820, then use Ctrl and Plus until the browser reports 200% zoom. Verify a 320 × 410 CSS pixel viewport.
2. Fill synthetic passphrase fields, press Space on the acknowledgement and Enter on Encrypt local vault. Use Enter to select S3, go Back, select GitHub and lock the vault.
3. Check document width and the horizontal bounds of each rendered button, input, select, link and summary. No control extended outside the viewport. The document occupied 315 CSS pixels with a scrollbar. Review the full-height captures for clipped labels. The S3 example URL extends past its input's visible width.

The initial screenshot tool captured only the top-left portion at double zoom. Repeating with the browser's full content bounds captured the complete document. These checks cover keyboard activation of targeted controls. Tab order and the docked side panel require separate checks.

## Docked panel keyboard order

On extracted 9d12419 in disposable Linux X11 profiles, open the actual side panel via a user gesture and `chrome.sidePanel.open`. Start with focus on Passphrase, then use native Tab events. Repeat to the last control and reverse with Shift+Tab. Check the focused element and its bounds at every step.

Both [Google Chrome at 360 × 711](2026-12-19-recovery/docked-chrome.png) and [Brave at 417 × 715](2026-12-19-recovery/docked-brave.png) followed the same 12 stops. The sequence was Passphrase, No passphrase, unlock frequency, new passphrase, reveal, confirmation, reveal, show recovery code, copy recovery code, acknowledgement, Privacy policy and Encrypt local vault. The reverse order matched exactly. Both browsers scrolled focused controls into view and moved focus outside the document at either end. The screenshots show focus on Show recovery code without revealing the code. This covers initial setup only.

## E06 · Overlapping HOTP requests in one browser profile

Ran `node frontend/test/e2e/hotp-panels.mjs` against extracted 9d12419 in Chromium and Brave. Both passed the initial corrected run and three repeats each. Two extension pages generated a synthetic code from the same starting counter. The test paused each calculation before persistence, let one panel finish, then resumed the stale request. Only the first panel displayed the code. The other reported that it could not advance the counter. After closing both panels and unlocking again, the next code matched counter one.

This exercises shared local storage. Two disconnected devices can independently use the same counter. Keep the separate device check open and sync before switching devices.

## E06 · Independent offline profiles

On Linux with extracted 9d12419, run `node frontend/test/e2e/github-vault.mjs --hotp-race --keep-local` and repeat with `--keep-remote` instead. Both variants passed in Chromium and Brave against simulated GitHub storage.

Both offline profiles displayed the same first code. One advanced again. After reconnecting, the first writer synced and the second stopped for review without writing. In each run we deliberately chose the lower counter, once locally and once remotely. The warning identified two as the highest known next counter. A fresh restore generated the code for counter two in all four runs.

Conflict resolution preserves the highest verified counter for the same factor. It cannot prevent two offline profiles from issuing the same code. The [guide](../guide/keyvault-user-guide.md) explains this limitation. The [physical handoff](../releases/chrome-0.7.0-hands-on.md) remains open.

## Illustrated guide review · first pass

Compared the [journey inventory](../guide/flows.md) with the [guide](../guide/keyvault-user-guide.md), extension control labels and packaged test scripts. This is a text review. It does not establish that screenshots, PDFs or physical handoffs are current.

- A01–A12. Checked setup, protection, recovery, logout and restricted tabs against protection and login-fill. Added the profile ID check, cancellation, permission denial and wrong-passphrase retry.
- B01–B05, B07–B15 and C01–C16. Checked provider setup, conflict choices, checkpoints, backup verification, reconnect and connections files against github-vault and cloud-storage. Added exact verification controls, cancellation and guidance for failed access and changed histories. B06 remains excluded.
- D01–D15. Checked login and note controls, site actions and field mappings against the panel components, login-fill and form-fields. Clarified search reset, destination checks between steps, stale edits, mapping repair and note deletion.
- E01–E12. Compared the OTP editor, transfer and scanner controls, passkey modes and removal rules with authenticators, otp-transfer, passkey-popup and the HOTP race checks. Added recovery steps for capture denial, stale counters, manual activation and restored passkeys. Physical camera and device checks remain open.
- F01–F05. Checked browser-import, settingsFiles and SensitiveExport against the guide. Corrected mobile transfer labels and documented both transfer directions and immediate JSON import. In mobile, bun run test passed all 84 tests, bun run typecheck passed and bun run test:transfer passed the encrypted extension-to-mobile round trip. Physical phone testing remains open.
- G01–G11 and H01–H07. Checked discovery, manual backups, publication recovery, automatic sync, key sharing, contact verification and page detection against extension controls. Clarified which failures require a stop and how to review publication status. This review involved no transaction. Hardware discovery remains open.
- Checked 152 local Markdown references across both READMEs, the browser guide and journey inventory. No missing paths or unresolved heading fragments were found. This check excluded external URLs and PDF rendering.
- M01–M06. Compared mobile setup, login editing, provider selection, save/update confirmation and restore instructions with the preview UI and Android provider. Updated transfer paths for 0.7.0 and documented review cancellation and skipped entries. All 162 local references passed after including the mobile guide. The three embedded mobile screenshot paths also exist. This completes the first text pass across the inventory, excluding deferred B06. Physical OS behavior, screenshots and final PDFs require separate verification.

## Illustrated guide artifacts

Refreshed 12 PNGs using disposable Chromium profiles on extracted 9d12419. Capture runs for browser-import, otp-transfer, github-vault (default, HOTP conflict and two simulated S3 backups), automatic-sync --packaged and authenticators exited successfully. Temporary capture hooks recorded the login draft before authenticator entry, the locked panel, a synthetic TOTP, import settings and the empty restore file selectors. Storage selection and passkey approval matched the existing illustrations.

Rendered the [Chrome guide](../../output/pdf/keyvault-user-guide.pdf) and [mobile guide](../../output/pdf/keyvault-mobile-user-guide.pdf) and reviewed page contact sheets. Kept the import comparison table together and enlarged panel images. Confirmed all 15 Chrome and seven mobile section titles in extracted text. Validated 35 internal links across 31 Chrome pages and 52 across seven mobile pages. Mobile images remain preview examples. These PDF checks do not establish physical device behavior or external link availability.

## Candidate disclosures and upgrade instructions

Compared the README, upgrade steps, privacy policy, release notes and store draft with the packaged 0.7.0 manifest. Both CRX and ZIP passed `sha256sum -c keyvault-chrome-0.7.0.sha256`. The ZIP declares four required permissions (storage, sidePanel, activeTab and scripting), two optional permissions (idle and favicon), GitHub API host access, optional HTTPS host access and three top-frame HTTPS scripts. Each permission has a draft justification. The host explanation now includes opt-in local page message detection. The policy distinguishes immediate encrypted login import from CSV review.

Checked 205 local references including the release checklist. The documentation check covers repository drafts. It does not confirm the contents of a live store form or authorize publication.

## S3 backup with an S3 primary

On Linux in Chromium and Brave, run `node frontend/test/e2e/cloud-storage.mjs --s3-backup` with KEYVAULT_DIST pointing to extracted 9d12419. The fixture simulates both storage hosts and browser grants. A synthetic login was saved on the primary, copied to another host and edited after backup setup. Reopening Additional backups showed the secondary was up to date. After checkpoint download and logout, the test blocked the primary and restored from the second host with the original key and secondary checkpoint. Both browsers recovered the original login, password and later note. Every HTTPS request during restore was a GET to the secondary. Both object maps remained unchanged. This checks C02 and C14 after a local reset. Live service and physical computer recovery remain separate.

## C03 · Backup committed before connection loss

Ran `node frontend/test/e2e/cloud-storage.mjs --s3-backup --lost-reply` in Chromium and Brave on Linux with extracted 9d12419. The synthetic second S3 endpoint stored the edited manifest and updated its ETag, then reset the connection before sending the response. The primary remained verified and the secondary showed **Needs attention**. **Back up now** returned it to **Up to date** with zero PUT requests and unchanged remote objects on both hosts. After logout the recovered login included the edit, using only GETs to the secondary. This simulates the lost response, without interrupting live infrastructure.

With extracted 9d12419, the same test without `--lost-reply` passed in Chromium and Brave. A simulated 404 on secondary S3 object reads triggered **Needs attention** during deep verification. After restoring access, a quick check preserved the previous full-read warning. Only the next successful deep check returned **All backups match**. Both browsers then restored from the backup with the primary offline.

## A02 unpacked upgrade

Chromium and Brave on Linux passed `node frontend/test/e2e/unpacked-upgrade.mjs` using the local 0.5.0 and 0.7.0 release ZIPs. For Brave set `KEYVAULT_BROWSER=/usr/bin/brave-browser`. The test seeds a synthetic pending login in a disposable profile, encrypts it through 0.5.0, closes the browser and replaces the unpacked files in place. Both browsers retained the ID and showed the pending username after unlocking 0.7.0. The pending record remained sealed. Loading the same candidate from another directory gave a different ID, fresh setup and no pending records. The first Chromium run stalled querying the worker during replacement. The test now checks the manifest in the loaded panel. Store-managed upgrade remains open.

**C01 passed** in the same upgrade rehearsal in both browsers. Cancel the first key download, reopen it, enter the local passphrase and confirm. Exactly one `encryption_key.json` downloaded. Its key matched the synthetic key originally seeded in 0.5.0.

## F04 encrypted login export

On Linux, `node frontend/test/e2e/authenticators.mjs` passed on extracted 9d12419 in Chromium and Brave. The packaged UI exported a synthetic login with a password, HOTP and a software passkey. After deletion, an altered file was rejected. Importing the intact file twice restored one login and skipped one duplicate. The password matched, the next HOTP was correct and the new sign-in signature verified against the public key recorded at registration. Both runs used the same vault key within a disposable browser profile. A physical second-device transfer remains open.

## F01 and F03 Brave CSV round trip

Passed with extracted 9d12419 in a temporary Brave 159.1.101.66 profile on Linux under Xvfb. Browser sync was disabled. The test used one synthetic login with a note and a comma in the password.

1. In Keyvault, choose **Settings → Import and export → Export unencrypted CSV**. Download after confirming the local passphrase.
2. At `brave://password-manager/settings`, choose **Select file** and import the CSV. [Brave reported one password imported](2026-12-19-recovery/brave-import.png).
3. Choose **Download file** in Brave and save to a different filename. Delete only the test login in the disposable Keyvault vault and confirm zero remaining logins.
4. In **Import from Chrome or Brave**, select Brave and load the second file. Review and confirm. [Keyvault reported one new login, zero updated and zero skipped](2026-12-19-recovery/keyvault-reimport.png).
5. Open **Edit login** and compare the username, password and note with the original. All three matched. Both plaintext test files were removed.

The [seven CI suites](https://github.com/lousydropout/keyvault/actions/runs/50531901980) and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50531901974) passed at cab182c. The desktop Brave round trip and subsequent JSON checks ran separately.

## A10 and F04 interrupted file operations

Chromium and Brave passed `node frontend/test/e2e/cloud-storage.mjs --interrupt-export` on extracted 9d12419 on Linux with simulated S3. The fixture delayed delivery of the encrypted password-only CSV payload inside JSON. Navigating away from Settings and locking the vault each prevented the delayed download. A fresh export after unlock produced exactly one download. After deleting the synthetic login and syncing, the fixture held the JSON file read across lock and unlock. Releasing the old read left the vault empty. A fresh import added exactly one login. These checks stop before any OS save dialog.

## A10 native Save dialog

On Linux under Xvfb, Brave and Chromium ran extracted 9d12419 in disposable profiles with prompting enabled and browser-managed downloads. Confirm a synthetic CSV export with the local passphrase. While the native Save dialog is visible, trigger the panel’s Lock vault button programmatically and wait for Unlock Keyvault. In both browsers the dialog remained open. Accepting wrote one CSV containing the synthetic password. Repeating with Escape wrote no CSV. The test removed temporary profiles and files. The guide now explains when to cancel in the browser. This test covers a browser-owned download after confirmation, separately from the pending operations above.

## C08 and C09 native recovery dialogs

Passed in headed Brave and Chromium on isolated Linux X11 displays with extracted 9d12419. For this manual variation of `github-vault.mjs --connections`, use a simulated GitHub primary and two simulated S3 backups. Keep one valid encrypted connections export. Enable browser download prompts, request a second export and press Escape in the native Save dialog. In **Verify backups → Recovery rehearsal**, open each empty file picker and press Escape. Both inputs remained empty. A single file was insufficient. Selecting both original files completed the rehearsal, then a fresh profile restored the login and all three destinations after closing the source profile. No remote writes during recovery. This checks dialog dismissal and recovery, without claiming the browser reports file retention to the extension.

## C15 wrong key and changed connections file

Passed on extracted 9d12419 in Linux Chromium and Brave with `node frontend/test/e2e/github-vault.mjs --connections`. After closing the source profile, supply a different valid synthetic vault key with the original connections file. Review was blocked. Supply the correct pair, review, then replace the connections file with a damaged copy. The restore action disappeared and another review rejected the file. The target retained no primary configuration and made zero HTTPS requests through both failures and the subsequent valid review. Only after explicit verification did the correct files restore the login and all three simulated destinations.

## C03 first backup unavailable

Linux Chromium and Brave passed `node frontend/test/e2e/github-vault.mjs --first-backup-offline` twice on extracted 9d12419, with the final run explicitly checking the deep report label. Simulate HTTP 403 from the first S3 backup while creating a login. The GitHub primary and second S3 backup advanced to revision 1. After access returned, **Back up now** wrote only to the first backup, once per path with exactly one manifest write. The healthy backup remained unchanged. Deep verification reported **All backups match**. The existing `--backups` case exercises a 401 on the second backup.

## B11 rejected GitHub token

Passed in Linux Chromium and Brave on extracted 9d12419 with `node frontend/test/e2e/github-vault.mjs --expired-token`. After initial setup the simulated GitHub API rejected the original token with HTTP 401. Adding a login left one change waiting. Disconnecting and trying the rejected token again retained the pending change without writing. A replacement token synced the change once. Locking, unlocking and syncing again retained the login without duplicate writes or further use of the rejected token. Neither token was visible in local storage as plaintext. Live token expiry remains untested.

## B15 destination identity during reconnect

Passed on Linux Chromium and Brave with extracted 9d12419. The extended `github-vault.mjs --expired-token` test used simulated replies for a different owner, a same-name repository with a different numeric ID, a fork, a changed default branch and an archived repository. All five reconnect attempts stopped with a visible explanation. The encrypted primary configuration and pending queue remained byte-for-byte unchanged. No new remote commit was made until the original destination returned. The queued login then synced once. No live repository settings were changed.

## B12 interrupted migration

Passed in Chromium and Brave on Linux with extracted 9d12419 and `node frontend/test/e2e/github-vault.mjs --interrupt-migration`. Start with the signed, empty 0.5.0 test snapshot. Reset the simulated GitHub connection before applying the branch update. Sync paused and the original snapshot remained at the branch tip. On retry, apply the update but drop its response. Sync paused again. A further sync verified the new format. Closing the source profile and restoring with the original key confirmed exactly one published migration commit across all attempts. This counts branch updates, not unpublished Git objects. Live interruption remains untested.

## C04 updates after backup removal

Passed on Linux Chromium and Brave with extracted 9d12419 using `node frontend/test/e2e/github-vault.mjs --backups`. Cancel removal once, then stop the second simulated S3 backup. Edit a login note. The retained backup received no requests from that browser while GitHub and the active backup advanced to revision 2. After closing the source browser and blocking GitHub, clean profiles restored independently using only GET requests to the selected destination. The active copy included the new note. The stopped copy retained the earlier login without the note. This checks application behavior, not a live bucket’s retention policy.

## G11 wallet to S3

Passed with extracted 9d12419 in Linux Chromium and Brave via `node frontend/test/e2e/github-vault.mjs --wallet-to-s3`. Seed a disposable wallet profile with a saved login and a separate pending login. Move to simulated S3, download the checkpoint and close the source profile. The initial test omitted checkpoint selection and restore stayed disabled. Supplying the key and checkpoint in a clean profile restored both usernames. S3 objects were unchanged by recovery. No live transactions or hardware were involved.

### GitHub rehearsal startup in CI

[Tests run 50534460878](https://github.com/lousydropout/keyvault/actions/runs/50534460878) timed out waiting for a service worker before independent edits began. The harness now obtains the installed ID from the extensions manager or the CDP installation response and reads storage from a trusted extension page. No extension code changed.

On Linux with extracted candidate 9d12419, run `node frontend/test/e2e/github-vault.mjs` separately with no arguments, `--independent`, `--wallet-to-s3`, `--connections` and `--scheduled`. All five passed in both Chromium and Brave with simulated providers, including reopening a persistent profile and restoring into fresh profiles. Hosted CI still needs confirmation.

Google Chrome 159.0.8154.112 on Linux also passed `--independent`, `--wallet-to-s3`, `--scheduled`, `--connections` and `--interrupt-migration` with the same extracted candidate and simulated providers. Set `KEYVAULT_LOAD_CDP=1 KEYVAULT_BROWSER=/usr/bin/google-chrome` for these runs. The interrupted 0.5.0 upgrade published exactly one migration commit despite a lost response.

[Backup recovery walkthrough](2026-12-19-demos/backup-checks.mp4) · 24 seconds, captioned stills from the same Chrome run configuration with `--backups` and `PANEL_SCREENSHOTS` set. One simulated S3 destination failed while the other stayed current. After access returned, retry brought both to revision 1. Quick and deep checks matched GitHub. The test also restored each backup independently with GitHub offline and observed no remote writes. This uses synthetic data and does not establish live provider availability.

### Shared profile checks and edit conflicts

With extracted 9d12419 on Linux, Chrome, Brave and Chromium each passed `browser-import.mjs`, `otp-transfer.mjs`, `cloud-storage.mjs` and `github-vault.mjs --scheduled` under `frontend/test/e2e/`. The 12 runs used synthetic records, temporary profiles and intercepted provider requests. They covered quota rejection and retry, duplicate QR import, S3 reconnect and restore, and a due weekly check across restart.

Chrome also passed all four `github-vault.mjs --edit-delete` combinations of `--delete-first` or `--edit-first` with `--keep-local` or `--keep-remote`. Each preserved the unrelated login across the offline restart and conflict decision.

The first Chrome `--contacts` run on 2ddeb6c failed at the final plaintext check because the test referenced a removed worker handle. Reading the same extension storage through the panel retains every marker assertion. The corrected `github-vault.mjs --contacts` passed in Chrome, Brave and Chromium, including trust withdrawal, historical signatures, re-verification, deletion and restore. All three also passed `cloud-storage.mjs` with each of `--interrupt-export`, `--s3-backup` and `--s3-backup --lost-reply`.

Additional Chrome runs passed with `github-vault.mjs` for `--cloud-items`, `--expired-token`, `--first-backup-offline`, `--import-during-sync`, `--note-edit`, `--scheduled --disable-during-check` and both `--hotp-race` choices (`--keep-local` and `--keep-remote`). These simulated runs use the same extracted package. They do not replace physical device checks.

### Backup accessibility follow-up

On Linux with extracted 9d12419, Chrome and Brave each completed 18 axe-core 4.10.3 scans at 360 CSS pixels in the simulated `github-vault.mjs --backups` scenario. The 16 distinct states include unreadable storage, isolated failure, retry, quick and deep results and both independent restores. No sampled WCAG A/AA violations or incomplete results were reported. Manual screen reader and keyboard checks remain separate.

[Hosted run 50535917308](https://github.com/lousydropout/keyvault/actions/runs/50535917308) reproduced the stale contact-test handle at line 157. The fix is in 0a65c35.

The repeatable scan passed 60 checks per browser on the same package. In each browser, `github-vault.mjs --backups` sampled 18 checkpoints at 320, 480 and 360 CSS pixels, including repeat visits. At 320 pixels `browser-import.mjs` checked four CSV screens and `otp-transfer.mjs` checked two authenticator screens. All 120 scans completed without violations or incomplete checks. The 360-pixel checks repeat the initial sample above.

To repeat, set `KEYVAULT_AXE_SOURCE` to the absolute path of `axe.min.js` from a separate axe-core 4.10.3 installation. Set `KEYVAULT_DIST` to the extracted ZIP and `KEYVAULT_BROWSER` to the Chrome or Brave executable. Set `KEYVAULT_LOAD_CDP=1` for Chrome only. Run each command with `node` from the repository root using the `frontend/test/e2e/` script path. The optional helper verifies the scanner digest and logs only screen labels, widths, rule IDs and counts. The scanner runs in disposable extension documents and ships outside the package.

### S3 keyboard focus under the navigation bar

On extracted 9d12419 at 320 × 760, both Chrome and Brave failed the keyboard assertion in `node frontend/test/e2e/cloud-storage.mjs --s3-backup`. After a failed deep check and a quick check, Shift+Tab to S3 vault left 13 of 70 pixels visible. The sticky navigation covered the rest. Axe reported a target-size violation. Reserving scroll padding for the navigation and focus ring passed the same assertion and scan on a local Chrome build in Chrome, Brave and Chromium.
**Passed on extracted 889eb11.** Chrome, Brave and Chromium passed the keyboard regression, axe scan and restore after a missing backup object. Chrome and Brave each also passed the 60 scans above, five S3 restore and reconnect error scans, and 39 checks in `github-vault.mjs --connections`, including denied access and retry. All 211 automated scans reported no violations or incomplete results. Counts include repeated visits and multiple widths. See [current package identity](2026-12-19-candidate.md#package-identity).

### 889eb11 package comparison and wallet reruns

**Passed.** Compared the extracted Linux release files against 9d12419. Substituting the new CSS filename in the old dashboard bundle and panel HTML, and removing only the new root scroll padding rule from the new CSS, produced identical content across all 25 files. The manifest, provider code and permissions were unchanged. This comparison covers the change since the prior candidate.

**Passed.** Point `KEYVAULT_DIST` at the extracted ZIP and run `installation.mjs`, `local-setup.mjs`, `login-fill.mjs`, `form-fields.mjs`, `passkey-popup.mjs` and `automatic-sync.mjs --packaged` under `frontend/test/e2e/` with Node in Brave and Chromium. Both passed site access revocation, field mapping, popup handoff and opt-out. The packaged sync service received encrypted edits and signed reads without ambient credentials. Run automatic sync one browser at a time. The first parallel Brave run could not bind local port 8787. Its isolated rerun passed.

**Passed in a development build from the same extension source.** Repeated `bun run test:wallet-backups` then `bun run test:wallet-race` on local Hardhat with synthetic accounts. Three GitHub fixture backups made zero wallet writes. One explicit publication confirmed all three revisions in both profiles. The 12 same-login cases, unrelated changes and fresh restore passed. No live transaction was attempted.

**Passed on extracted 889eb11.** Brave and Chromium completed `protection.mjs`, `credential-memory.mjs` and `hotp-panels.mjs`. Lock and recovery checks passed. After garbage collection the idle list retained usernames but no synthetic password or note markers. Two panels issued a single HOTP code and persisted one advance. Chrome and Brave each passed `github-vault.mjs --hotp-race` with both `--keep-local` and `--keep-remote`. Disconnected profiles can issue the same code. Both conflict choices preserved the higher counter after restore.

### E10 browser passkey handoff

**Passed on extracted 889eb11** in Linux Chrome, Brave and Chromium. Run `node frontend/test/e2e/passkey-popup.mjs` with the extracted package and browser settings above. The synthetic site registered a Keyvault passkey, then used **Use browser instead** for registration and authentication with a disposable virtual platform authenticator. The browser returned a different credential ID. Each assertion verified against its own registration key, challenge, origin and user verification flags. The manual [Brave fallback check](../releases/chrome-0.7.0-hands-on.md) remains open for the real OS prompt.

### E02 camera and tab capture

**Passed on extracted 889eb11.** Run `node frontend/test/e2e/otp-transfer.mjs` in Linux Chrome, Brave and Chromium. A simulated permission denial left the queue unchanged. Retry decoded a synthetic YUV video through the browser camera API and ended the track before review. The [public test image](2026-12-19-demos/synthetic-hotp.gif) displayed the expected account and counter 42. Discarding the preview saved nothing. Simulated tab denial, cancellation and navigation back to Settings left the queue unchanged and released acquired tracks. The Settings group stayed open. A subsequent synthetic tab scan still worked. The 320-pixel accessibility checks returned no violations or incomplete results.

The [hands-on steps](../releases/chrome-0.7.0-hands-on.md#e02--camera-and-tab-sharing) cover physical camera permission, camera indicators and the native tab picker separately. Keep those results open.

### Keyboard, zoom and Orca on 889eb11

**Passed on Linux Chrome and Brave** with the extracted ZIP in disposable X11 sessions. Repeated the docked setup route above. All 12 controls and 11 return stops were visible without horizontal overflow. At 200% zoom the setup, storage picker, S3, GitHub and locked panel documents fit 320 × 410 CSS pixels. No visible control extended past the horizontal viewport.

Ran Orca separately for each browser after simultaneous screen reader launches conflicted. Each sequential run reached the fictional login by keyboard, expanded it and locked the vault. Orca logs included the site, copy, edit, delete and lock labels. No synthetic password, passphrase or note marker appeared. These are generated speech checks with audio and braille disabled.

### Interrupted password copy

**Passed on extracted 889eb11.** Run `node frontend/test/e2e/clipboard.mjs` on isolated Linux X11 displays in Chrome, Brave and Chromium. Hold the synthetic login read until the user switches to Settings or locks the vault. Both interruptions left the previous username on the clipboard. After unlocking, a new explicit copy succeeded. Locking after a completed copy left the generated password on the clipboard as described in the user guide. This checks cancellation before a clipboard write begins.

**Fill interruption passed in the same three browsers.** Return to Vault after unlocking. On a synthetic HTTPS password form, hold the login read after field detection and switch to Settings or lock before releasing it. After returning to Vault or unlocking, the form stayed empty and the extension sent zero fill messages. One new click sent exactly one message and populated the expected password. No form was submitted.

### Candidate review reruns

Chrome and Brave passed `github-vault.mjs --contacts` and `--independent` on extracted 889eb11 with simulated GitHub. Both retained trust decisions through restore, rejected tampered imports and kept browser storage empty after logout during a delayed GitHub acknowledgement.

The [KV-06 test](../../contract/test/Validation.ts) referenced by the December 18 remediation was present locally but absent from the candidate commit. The patch was tracked. The candidate CI results therefore exclude these five checks. With the previously untracked test included, `bun run test:contract` passed 42 cases locally, including all five Hardhat dependency resolutions. This changes test coverage only.

### Hosted Hardhat coverage and browser timing

The [contract job on aa4f4b1](https://github.com/lousydropout/keyvault/actions/runs/50539620712/job/155944248312) passed 42 tests including KV-06.

[Chromium on d5a46a9](https://github.com/lousydropout/keyvault/actions/runs/50538689505) timed out waiting for the passkey dialog before the delete-first conflict scenario. The popup can install the WebAuthn hook before the panel connects. The test now waits for the actual panel port to report ready for the synthetic origin before requesting a passkey. It still requires the panel dialog, Deny and NotAllowedError. This addresses a timing assumption in the test. The log alone does not establish which window received the original request.

On Linux with extracted 889eb11 and simulated GitHub, Chrome, Brave and Chromium each passed `node frontend/test/e2e/github-vault.mjs --edit-delete --delete-first --keep-remote`. The remote deletion won and the unrelated login survived offline restart. No extension files changed.

### Release scope change and Tools menu

Vincent deferred physical checks and messaging. The landing-site session owns the website. Candidate 889eb11 is superseded. H01–H07 no longer gate release. The Chrome build excludes messaging navigation, contact management, page scanning, the decryption worker and public-key publication. Existing record formats remain supported. The package check rejects the removed assets, UI strings and content-script actions.

On Linux, the panel walkthrough lost its Tools menu after a simulated wallet backup in Brave and Chromium on 889eb11. The first build without messaging reproduced it with New login. A queued scroll could dismiss the menu even when its sticky trigger stayed in place. The menu now checks trigger position before closing on scroll. The navigation regression exercises a stationary trigger. Both browsers passed the revised panel walkthrough at 320, 360 and 480 pixels.

Local tests on the revised source passed 854 extension unit cases and 359 mounted UI cases. These totals include development-only tests. A new GitHub history fixture preserved a synthetic keypair, contact and untrusted revision through a login write and restore with the original backup. No selected plaintext markers appeared in remote files. Chromium passed simulated GitHub and S3 rehearsals on the extracted preliminary ZIP. These checks do not establish live access or physical recovery.

### Authentication merge

Merged db3cd97 into [c02ebc7](https://github.com/lousydropout/keyvault/commit/c02ebc7). On Linux, extract a clean Git archive, run `bun install --frozen-lockfile`, then `bun run package:chrome` in browser-extension. The unsigned ZIP digest was `27b16601eddd9a0ecfb1c2a7121807797a8cfc429d781ed49274e820830e208f`. Applying the [branch packaging procedure](0.7.0-authentication.md) to the same build reproduced its earlier digest. All 23 runtime files were identical across the two ZIPs. The updated packager normalizes file permissions.

All 857 extension unit tests passed locally. Set `KEYVAULT_DIST` to the extracted directory and run `node frontend/test/e2e/passkey-popup.mjs` and `node frontend/test/e2e/hotp-panels.mjs` in Chromium. Both passed on disposable profiles. Revoking access before approval prevented delivery. Two panels advanced HOTP once and interrupting generation with a lock preserved the next counter for retry. This intermediate artifact has no release signature. Rerun on the combined package.

## Combined integration trial before signing

On Linux, combine main at `154dae6` with security `19a7abc`, wallet `5e2d4ea`, storage `117e82a` and UX `9839f9f` in that order. Keep both startPage and onCleanup in the login form and retain extensionId in authenticators.mjs. Extract the combined tree into an empty directory, install with `bun install --frozen-lockfile`, then run `bun run package:chrome` in browser-extension. The trial ZIP SHA-256 was `85138566acd53adae1b159da62086bb4dbc1e1e10d7c95a12be79a11d9569acd`.

From the root, `bun run test:browser-extension`, `bun run test:extension-hooks` and `bun run test:frontend` passed 867, 379 and 206 tests respectively. With KEYVAULT_DIST pointing to the extracted ZIP, run the following in Chromium with synthetic data.

- `node frontend/test/e2e/cloud-storage.mjs --s3-backup --grouped` detected a missing original behind an intact group and retried without writing to the simulated provider.
- `node frontend/test/e2e/browser-import.mjs` cancelled a batch on navigation, preserved other-panel edits and rejected stale imports.
- `node frontend/test/e2e/hotp-panels.mjs` issued one code across simultaneous requests and preserved the next counter on lock.

The [Chrome and Brave walkthrough](0.7.0-ux.md) records the separate UX build and includes screenshots and recordings. Repeat affected checks after integration. This trial used an unsigned build and no live provider accounts.

## E05 rollover after integration

The Linux build from `a7f7194` produced ZIP SHA-256 `57bd00f8172aee317d51251a8498195e6c94e51e307a6a54993ec1bdeff6676e` using the clean archive procedure above. In Chrome, the original otp-transfer.mjs timed out waiting for the first TOTP after moving the clock back to January 1970. That timestamp predates the unlock and invalidates a timed session. The test now moves to the next full 30-second window, checks the code immediately before and at its end, then crosses the boundary backward and forward before checking the copied code. No extension code changed.

Using KEYVAULT_DIST set to the extracted ZIP and the [browser settings](0.7.0-authentication.md), rerun `node frontend/test/e2e/otp-transfer.mjs`. Chrome, Brave and Chromium passed the revised rollover, simulated copy, QR transfer and lock cleanup checks on isolated profiles.

## Integrated simulated recovery on Chrome and Brave

On Linux, the clean rebuild at `30d1257` matched the extracted package source `a7f7194` byte for byte (ZIP SHA-256 `57bd00f8172aee317d51251a8498195e6c94e51e307a6a54993ec1bdeff6676e`). Set KEYVAULT_DIST to the extracted ZIP and use the [Chrome and Brave settings](0.7.0-authentication.md). Run each command once per browser with disposable profiles.

- `node frontend/test/e2e/github-vault.mjs --storage-matrix`
- `node frontend/test/e2e/github-vault.mjs --storage-matrix --s3-primary`

All 12 combinations passed. Each browser tested each simulated primary with zero, one and two backups across 12 revisions. The checks included independent checkpoint restores, encrypted connections, deep verification, edited notes and normalized icons. The browser tests rejected an unknown structured transfer without silently importing its compatibility CSV. These results do not establish live service authorization or availability.

The protection script from `cfa0748` passed against this same ZIP in Chrome and Brave. Interrupted processes were rerun before counting results. Repeat affected scenarios after the next UX integration.

## Wallet regression checks on f9aafa5

On Linux, use a fresh archive of `f9aafa5` and `bun install --frozen-lockfile`. Run sequentially with disposable Chromium profiles. The [integrated build record](2026-12-19-candidate.md#integrated-build-f9aafa5) identifies the ZIP used for the first check. The Hardhat commands build the local test variant and use loopback contracts.

| Procedure | Expected and observed result |
| --- | --- |
| Set KEYVAULT_DIST to the extracted ZIP and run `node frontend/test/e2e/wallet-networks.mjs` | Passed. Retried after discovery failure, skipped disabled networks, rejected divergent history and preserved pending data through a simulated S3 move. |
| `bun run test:wallet-race` | Passed. Independent edits converged without duplicate uploads. All 12 same-login scenarios passed, including ties, deletion order, unrelated pending edits and fresh restore. |
| `bun run test:wallet-backups` | Passed. Three simulated GitHub backups preserved all pending changes without wallet writes. One explicit Hardhat publication confirmed three revisions on both profiles. A stale push at the 999-file limit retained the pending login. Later edits copied successfully and disconnect left remote files intact. |
| `bun run test:wallet-recovery` | Passed on local Anvil. Rejection retained the frozen batch. A mismatched receipt and unrelated transaction hash retired neither edit. Recovery verified the saved hash without the website, preserved the newer edit and avoided a duplicate submission. |

No live chain or GitHub accounts were involved in these runs.

On the same Linux checkout, `bun run test:publication` passed with local Anvil. One transaction published three revisions while the cache was offline. A clean profile restored the bundle and a divergent history stopped before submission. Against the extracted integrated ZIP, `node frontend/test/e2e/automatic-sync.mjs --packaged` passed on Chromium with a local cache. Retry restored the offline edit across profiles without losing either pending change and both profiles disconnected successfully.

## Integrated unpacked upgrade on f9aafa5

On Linux, put the 0.5.0 ZIP (SHA-256 `16164b9f59335455ca57b6cc3a9f53cd601a771efb168f1e2681b8581455a608`) and [integrated 0.7.0 ZIP](2026-12-19-candidate.md#integrated-build-f9aafa5) in browser-extension/packages. Run `node frontend/test/e2e/unpacked-upgrade.mjs` from the repository root with the default Chromium and again with KEYVAULT_BROWSER set to /usr/bin/brave-browser.

Both passed in temporary profiles. The encrypted pending login survived an in-place upgrade, cancelling key export before retry preserved the original key, and loading from a different path isolated extension storage. This exercise covers unpacked builds. Store-managed installation and upgrade remain separate.

## Clean profile recovery on f9aafa5

The [integrated ZIP](2026-12-19-candidate.md#integrated-build-f9aafa5) passed the following Linux checks on disposable Chrome and Brave profiles. Chromium used the byte-identical ZIP from `fadcce8`. Set KEYVAULT_DIST to the extracted build and use the [three browser configurations](0.7.0-authentication.md). Both services were simulated.

| Command | Checkpoint restores | Encrypted connections restores |
| --- | --- | --- |
| `node frontend/test/e2e/github-vault.mjs --storage-matrix` | 9 passed | 9 passed |
| `node frontend/test/e2e/github-vault.mjs --storage-matrix --s3-primary` | 9 passed | 9 passed |

Each browser restored each primary and each of two independent backups with only the selected source reachable. Separately, it used the original vault key and encrypted connections file with zero, one and two backups. The [test](../../frontend/test/e2e/storage-matrix.mjs) started each restore with empty storage and compared all 12 revisions including tombstones, the original key, legacy keypair index, destination order and credentials. The recovery rehearsal left the active vault unchanged. Requests were GET-only, GitHub commit counts stayed fixed and the S3 objects were unchanged. These assertions apply to the fixtures. [Live checks](0.7.0-storage-recovery.md#live-checks-remaining) remain open.

## Integrated protection and fill on f9aafa5

Linux, synthetic accounts, [integrated 0.7.0 ZIP](2026-12-19-candidate.md#integrated-build-f9aafa5). Set KEYVAULT_DIST to the extracted ZIP, select a browser using the [authentication matrix settings](0.7.0-authentication.md), then use `node frontend/test/e2e/<name>.mjs` with the flags below. See the [journey procedures](0.7.0-credential-security.md) for the detailed expectations.

| Checks | Observed results |
| --- | --- |
| installation, local-setup | Passed in Chrome, Brave and Chromium. The updated installation harness loads Chrome through the shared profile helper and checks the matching worker. Two independent profiles opened a native panel with the expected version, toolbar configuration and initial grants. Neither local setup choice sent observed HTTP requests. |
| protection, panel, clipboard, credential-memory | Passed in all three. Checked multi-panel logout, rotation, restart, simulated expiry and delayed copies on isolated X11 displays. Lock discarded drafts and cancelled pending delivery. A completed copy remained on the clipboard. Sampled console, storage, heap and preview checks passed. |
| login-fill, form-fields | Passed in Chrome and Brave. Checked nearest-domain ordering, linked origins, explicit one-time fills, navigation, restricted tabs and revocation. Extra fields stayed out of one-time and child-site fills. |
| browser-import, cloud-storage --interrupt-export, github-vault --import-during-sync | Passed in Chrome, Brave and hosted Chromium. Navigation or lock stopped delayed JSON operations. Cancelling the CSV preview did not mutate the vault. Concurrent CSV edits retained the note and authenticator after restore. |
| authenticators | Passed in all three. A clean-profile encrypted JSON restore recovered the HOTP counter and answered a fresh passkey challenge. |

The [unpacked upgrade](#integrated-unpacked-upgrade-on-f9aafa5) ran in Chromium and Brave. Chrome also passed authenticator-upgrade. The tests do not claim a Store-delivered upgrade or a physical screen lock.

## Integrated authentication matrix on f9aafa5

**24 of 24 passed.** On Linux, use the [integrated ZIP](2026-12-19-candidate.md#integrated-build-f9aafa5) and the [0.5.0 archive](#integrated-unpacked-upgrade-on-f9aafa5). Extract each separately and set KEYVAULT_DIST and KEYVAULT_LEGACY_DIST respectively. Run the [browser loop](0.7.0-authentication.md) with the test scripts from `f9aafa5`. Each cell represents one passing run on a disposable profile or set of profiles. GitHub was simulated.

| Script under frontend/test/e2e | Chrome | Brave | Chromium |
| --- | --- | --- | --- |
| authenticators.mjs | Pass | Pass | Pass |
| passkey-popup.mjs | Pass | Pass | Pass |
| hotp-panels.mjs | Pass | Pass | Pass |
| otp-transfer.mjs | Pass | Pass | Pass |
| authenticator-upgrade.mjs | Pass | Pass | Pass |
| login-fill.mjs | Pass | Pass | Pass |
| github-vault.mjs --hotp-race --keep-local | Pass | Pass | Pass |
| github-vault.mjs --hotp-race --keep-remote | Pass | Pass | Pass |

The two disconnected profiles reproduced duplicate HOTP issuance while offline. After reconciliation both choices preserved the highest counter through restore. This does not prevent reuse while disconnected. The 0.5.0 upgrade advanced from counter zero to one and verified a fresh assertion using the original public key. Correcting the TOTP clock within the unlocked session changed the displayed code as expected. Revoking access during approval stopped delivery.

## Integrated failure and retry matrix on f9aafa5

**58 of 58 passed.** Linux with [the verified ZIP](2026-12-19-candidate.md#integrated-build-f9aafa5), isolated profiles, synthetic records and simulated GitHub and S3. Set KEYVAULT_DIST to the extracted ZIP, use the [Chrome and Brave environment settings](0.7.0-authentication.md), then run each row with `node frontend/test/e2e/` prefixed to the script name. Each row is a separate invocation. [Storage scenarios](0.7.0-storage-recovery.md) describe the expected behavior and remaining live checks.

The failure checks verified that a rejected token left pending changes intact, replacing the token synced once, and a lost backup reply caused no duplicate write. When the first backup was unavailable, the second advanced and retry repaired only the failed destination. Missing or corrupt objects stopped restore. A quick check retained a missing-object warning until deep verification succeeded. The wrong vault key or altered connections file stopped restore before contacting the provider. An older history failed against a newer checkpoint. Both providers preserved unrelated edits across restart and conflict resolution.

| Script and flags | Chrome | Brave | Observed result |
| --- | --- | --- | --- |
| `cloud-storage.mjs --interrupt-export` | Pass | Pass | F04 delayed JSON import discarded across lock and unlock, fresh import succeeded |
| `local-setup.mjs` | Pass | Pass | no observed HTTP requests during local setup without passphrase |
| `github-vault.mjs --import-during-sync` | Pass | Pass | F02 CSV update and addition during delayed sync restored with the original note and authenticator |
| `github-vault.mjs --expired-token` | Pass | Pass | B11 GitHub 401 retained the edit, replacement token synced once and survived lock |
| `github-vault.mjs --first-backup-offline` | Pass | Pass | C03 first backup denied, second advanced and retry repaired only the failed copy |
| `cloud-storage.mjs --s3-backup --lost-reply` | Pass | Pass | C03 lost backup reply recovered without a duplicate write |
| `cloud-storage.mjs --s3-backup --grouped` | Pass | Pass | C03 manual backup detected missing original behind a good group and retried without a write |
| `github-vault.mjs --connections` | Pass | Pass | encrypted connections export, clean profile restore, existing profile import, no remote writes |
| `github-vault.mjs --backups` | Pass | Pass | GitHub primary with two S3 backups, isolated failure, retry, removal and independent restore |
| `github-vault.mjs --interrupt-migration` | Pass | Pass | B12 0.5.0 migration survived interrupted branch update and lost reply with one published commit |
| `cloud-storage.mjs` | Pass | Pass | S3 create, automatic sync, checkpoint, disconnect, reconnect, logout and verified restore |
| `cloud-storage.mjs --s3-backup` | Pass | Pass | C02 C14 S3 backup restored after logout with S3 primary unavailable and no remote writes |
| `cloud-storage.mjs --s3-backup --same-host` | Pass | Pass | C02 C14 S3 backup restored after logout with S3 primary unavailable and no remote writes |
| `github-vault.mjs --wallet-to-s3` | Pass | Pass | G11 wallet to S3 recovered saved and pending records in a fresh profile |
| `github-vault.mjs --cloud-items` | Pass | Pass | favicon consent, creation only, explicit edits, cancellation and local display settings |
| `github-vault.mjs --scheduled` | Pass | Pass | C06 weekly schedule survives restart, runs one due deep check then a quick check without writes |
| `github-vault.mjs --scheduled --disable-during-check` | Pass | Pass | C07 disabling scheduled deep checks mid-run persisted after the report updated |
| `github-vault.mjs` | Pass | Pass | preview and cancel did not write, confirmed CSV synced encrypted and restored on another profile |
| `github-vault.mjs --independent` | Pass | Pass | A11 late GitHub acknowledgement left both stores empty and the committed edit recoverable |
| `github-vault.mjs --s3-primary` | Pass | Pass | B08 B09 S3 stale write, lost retry reply and convergence on three profiles |
| `github-vault.mjs --note-edit` | Pass | Pass | D04 note-only update during delayed acknowledgement survived clean restore |
| `github-vault.mjs --edit-delete --delete-first --keep-local` | Pass | Pass | B07 B10 D05 GitHub delete first keep local offline restart and unrelated login survived |
| `github-vault.mjs --s3-primary --edit-delete --delete-first --keep-local` | Pass | Pass | B07 B10 D05 S3 delete first keep local offline restart and unrelated login survived |
| `github-vault.mjs --edit-delete --delete-first --keep-remote` | Pass | Pass | B07 B10 D05 GitHub delete first keep remote offline restart and unrelated login survived |
| `github-vault.mjs --s3-primary --edit-delete --delete-first --keep-remote` | Pass | Pass | B07 B10 D05 S3 delete first keep remote offline restart and unrelated login survived |
| `github-vault.mjs --edit-delete --edit-first --keep-local` | Pass | Pass | B07 B10 D05 GitHub edit first keep local offline restart and unrelated login survived |
| `github-vault.mjs --s3-primary --edit-delete --edit-first --keep-local` | Pass | Pass | B07 B10 D05 S3 edit first keep local offline restart and unrelated login survived |
| `github-vault.mjs --edit-delete --edit-first --keep-remote` | Pass | Pass | B07 B10 D05 GitHub edit first keep remote offline restart and unrelated login survived |
| `github-vault.mjs --s3-primary --edit-delete --edit-first --keep-remote` | Pass | Pass | B07 B10 D05 S3 edit first keep remote offline restart and unrelated login survived |

### Cross-session compatibility checks

[Authentication continuity](0.7.0-authentication-final.md) and [wallet recovery](0.7.0-wallet-final.md) cover synthetic data and file interoperability. Older file coverage does not establish compatibility with running older clients. Direct live storage and replacement-package checks remain open.

In an isolated archive combining main at `8ea4163` with the test changes from `1691c63` and `d0dd8b8`, the GitHub history suite passed 31 tests with 228 assertions. With `KEYVAULT_DIST` set to the extracted f9aafa5 ZIP, `node frontend/test/e2e/installation.mjs` passed A01 in Chrome, Brave and Chromium. Each browser opened two clean profiles with independent local storage, the expected version and side panel, and no initial optional provider grants.

### Replacement f09d390

See the [clean ZIP and initial checks](2026-12-19-candidate.md#replacement-build-f09d390). The first local test runner exited with signal 15 during the three authenticator runs. No exit statuses were captured for those suites. Nine initial checks ran assertions. Three invocations of the cloud items helper exited without exercising the tests. Rerun those with `github-vault.mjs --cloud-items` and repeat all 15 interrupted or outstanding checks. The [security workflow](https://github.com/lousydropout/keyvault/actions/runs/50549562444) passed. The [provider report](0.7.0-storage-final.md) separates simulated authorization and recovery from the six live configurations still awaiting direct evidence.

Both Chromium provider rehearsals passed on the extracted replacement with simulated GitHub and S3, using the commands in the provider report. The [UX report](0.7.0-ux-final.md) records the four scoped fixes, native zoom reruns and remaining limitations. Full journey coverage stays open.

The public GitHub raw files pinned to `e0fdb58` matched the local README, privacy policy, browser guide, release notes and PDF byte for byte. The first raw main check returned different bytes for all except README. Recheck the branch URLs after cache refresh.

**Passed on f09d390.** All three browser runs of each of the following eight commands produced test output and returned zero. Use the [replacement ZIP](2026-12-19-candidate.md#replacement-build-f09d390) extracted into KEYVAULT_DIST with the [browser environment settings](0.7.0-security-final.md) from the repository root. The third command exercises the cloud items helper through the simulated GitHub route. This establishes 24 completed runs independently of the three longer authenticator suites.

```sh
node frontend/test/e2e/installation.mjs
node frontend/test/e2e/panel.mjs
node frontend/test/e2e/github-vault.mjs --cloud-items
node frontend/test/e2e/hotp-panels.mjs
node frontend/test/e2e/passkey-popup.mjs
node frontend/test/e2e/otp-transfer.mjs
node frontend/test/e2e/authenticator-upgrade.mjs
node frontend/test/e2e/login-fill.mjs
```

All five public raw main URLs returned the expected bytes with the cache-busting query `?rev=e0fdb58`. At the same check the plain branch URLs still returned older content for four files. Use the commit-pinned copies for reproducible review.

**Passed on f09d390.** The three restarted `node frontend/test/e2e/authenticators.mjs` runs finished with zero exit status, completing 27 of 27 replacement checks. In each browser, `node frontend/test/e2e/otp-copy-interruption.mjs` and `node frontend/test/e2e/unpacked-upgrade.mjs` also passed. The upgrade used the verified 0.5.0 and f09d390 ZIPs in browser-extension/packages. These six additional runs cover interrupted copying, in-place unpacked upgrades and profile isolation. They do not cover Store delivery or an older client writing after a repository migration.

The release owner explicitly skipped the six live GitHub and S3 configurations for 0.7.0 in the storage session. This supersedes earlier pending live checks. The [owner’s separate live check](0.7.0-storage-final.md) passed for automatic GitHub sync across browsers and S3 quick verification. The installed build was not identified. Deep verification and recovery during a primary outage remain unverified on live providers.

**Passed on f09d390.** In the three browser environments above, both `node frontend/test/e2e/github-vault.mjs --storage-matrix` and the same command with `--s3-primary` exited successfully. The six isolated runs used simulated providers. They exercised recovery and switching back from a backup. The release owner deferred the outstanding compatibility and migration checks, including running an older client after migration. These exclusions do not apply to the ongoing Chrome and Brave usability walkthroughs.

### Replacement accessibility scans in Chrome and Brave

**Passed on f09d390.** On Linux the extracted [replacement ZIP](2026-12-19-candidate.md#replacement-build-f09d390) completed 212 axe-core 4.10.3 scans across 12 successful script runs. Chrome and Brave each returned the same 106 label and width combinations including repeats, covering 31 distinct labels. Each browser ran 43 scans at 320 CSS pixels, 33 at 360 and 30 at 480. No sampled WCAG A or AA rule through 2.2 reported a violation or incomplete result. The scans cover rendered states. They do not establish screen reader announcements or complete journey coverage.

Use the [isolated scanner setup](#backup-accessibility-follow-up), synthetic test data and simulated providers. Run each command from the repository root with both browser configurations.

| Command | Chrome scans | Brave scans |
| --- | ---: | ---: |
| `node frontend/test/e2e/browser-import.mjs` | 4 | 4 |
| `node frontend/test/e2e/otp-transfer.mjs` | 3 | 3 |
| `node frontend/test/e2e/github-vault.mjs --backups` | 54 | 54 |
| `node frontend/test/e2e/github-vault.mjs --connections` | 39 | 39 |
| `node frontend/test/e2e/cloud-storage.mjs --s3-backup` | 1 | 1 |
| `node frontend/test/e2e/cloud-storage.mjs` | 5 | 5 |

### Rapid repeat protection change on f09d390

**Failed · visual overlap.** The UX walkthrough at 320 CSS pixels and 200% zoom reported that changing protection again within the previous four-second success announcement and denying screen-lock permission can leave Cancel and part of Save obscured. Pointer events pass through, Orca reads the denial and the original policy remains in effect. Hold upload.

**Protection fix 49e1dd9 · focused pass.** The clock-controlled regression and Chrome test failed before the fix. On the scoped build the UX session reported eight passing machine tests. Chrome and Brave at 320 × 410 CSS pixels and 200% zoom kept Cancel, its focus ring and Save unobstructed. Orca announced the initial success and subsequent permission denial. Repeat on the next integrated ZIP. The signed f09d390 package predates this fix.

### F03 keyboard export review on f09d390

**Failed · screen reader and focus.** In Chrome and Brave, tabbing through Download CSV and Download vault backup did not announce the inline exposure warning. A wrong phrase left focus on the document, with Cancel next in tab order. Verify warning association and focus recovery after correction. The [documentation review](0.7.0-docs-final.md) separately confirmed the public guide links and 53 distinct section targets. Store dashboard entries and publisher certifications remain unverified.

## Release evidence index

The [flow inventory](../guide/flows.md) and [development results](2026-12-18-journeys.md) have the same 99 distinct IDs, each listed once in each table. Compare the first cells matching `^\| ([A-Z][0-9]{2}) \|` in both files. Of these, 86 are browser journeys, seven are deferred messaging journeys and six are companion mobile preview journeys. The counts measure inventory alignment. A historical pass does not cover every variation or establish a pass on the latest ZIP.

| IDs | Evidence to check first | Scope and remaining gaps |
| --- | --- | --- |
| A01–A12 | [Installation and upgrades](#replacement-f09d390), [protection](#integrated-protection-and-fill-on-f9aafa5) | Unpacked upgrade passed. The [rapid edit failure](#rapid-repeat-protection-change-on-f09d390) passed its [afd6998 regression](#replacement-zip-afd6998). Store delivery awaits publication. |
| B01–B15, C01–C16 | [Provider checks](0.7.0-storage-final.md), [failure and retry cases](#integrated-failure-and-retry-matrix-on-f9aafa5) | [Simulated recovery on afd6998](#replacement-zip-afd6998) passed. The owner verified one live sync and quick check. Full live rehearsals were deferred. |
| D01–D15 | [Fill and clipboard](0.7.0-security-final.md), [notes and icons](0.7.0-wallet-final.md) | Check the specific build and destination on each row. Additional older-client compatibility checks were deferred. |
| E01–E12 | [Authentication](0.7.0-authentication-final.md), [replacement reruns](#replacement-f09d390) | Synthetic enrollment and recovery passed. Physical tests were deferred. |
| F01–F05 | [File interruption](#a10-and-f04-interrupted-file-operations), [mobile files](0.7.0-wallet-final.md) | The [initial warning and focus failures](#f03-keyboard-export-review-on-f09d390) have [scoped fixes](0.7.0-adf-final.md). [Packaged layout checks](#replacement-zip-afd6998) passed. Speech consistency remains under review. |
| G01–G11 | [Local chain](#local-blockchain-reruns--g01g11), [wallet fixtures](0.7.0-wallet-final.md) | Local and simulated tests only. Live transactions were deferred. |
| H01–H07 | [Release scope](#release-scope-change-and-tools-menu) | Deferred. Preserve existing encrypted records. Earlier messaging tests do not describe shipped controls. |
| M01–M06 | [Mobile emulator](2026-12-18-journeys.md#follow-up-on-the-nine-gaps) | Companion preview only. Physical devices were deferred. |

[Automated scans](#replacement-accessibility-scans-in-chrome-and-brave) and [targeted walkthroughs](0.7.0-ux-final.md) are separate from functional results. Keep the all-journey accessibility check open while browser-specific reports are reconciled.

### Protection integration and storage keyboard review

The clean archive after merging 49e1dd9 passed all eight vault access transition tests and all 380 mounted tests in 32 files. Run `bun test src/machines/__tests__/vaultAccess.transitions.test.ts` in browser-extension and `bun run test:extension-hooks --maxWorkers=2` in frontend.

The [storage walkthrough](0.7.0-storage-keyboard-final.md) on f09d390 passed synthetic recovery after failed reads and interruptions in Chrome and Brave. Duplicate backup action names and missing confirmation context require follow-up before sign-off. The report also records a partially visible Notes field at 280 pixels and keyboard navigation after errors.

### Export, generator and wallet follow-up

**F03 scoped pass.** The UX session reproduced the missing announcement on f09d390 and verified 2222b26 in Chrome and Brave. Orca spoke the CSV and key backup exposure warnings and announced one error per incorrect submission. Focus returned to the empty masked field. The same browsers passed the complete browser import and protection scripts.

**Generator scoped pass.** Chrome failed the new Uppercase word-boundary assertion in `node frontend/test/e2e/panel.mjs` at 240 × 410 on f09d390. With 540179a, Chrome, Brave and Chromium passed both word checks and Tab from the scanner to Notes on a new login at 280 × 560. This does not establish visibility on the separate restored login edit route.

**Wallet follow-up pending.** See the [Chrome and Brave fixture walkthrough](0.7.0-wallet-ux-final.md#open-findings) for destination action names, import focus return and wallet application findings.

### Integrated accessibility fixes before repackaging

Linux, clean Git archives, frozen Bun installs and synthetic data. For each browser set KEYVAULT_DIST to the extracted build, using the [browser configuration](0.7.0-security-final.md). Run each script with Node under frontend/test/e2e. These unsigned builds are intermediate evidence only.

| Source | ZIP SHA-256 | Passed in Chrome, Brave and Chromium |
| --- | --- | --- |
| c81570d | `0476d85c92596fdade33f6c8919322b1c80fb7937c78555858521848d6f3fd10` | browser-import.mjs, panel.mjs, protection.mjs including denial on repeat edits |
| f1cd585 | `ede0f4930d4dd0166a9ad96f0cede71fbdf5ef1494844ce12e05b8ad4b203378` | authentication-feedback.mjs and browser-import.mjs, covering combined [OTP feedback](0.7.0-authentication-ux-final.md) and export focus |

At 40ea56e, 20 mounted wallet cases failed on old button labels and a missing repository parser in the mock. With the test changes in 9b83173, the 29 focused cases passed. In frontend, `bun run test:extension-hooks --maxWorkers=2` passed all 382 tests across 32 files.

### Local wallet and integrated Fill checks

The clean 40ea56e archive with 9b83173 test selectors passed `bun run test:wallet-backups` and `bun run test:wallet-race` on local Hardhat. Three simulated GitHub backups produced no wallet writes, and one explicit publication confirmed all three revisions on both profiles. The 999-file limit retained the pending login. Twelve same-login cases, unrelated edits, acknowledgements and fresh restore passed.

The UX session reported successful Orca announcements for keyboard Fill on ec53080, including repeated actions and ambiguous fields in Chrome and Brave. One Brave run queued duplicate speech for one-time Fill when focus returned, with one field update and no submission. The integrated de56fb1 build includes this change and the [backup action changes](0.7.0-storage-keyboard-final.md). Its unsigned ZIP SHA-256 is `7ab7b71f12403c34c8e8586b8af27249212eab609a561b1fa3ad4b9f6cacf71c`. Recheck before signing.

### Combined de56fb1 checks

**Passed.** With the de56fb1 ZIP above, Chrome and Brave each passed `node frontend/test/e2e/github-vault.mjs --provider-rehearsal` with and without `--s3-primary`. Use the [provider procedures](0.7.0-storage-final.md) in disposable profiles. These four simulated checks are separate from the owner's live check. All three browsers also passed login-fill.mjs.

**Failed.** With the same axe setup as above, `github-vault.mjs --backups` reported a target-size violation on additional-backups in Brave. Chrome and Chromium passed. Investigate before closing.

**Mounted tests.** Two vault list cases initially failed because Fill added status regions. With 3fa0c6a targeting the actual search region, all 389 tests in 33 files passed. With e68cded tracking note availability explicitly, all 30 vault list tests passed. The UX session's instrumented check reported eight untracked reads before the fix and zero after it.

**Integrated reruns passed.** On de56fb1 in all three browsers, `login-fill.mjs`, `panel.mjs`, `browser-import.mjs`, `authentication-feedback.mjs` and `protection.mjs` completed successfully. These 15 runs include the three Fill runs above. See the [Orca and native panel record](0.7.0-adf-final.md) and [authentication walkthrough](0.7.0-authentication-ux-final.md) for the scope of spoken and keyboard checks. The Brave backup scan remains separate.

**Wallet application.** With de56fb1 extracted for the extension and a local production build from b8c789b for the wallet application, Chrome and Brave passed the functional assertions in `frontend/test/e2e/wallet-ux.mjs`. The [fixture procedure](0.7.0-wallet-ux-final.md#reproduce-locally) used simulated providers only. The updated build and runner replace the historical website and runner in that procedure. Some automated website contrast results were incomplete, and partially visible panel controls required centered rescans.

### f9b3cee browser and wallet recheck

**Passed** on Linux Chrome and Brave with a fresh Git archive, frozen Bun install, local production wallet site and extracted unsigned ZIP SHA-256 `5e8fd4f53746cdfd507e1b7050e1a965eebf605976e3afd8f6fab6364f621a8d`. Use the [local site setup](0.7.0-wallet-ux-final.md#reproduce-locally) with the f9b3cee ZIP, scripts and site. Run `wallet-ux.mjs`, `login-fill.mjs` and `github-vault.mjs --connections` with Node from the repository root under frontend/test/e2e. The six runs passed wallet functional assertions, Fill after site access changes, encrypted export, fresh recovery and existing-profile import. Rejection of secondary S3 access preserved the primary and allowed retry. Connections checks observed zero remote writes and 39 clean axe scans per browser. Wallet accessibility limitations remain separate.

### Backup target-size correction

**Passed on c835857.** After 9f5a28b, a clean frozen build on Linux produced unsigned ZIP SHA-256 `a0669214b471a410371e63ab439291294d3080622a4c4d658df3715ac4bc0156`. On that extraction run `node frontend/test/e2e/github-vault.mjs --backups` with [axe enabled](#backup-accessibility-follow-up). Chrome, Brave and Chromium each passed 54 scans, 162 total. Both numbered Manage backup targets accepted Tab and passed size and hit tests at 320 × 850 and 280 × 560 CSS pixels. This resolves the de56fb1 regression on the tested paths. See [storage keyboard evidence](0.7.0-storage-keyboard-final.md) for the separate forced scroll limitation.

### Replacement ZIP afd6998

**Passed for setup, CSV and backup controls.** A clean Linux archive of `afd6998d65d8f74787585ea5fa2cfbe8238bd848` with a frozen Bun install produced unsigned 0.7.0 ZIP SHA-256 `514d5c06fd4c924e9bd43f98fb0d8a4f91ecde11178481644c3a172e90ece554`. All 23 extracted files matched the ZIP by name and bytes. Set KEYVAULT_DIST to the extraction and [enable axe](#backup-accessibility-follow-up). Use isolated Chrome, Brave and Chromium profiles with synthetic fixtures.

- Run `node frontend/test/e2e/browser-import.mjs`. All nine groups passed per browser. At 200% zoom the error and focused retry control remained visible on setup mismatch, malformed CSV and quota failure. The rejected write preserved the queue and retry succeeded. Delayed reads respected manual scrolling and moved focus. See the [before and after captures](0.7.0-adf-final.md#viewport-follow-up) from the scoped build.
- Run `node frontend/test/e2e/github-vault.mjs --backups` with simulated GitHub and S3. Both numbered backup controls passed keyboard, target size and hit tests. All 54 scans per browser were clean, 162 in total.

**CSV speech failed on afd6998.** The [integrated Orca runs](0.7.0-adf-final.md#integrated-speech-check) confirmed setup mismatch, protection success and permission denial. Chrome spoke 6 of 7 quota errors and Brave spoke 7 of 7. Both spoke the export warning on confirmation but neither spoke it on initial field entry in two attempts each. Chrome announced all four CSV rejection errors and Brave announced three. Keep upload on hold for correction and repeat speech checks.

**Independent build passed.** The [documentation recheck](0.7.0-docs-final.md#setup-and-csv-illustrations-on-afd6998) reproduced the ZIP byte for byte and verified the setup and import illustrations. The public CI digest and signing checks remain separate.

**Protection, Fill and upgrade passed.** With the same extraction and isolated profiles, run the following scripts with Node under `frontend/test/e2e` in each browser.

- `protection.mjs` passed all 26 groups per browser. Closing the panel while a protection save was queued preserved the previous policy and header. Starting another edit cleared the preceding success before the simulated permission denial. Removing idle permission locked both panels. On restart Chrome required a new idle grant, while Brave and Chromium retained the grant. All three lost screen access as expected.
- `login-fill.mjs` passed 14 groups per browser. Revoking access prevented Fill both before and after reload. Adding and removing a linked site preserved the original website.
- `installation.mjs` and `unpacked-upgrade.mjs` passed in all three browsers. An encrypted pending login survived the same-path upgrade from 0.5.0, cancellation followed by export recovered the original key, and a different path isolated storage. The Store-managed update remains a post-publication check.

**Simulated recovery passed on afd6998.** In each of the three browsers run `node frontend/test/e2e/github-vault.mjs --storage-matrix` once with GitHub primary and again with `--s3-primary`. All six runs passed. Across browsers this covered 18 independent checkpoint restores and 18 connection configurations with zero, one or two backups. Each configuration verified 12 revisions and left the active vault unchanged after rehearsal. The recovery checks included edited notes, normalized icons and retry after a denied switch. These runs used no live provider accounts.

**Browser suite passed.** Each of the 15 suites below returned zero on Chrome, Brave and Chromium (45 individual exit records). The parent runner ended with status 143 before starting the wallet checks. The wallet pair runs separately against the same extraction. Use the above environment, Node and the scripts in `frontend/test/e2e`.

- Run `github-vault.mjs` separately with `--backups` and `--connections`, then `cloud-storage.mjs` with and without `--s3-backup`. Connection imports made no remote writes.
- Run `browser-import.mjs`, `panel.mjs`, `installation.mjs`, `unpacked-upgrade.mjs`, `login-fill.mjs` and `protection.mjs`.
- Run `authentication-feedback.mjs`, `otp-transfer.mjs`, `otp-copy-interruption.mjs`, `passkey-popup.mjs` and `authenticators.mjs`. A fresh profile answered a challenge with the restored passkey. Removing that passkey retained the next HOTP and the other account.
- Each browser logged 106 clean axe results across backups (54), connections (39), S3 (6), CSV (4) and OTP transfer (3). This count excludes the separate wallet runs and does not measure spoken output.

**Docked Fill speech.** In Chrome and Brave the keyboard checks produced one Orca success per activation and one input event per intended field, with no submission. Ambiguous fields stayed blank. Orca repeated the ambiguity error twice per attempt in both full runs.

**Wallet functional checks passed, accessibility partially verified.** On the afd6998 extraction, build the same commit's frontend with `bun run vite build`, point KEYVAULT_UX_SITE to its output and follow the [simulated wallet procedure](0.7.0-wallet-ux-final.md#reproduce-locally) with axe enabled. Chrome and Brave each completed `node frontend/test/e2e/wallet-ux.mjs` with passing functional assertions. This brings the packaged total to 47 passing functional runs, separate from the six provider matrices.

In each browser axe flagged seven targets at the initial scroll positions across delete review (3), pinned endpoint (1), repository save (1) and destinations (2). All seven rescans were clean with the respective target centered. Import and invalid JSON contrast remained incomplete after centering. The wallet site also had incomplete contrast and aria-hidden-focus checks. These results do not establish accessibility conformance.

### CSV speech replacement 7551aeb

**Local builds passed.** Two independent Linux extractions of `git archive 7551aeb` with fresh `bun install --frozen-lockfile` and `bun run package:chrome` in browser-extension produced byte-identical ZIPs, including a second build with `TZ=Pacific/Auckland`. SHA-256 was `1fd926c5df70fdc1e6e98892b7703068f28c030ebd8222b340655ca57eb704f7`. All 23 files matched the extraction. The manifest and icons were unchanged from afd6998. The scoped UX branch at 619d575 lacked the integrated Manage backup line-height fix. Use 7551aeb for the packaged speech check.

**Automated CSV regression passed.** With KEYVAULT_DIST pointing to that extraction, run `node frontend/test/e2e/browser-import.mjs` with the [same isolated setup](#replacement-zip-afd6998). Chrome, Brave and Chromium each passed all nine groups, including retry focus, interrupted downloads, stale imports and quota failure. This does not establish what Orca spoke.

**Packaged speech partially failed.** In the Chrome walkthrough after import, one wrong CSV passphrase correctly cleared and focused the field but Orca spoke “leaving form” without the correction. Keep this sequence open for repeat testing. Initial CSV warning, backup export, malformed input, quota, setup and protection feedback were heard in that walkthrough.

**Full panel speech walkthrough.** Brave spoke 16 of 16 expected phrases and Chrome 15 of 16. The only missed phrase was the Chrome rejection described above. Both browsers announced all three quota failures and the backup warnings and errors. On this same extraction, `protection.mjs` passed all 26 groups per browser and `github-vault.mjs --backups` returned 54 clean axe results per browser in Chrome, Brave and Chromium.

**47 functional runs passed on 7551aeb.** Repeat the [15-suite procedure and two wallet checks](#replacement-zip-afd6998) with the new ZIP, matching scripts and local frontend from 7551aeb. Chrome and Brave returned 16 successful exits each, Chromium 15. All logs were nonempty. In each browser the 14 Fill groups passed, encrypted connection import made no remote writes, the original key survived unpacked upgrade and removing the restored passkey retained the next HOTP and other account.

Excluding wallet runs, 112 axe checks per browser returned empty findings (336 total). For the two wallet runs, each browser again reported seven initial target-size findings that cleared on centered rescans. The incomplete contrast and aria-hidden-focus checks described for afd6998 remained incomplete. The separate speech failure above remains open.

**Regression sequence for the remaining CSV speech gap.** In both browsers with Orca and display-level keyboard input, compare three CSV export attempts on a fresh profile with three after a simulated quota rejection and successful import retry in the same profile. On every attempt check the initial warning, the warning on Confirm download, the wrong-phrase correction, the cleared and focused field and zero downloads. Both fresh profiles passed. After import, Brave passed. Chrome missed the third initial warning and third correction despite speaking the confirmation warning. Visible feedback and focus were correct and no file was downloaded. Repeat both sequences before closing this finding.

**Recovery passed on 7551aeb.** Repeated the [six simulated recovery runs](#replacement-zip-afd6998) with this extraction. Chrome, Brave and Chromium each reported three independent checkpoint restores per primary and verified 12 revisions for each configuration of zero, one and two backups. Both GitHub and S3 primary modes passed in each browser, including the permission-denial retry after recovery. No live accounts were used.

**Additional packaged checks passed.** Use Chrome, Brave and Chromium with the 7551aeb extraction and isolated Linux profiles. Run the following with Node from `frontend/test/e2e`. All 12 runs passed.

- `form-fields.mjs` used an offline IAM form. Detection, manual mapping, picker and preview passed. The redesigned form used the new target. Child, one-time and exact linked fills omitted extra fields.
- `authenticator-upgrade.mjs` used KEYVAULT_LEGACY_DIST pointing to an extraction of the 0.5.0 ZIP. After the upgrade, 0.7.0 issued HOTP counter one after counter zero and verified a fresh assertion against the original public key.
- `hotp-panels.mjs` issued one code and persisted one advance under simultaneous requests. Lock preserved the next code for retry.
- `github-vault.mjs --cloud-items` used simulated GitHub storage. Edited notes and icons survived restore, malformed images were rejected and favicon capture respected consent.

### Post-import speech replacement 6156a16

**Local builds passed.** Repeated the [two clean builds](#csv-speech-replacement-7551aeb) at 6156a16. Both ZIPs matched byte for byte with SHA-256 `9dad9f5e27b98a8a22f5fc7000eb270244895a858510764a4f196f781eec337e`. All 23 extracted files matched the ZIP. The manifest and all four icons matched 7551aeb. The extension source differs from the scoped 87a512d build only in the integrated Manage backup line height.

**CSV automation passed.** Against the new extraction, Chrome, Brave and Chromium each passed nine `browser-import.mjs` groups and ten clean axe checks. Native speech requires separate verification.

**Initial packaged speech walkthrough passed.** Using the [same isolated procedure](0.7.0-adf-final.md#replacement-zip-7551aeb) with a private extraction of 6156a16, Chrome and Brave each announced 16 of 16 expected phrases once. These included the Chrome post-import CSV rejection, Brave import completion and backup export feedback. The direct and post-import repetitions are separate checks. The packaged protection suite also passed 26 groups per browser in Chrome, Brave and Chromium.

**Repeat speech observations.** All three additional Chrome post-import cycles announced the opening warning, confirmation warning and rejection once each. In a separate quota retry on this ZIP, the import succeeded and focus reached the completion heading, but Orca stopped at “Saving…”. The queue changed as expected. Track this missed completion separately from the export rejection.

**47 functional runs passed on 6156a16.** Using the [same scripts and isolated setup](#replacement-zip-afd6998), all 16 runs each in Chrome and Brave and 15 in Chromium exited successfully and produced nonempty logs. Excluding the two wallet runs, each browser returned 112 clean axe results. Both simulated wallet runs passed functional checks. Each browser's seven target-size rescans passed after centering. The wallet contrast and aria-hidden-focus results remained incomplete.

**CSV export after import passed on 6156a16.** In both Chrome and Brave, the full walkthrough and three additional post-import exports each produced one opening warning, one confirmation warning and one wrong-phrase correction. Across the additional quota exercises, each browser announced all ten storage rejections. Import completion was spoken in four of five Chrome runs and five of five Brave runs. The one missed Chrome completion remains in the broader accessibility review.

**Simulated recovery passed on 6156a16.** Repeat the [six recovery commands](#replacement-zip-afd6998) with this extraction. Both primary providers passed in all three browsers, including 18 independent checkpoint restores and 18 recovery configurations covering zero, one and two backups.

**12 additional package runs passed on 6156a16.** Repeated the [additional checks from 7551aeb](#csv-speech-replacement-7551aeb) with the new extraction. Each browser passed the redesigned login form, retained the prior passkey and advanced the previous HOTP counter after upgrade, issued just one code for concurrent panel requests, and restored an edited note and site icon. Favicon capture respected consent and explicit edit selection.

**Wallet focus and control contrast passed in the tested states.** Repeat `wallet-ux.mjs` against the 6156a16 local production frontend and extracted ZIP in isolated Chrome and Brave. For the additional two runs change only the website viewport from 640 × 820 at 2× to 320 × 410 at 1× in a temporary runner, update the expected device pixel ratio to 1 and log axe node messages. The CSS viewport stays 320 × 410. Leave extension zoom unchanged. All four runs passed the functional checks.

- The provider picker raised an incomplete aria-hidden-focus result in both configurations. The keyboard check confirmed initial focus on the provider, Tab to Close, Tab back to the provider, Shift+Tab to Close and Escape returning to Connect wallet. No background control entered that cycle.
- The minimum measured text contrast over the tested states was 13.17:1 for network switching, 16.19:1 for retry and 17.06:1 for transaction verification. The runner checks computed opaque foreground and background colors after transitions. Axe could not infer some other backgrounds because of pseudo-elements, gradients or overlap at either zoom. The measured controls do not establish contrast for all wallet content.

### Import completion replacement 21977e8

**Clean builds and CSV automation passed.** Two Linux builds of `21977e8031649e6a02460b76b72af82bf93bdb7b` using the [same fresh archive procedure](#csv-speech-replacement-7551aeb) produced identical ZIPs, SHA-256 `9683c816d516184635516fb4817766589dfe2a4076cd617dcf6655c3e7448fb9`. All 23 extracted files matched the ZIP. The manifest and four icons matched 6156a16. On the extracted ZIP, Chrome, Brave and Chromium each passed the nine browser-import groups and ten axe checks. The new test confirmed the unavailable action stayed connected through the focus transfer, the heading received focus, the status appeared and Tab reached Done. See the [scoped speech comparison](0.7.0-adf-final.md#import-completion-follow-up) for the original failure and local fix.

**Packaged import completion passed.** On the 21977e8 extraction, repeat the [isolated comparison](0.7.0-adf-final.md#import-completion-follow-up) with four direct imports and four retries after quota rejection per browser. Chrome and Brave each announced the completion heading and local save status exactly once in all eight imports. Quota errors were spoken, the queue stayed unchanged until success and Tab reached Done. In Chrome, Brave and Chromium, `protection.mjs` passed 26 groups per browser and `passkey-popup.mjs` passed 13 per browser. Each `authenticators.mjs` run confirmed removal of the restored passkey preserved the next HOTP and the other account.

**Recovery passed on 21977e8.** Repeat the [six simulated recovery runs](#replacement-zip-afd6998) with the 21977e8 extraction. Chrome, Brave and Chromium each passed three independent checkpoint restores per primary. Both GitHub and S3 primary configurations verified 12 revisions with zero, one and two backups per browser.

**47 functional runs passed on 21977e8.** Follow the [15 browser scripts and two simulated wallet runs](#replacement-zip-afd6998) with the new extraction and frontend. All runs exited successfully with nonempty logs. The extension checks returned 336 clean axe results outside the wallet runs. Seven initial wallet target-size findings per browser cleared when centered. The separate wallet contrast and focus limits remain documented above.

**Final speech results.** The [exact ZIP walkthrough](0.7.0-adf-final.md#packaged-retest-21977e8) confirmed both import completion messages in 10 of 10 saves and all four post-import CSV sequences per browser. Both browsers spoke all eight quota errors. During setup, starting before Orca finished reading the page interfered with focus. After automatic reading finished, both browsers passed. See the report for all four early interruptions.

**All 12 additional runs passed on 21977e8.** Use the [four additional checks](#csv-speech-replacement-7551aeb) on the extracted ZIP in each browser. All three passed the redesigned form, fresh assertion after 0.5.0 upgrade, single advance on concurrent HOTP, and edited note and normalized icon recovery. In total, 47 functional runs, six simulated provider matrices and 12 additional runs returned zero with nonempty logs. These 65 runs overlap in journey coverage.

## Compact local snapshots cef3091

The [replacement ZIP](2026-12-19-candidate.md#build-cef3091) keeps a separate protected snapshot boundary for GitHub and S3. All provider tests below use synthetic data. No live accounts or physical hardware participated.

- **Passed, source.** Run `bun run test:browser-extension` and the mounted suites in `frontend/test/extension-hooks`. The GitHub storage fixture starts with 100 versions of one small PNG. After the first unchanged sync the two serialized encrypted fields together measure less than 10% of their prior length. The next poll makes no local write. Two offline changes sync once and all 102 revisions restore. This compares serialized fixture sizes, not the total browser quota or typical icon savings.
- **Passed, package.** Set `KEYVAULT_DIST` to the extracted ZIP directory. Run `node frontend/test/e2e/github-vault.mjs --storage-matrix` with and without `--s3-primary` in Chrome, Brave and Chromium. All six runs retained 12 remote revisions and seven current local rows, including a deletion marker. Each run restored from three independent checkpoints and exercised zero, one and two backups using connection files. Deep and recovery checks agreed with the full revision counts. The recovery phases made no writes.
- **Passed, package.** Run the same script with `--edit-delete`, each of `--delete-first` and `--edit-first`, and each of `--keep-local` and `--keep-remote`. Use Chrome with GitHub and Brave with `--s3-primary`. All eight combinations passed after offline restart and preserved the unrelated login.
- **Passed, signed-out URLs.** The home page, GitHub Issues, current and 0.5.0 browser guides and public privacy policy returned HTTP 200 after redirects. This checks availability only. Publisher verification remains separate.
- **Passed after fixture setup, package.** On the same two browsers run `--wallet-compat` instead of `--edit-delete`, retaining the respective primary choice. The first attempts stopped before browser setup because the mobile reader lacked its CSV dependency. Run `npm ci --ignore-scripts` in the archive's `mobile` directory and retry. Both verified 10 remote revisions with seven current local rows after the move, 14 remote revisions after note and icon updates and 17 after removal. Restores retained the icon. After removal and sync the snapshot contained no PNG data, showed the initial and retained unrelated records. The original wallet ciphertext remained unchanged.
- **Passed, package.** All 12 supplemental runs passed for form fields, authenticator upgrades, concurrent HOTP and cloud items. The backup, connection, cloud storage and S3 backup scripts also passed in all three browsers.

All seven offline verifier tests passed with `python3 scripts/test_verify_chrome_release.py` using generated fixtures. The security workflow and six non-Chromium CI jobs passed. The public Chromium digest and signature checks are still pending.

**Store assets and manifest, cef3091.** ImageMagick identify reported five 1280 × 800 sRGB screenshots, a 440 × 280 small tile and a 1400 × 560 marquee in `docs/releases/chrome-store-0.7.0`. The extracted 0.7.0 manifest still lists favicon and idle as optional. It requests no unlimited storage or native messaging permission. The dashboard preview and publisher declarations remain unchecked. All three unpacked upgrades passed with synthetic data. They retained the encrypted pending login, allowed cancellation before exporting the original key and isolated storage at a different extension path.

Rechecked the 23-file extraction against the archive. The only declared page scripts were passkeyPage.js, passkeyBridge.js and contentScript.js. An independent scan of all packaged JavaScript found no page messaging entry points, PGP message marker, Shamir recovery label, Drive app-data scope, CLI creation instructions or browser transfer label. These checks supplement the build guards and the encrypted-record restore fixtures.

**65 local functional runs passed on cef3091.** Repeat the [47 functional, six recovery and 12 supplemental runs](#import-completion-replacement-21977e8) with the clean extraction and the production wallet frontend from cef3091. Every run exited zero with nonempty output. Outside the two wallet runs the 336 main and 63 supplemental accessibility scans returned no findings. Each wallet run again showed seven initial target-size findings that cleared when centered. The backup paste field still returned incomplete contrast checks. See the [wallet observations](0.7.0-wallet-ux-final.md) for the limitations of the sampled website and dialog checks. The 65 runs do not establish every accessibility variant or constitute release approval.

**Wallet contrast follow-up, cef3091.** Both packaged wallet runs logged a clear hit test at all four interior corners of the backup input. The normal computed foreground was RGB (245, 245, 250) on (31, 31, 40). Linearizing each sRGB component, weighting by 0.2126, 0.7152 and 0.0722, and comparing relative luminances with 0.05 added to each gives **15.04 to 1** in both browsers. The lowest sampled website button ratio was 13.17 in Chrome and 13.26 in Brave. These results cover the measured text only. Placeholder and validation states, other website contrast checks and five incomplete provider picker focus checks need separate treatment.

**Focused package diagnostic.** In an isolated copy of the wallet runner with the same cef3091 ZIP, read `getComputedStyle(el, "::placeholder")` for #backupInput at 240 × 410 CSS pixels and 200% zoom, then submit malformed JSON and inspect the input and alert against the nearest opaque background. Chrome and Brave both reported opacity 1 and 15.04 to 1 for the placeholder and the same ratio for the invalid input. The alert measured 9.52 to 1 (RGB 253, 164, 175 over 22, 22, 29). The five incomplete provider picker checks in each browser concerned two Radix focus guards, the header, hero and footer. Those regions contain elements with nonnegative tab indices. The ordinary Tab loop, reverse Tab, Escape and focus restoration passed. Check attempted focus on the hidden background separately.

**Provider picker focus passed, cef3091.** At 320 CSS pixels and 200% zoom with the simulated wallet, wait for Connect wallet to finish opening. For each rendered, nonnegative-tab-index element outside the dialog matching `header a,header button,.hero a,footer a,[data-radix-focus-guard]`, call `focus({preventScroll:true})`. Check `dialog.contains(document.activeElement)` immediately and again after two animation frames. In each of Chrome and Brave, all 11 attempts (eight links, one button, two focus guards) kept focus inside at both observations. Tab, reverse Tab, Escape, trigger focus restoration and reopening also passed. This covers the five regions flagged as incomplete by axe in this fixture. It does not establish screen reader behavior across all wallet providers.

**Signing passed, cef3091.** All seven CI jobs and the security workflow passed. The [public digest, local package hashes and verification instructions](2026-12-19-candidate.md#build-cef3091) cover the exact 23 files tested. No upload, tag, submission or publication occurred.

**Reproducible run list.** The [75 packaged results](0.7.0-cef3091-runs.json) include the 65 local runs, eight conflict cases and two wallet transfers after fixture setup. Run each listed command after `node frontend/test/e2e/` from a clean archive of the specified commit. Set `KEYVAULT_DIST` to the extracted ZIP directory and `KEYVAULT_UX_SITE` to the local production wallet build. For upgrade tests use the extracted 0.5.0 package as `KEYVAULT_LEGACY_DIST`. For accessibility runs set `KEYVAULT_AXE_SOURCE` to axe-core 4.10.3. Use `KEYVAULT_BROWSER=/usr/bin/google-chrome KEYVAULT_LOAD_CDP=1` for Chrome and only `KEYVAULT_BROWSER=/usr/bin/brave-browser` for Brave. Unset both variables for Playwright Chromium. Each test must finish its assertions and exit zero. The list excludes ad hoc diagnostics and makes no claim of full accessibility coverage.

## Narrow backup comparison

**Finding 20 reproduced on cef3091.** In Chrome and Brave run the updated `github-vault.mjs --backups` with the earlier extraction. With GitHub and two S3 copies, a 240 px viewport left 154 px for a 187 px table. Authenticators wrapped across 13 lines. Both browsers failed the new test. At 280 and 320 px words still broke, while 360 and 480 px fit. An isolated first layout attempt fixed overflow but still split labels.

**Passed locally.** The revised grid uses the exact number of destinations with a full row for each label in narrow containers. Chrome and Brave each passed all five widths, all seven row headings and 21 data cells were accessible, and all 54 scans per browser passed. The old signed package is superseded. Recheck the replacement ZIP before signing.

**Packaged comparison passed on e7d8246.** Run `node frontend/test/e2e/github-vault.mjs --backups` on the [replacement ZIP](2026-12-19-candidate.md#build-e7d8246) in fresh Chrome, Brave and Chromium profiles. All 15 browser and width combinations passed the label, overflow, row header and cell checks. The three suites also returned 162 clean accessibility scans across their sampled states. These scans are separate from the five explicit width assertions.

**Recovery and zoom, e7d8246.** All six GitHub and S3 simulated matrices passed on the extraction. Each completed three independent checkpoint restores and three connection-file checks with 12 remote revisions and seven local records. At 200% real tab zoom with a 700 CSS pixel viewport height, Chrome and Brave both exposed four column headers, seven row headers and 21 data cells in the native accessibility tree at 240, 280, 320, 360 and 480 CSS pixels. The initial element-only screenshot method yielded blank captures. Exclude those captures from visual evidence.

**Finding 20 closed on e7d8246.** After centering the table, wait for two animation frames and use Page.captureScreenshot for the full viewport at 200% zoom. Both new runs passed. The five pairs of Chrome and Brave images were byte-identical. Synthetic captures at [240](0.7.0-ux/comparison/240.png), [280](0.7.0-ux/comparison/280.png), [320](0.7.0-ux/comparison/320.png), [360](0.7.0-ux/comparison/360.png) and [480](0.7.0-ux/comparison/480.png) CSS pixels replace the blank captures. At 240 the two backup numbers sit below their labels, and all seven rows and 21 counts fit without sideways scrolling. At 360 the labels occupy the original left column.

**Finding 20 reopened after public CI.** [All 75 local functional runs](0.7.0-e7d8246-runs.json) passed on the e7d8246 ZIP, including eight edit/delete outcomes and two wallet compatibility runs. The 399 non-wallet scans reported no findings. Wallet target-size findings disappeared after centering, with incomplete scans still separate. [Public Chromium](https://github.com/lousydropout/keyvault/actions/runs/50563437741/job/156018966591) failed the same `github-vault.mjs --backups` assertion at 360 CSS px. “Authenticators” split despite zero horizontal overflow. Do not sign this ZIP. Retain the failing assertion and check the replacement in CI.

**360 px follow-up.** Keep the row label intact and stack the comparison at container widths up to 340 px. The unmodified five-width assertion and the full synthetic two-backup scenario passed on a local rebuild in Chrome, Brave and Chromium. Each browser restored from either S3 backup independently with GitHub offline. Package and public checks remain pending.

## Replacement comparison c290825

The [c290825 package](2026-12-19-candidate.md#build-c290825) passed both tab zoom walkthroughs at 200%. With the same synthetic GitHub primary and two S3 backups, repeat the comparison capture procedure above. Chrome and Brave produced byte-identical PNGs at [240](0.7.0-ux/c290825/240.png), [280](0.7.0-ux/c290825/280.png), [320](0.7.0-ux/c290825/320.png), [360](0.7.0-ux/c290825/360.png) and [480](0.7.0-ux/c290825/480.png) CSS px. Each accessibility tree retained four column headers, seven row headers and 21 cells. The 360 px image shows “Authenticators” intact above all three counts. Both walkthroughs finished independent restores. All six simulated storage matrices also passed with three independent checkpoint restores each. Public Chromium still needs to confirm the 360 px result.

## Browser regression evidence by finding

Use the linked reports for the original reproduction, affected build and specific reruns. Repeating an automated scenario on a replacement package does not repeat its native screen reader session.

| Findings | Checks and evidence |
| --- | --- |
| 01–10 | [Initial reproduction and changes](0.7.0-ux.md#findings-in-priority-order) and [regression commands](0.7.0-ux.md#regression-coverage) cover dialog focus, navigation, search, field contrast, narrow controls, feedback and setup guidance. |
| 11–15 | [Second walkthrough](0.7.0-ux.md#follow-up-after-the-local-merge) and [verification](0.7.0-ux.md#follow-up-verification) cover passkey retry, counter entry, incomplete note search, warnings and logout focus. |
| 16–19 | [Reproduction and rerun](0.7.0-ux-final.md#repeat-the-affected-checks) for HOTP and Deny in `e2338ce` and both deletion prompts in `14952e2`. |
| 20 | [Public failure and replacement zoom evidence](#replacement-comparison-c290825). The [public 360 px rerun](https://github.com/lousydropout/keyvault/actions/runs/50564430694/job/156022079375) passed on c290825. |
| 21–23 | [Original failures](0.7.0-adf-final.md#findings-on-the-earlier-zip-in-priority-order) for sensitive export, keyboard Fill and protection notifications. See [integrated speech results](0.7.0-adf-final.md#integrated-speech-check) and the [later export rerun](0.7.0-adf-final.md#packaged-retest-21977e8). |
| 24–26 | [Viewport reproduction and rerun](0.7.0-adf-final.md#viewport-follow-up) for import failure and setup mismatch in `4526966`. Generator wrapping was addressed separately in `540179a`. |
| Import completion | [Ordering experiment and quota retries](0.7.0-adf-final.md#import-completion-follow-up) and [packaged speech counts](0.7.0-adf-final.md#packaged-retest-21977e8) after `83e8dcc`. |
| Storage | [Backup removal and target size](0.7.0-storage-keyboard-final.md) in `61acf55` and `9f5a28b`. The packaged backup scenario passed in all three browsers on c290825. |
| Wallet and authentication | [Original wallet checks](0.7.0-wallet-ux-final.md) and [authentication cross-check](0.7.0-authentication-final.md#journey-cross-check) distinguish local simulations from deferred hardware and live transactions. Wallet axe observations remain separate from functional exit codes. |

## Additional provider cases on c290825

Use the [verified extraction](2026-12-19-candidate.md#build-c290825) as `KEYVAULT_DIST` on Linux. Run each command with `node frontend/test/e2e/` before the filename. Set `KEYVAULT_BROWSER` to `/usr/bin/google-chrome` (159.0.8154.112) with `KEYVAULT_LOAD_CDP=1`, then to `/usr/bin/brave-browser` (159.1.101.66) with the CDP flag unset. The fixtures use isolated profiles and simulated services. Each pass means the assertions matched the stated outcome and the process exited zero.

| Runner and arguments | Expected and observed | Chrome | Brave |
| --- | --- | --- | --- |
| `github-vault.mjs --first-backup-offline` | First backup denied, second advanced, retry repaired only the failed copy. | Passed | Passed |
| `github-vault.mjs --expired-token` | GitHub 401 retained the edit. A replacement token synced it once and survived lock. | Passed | Passed |
| `github-vault.mjs --interrupt-migration` | Interrupted 0.5.0 migration and lost reply produced one published commit. | Passed | Passed |
| `github-vault.mjs --wallet-to-s3` | A fresh profile recovered saved and pending records after the wallet to S3 move. | Passed | Passed |
| `github-vault.mjs --scheduled` | Weekly verification survived restart and ran a due deep check followed by a quick check without writes. | Passed | Passed |
| `github-vault.mjs --scheduled --disable-during-check` | Turning off scheduled checks during verification survived the result update. | Passed | Passed |
| `cloud-storage.mjs --interrupt-export` | Lock or navigation cancelled delayed JSON operations. Fresh export and import succeeded. | Passed | Passed |
| `cloud-storage.mjs --s3-backup --lost-reply` | A lost reply caused no duplicate write. The backup restored with the primary offline. | Passed | Passed |
| `cloud-storage.mjs --s3-backup --same-host` | Separate prefixes on one host recovered after denied access. Only a successful deep check cleared the missing-object warning. | Passed | Passed |
| `cloud-storage.mjs --s3-backup --grouped` | A valid group did not hide a missing original. Retry made no write. | Passed | Passed |
| `automatic-sync.mjs --packaged` | Two profiles recovered offline edits after an outage. Requests carried no ambient credentials. See launcher correction below. | Passed after launcher fix | Passed |
| `github-vault.mjs --independent` | Both disconnected edits survived a fresh restore. A late acknowledgement after logout left local stores empty. | Passed | Passed |
| `github-vault.mjs --s3-primary` | Three profiles converged after a stale write and a lost reply. | Passed | Passed |
| `github-vault.mjs --hotp-race --keep-local` | The higher counter survived choosing the older local record. | Passed | Passed |
| `github-vault.mjs --hotp-race --keep-remote` | The higher counter survived choosing the older GitHub record. | Passed | Passed |
| `github-vault.mjs --note-edit` | A note-only edit during a delayed acknowledgement survived clean restore. | Passed | Passed |
| `github-vault.mjs --import-during-sync` | CSV update and addition during delayed sync restored with the original note and authenticator. | Passed | Passed |

Chrome initially timed out waiting for a service worker before automatic sync began. The old runner ignored the Chrome loading flag. Test-only commit `63bb514` uses the shared profile launcher and its installed extension ID. Repeating the same packaged test passed in Chrome, Brave and Chromium. No extension files changed.

All [75 primary functional runs](0.7.0-c290825-runs.json) passed separately. The 399 non-wallet axe scans reported no findings. Each wallet run included 43 scans. Seven target-size flags per browser cleared when centered. The import and invalid JSON contrast checks remained incomplete even when centered. Keep these qualifications with the functional results.

[Public Chromium](https://github.com/lousydropout/keyvault/actions/runs/50564430694/job/156022079375) passed the entire provider restore step, including the 360 px assertion that failed on e7d8246. Finding 20 is closed on c290825.

## Signature verification on c290825

[All seven public suites](https://github.com/lousydropout/keyvault/actions/runs/50564430694) and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50564430667) passed. [Package verification](2026-12-19-candidate.md#build-c290825) passed against the public ZIP digest and original upload identity, with all 23 files matching. The later launcher change affects only a test. No upload, submission or tag.

## Wallet evidence on c290825

[Wallet and authorization cross-check](0.7.0-c290825-assertions.md#wallet-and-optional-authorization-checks) records the production fixture walkthroughs, both Hardhat runs, and the local Anvil publication and recovery runs separately. All four development commands exited zero. [Unnumbered browser output](0.7.0-c290825-assertions.md#checks-with-unnumbered-output) adds results for setup, storage, field detection and authentication. These checks do not cover live provider accounts or the Store-managed update path.

## Guide check on c290825

Eight synthetic Chromium capture runs passed on the extracted ZIP. Repeated the [illustration procedure](0.7.0-docs-final.md#listing-images-and-guide) at 400 × 2100 after manual deep verification. The verification section grew from 368 × 879 to 368 × 1090 with the new stacked counts. Replaced the browser guide image and rendered only the browser PDF in a clean archive. Pixel comparison of all 36 pages changed only page 8. Inspected pages 8 and 9 with Poppler and checked all 84 internal link targets against the 26 named destinations. The five listing images and both promotional graphics reproduced byte for byte from the checked-in sources. The publisher dashboard remains unverified.

## D14 damaged remote icon batch

**Passed on the [c290825 extraction](2026-12-19-candidate.md#build-c290825).** Set `KEYVAULT_DIST` to the extracted ZIP and run `node frontend/test/e2e/github-vault.mjs --cloud-items` with the [Chrome and Brave settings](#additional-provider-cases-on-c290825), then with both browser overrides unset for Playwright Chromium. Each run uses disposable Linux profiles and an in-memory GitHub fixture.

After syncing the synthetic note and icon, the fixture truncates the last numbered batch and recalculates its Git metadata without changing the vault manifest. All three browsers rejected restore. The receiving profile had no vault key, primary connection or pending records, and the fixture recorded no new write. After restoring the original object, retry in the same profile decoded the 16 px icon. A truncated replacement PNG was rejected, cancellation kept the original, and explicit removal returned to the initial. This checks a damaged numbered batch, not a live repository or a damaged checkpoint with intact originals.

The full default `node frontend/test/e2e/github-vault.mjs` scenario also passed in Chrome, Brave and Chromium after the fixture change. It still rejects the altered manifest before saving local data and covers concurrent edits, logout, migration and restoration.

## Signed-out checks after 2b6bf37

All 32 anonymous downloads from `https://raw.githubusercontent.com/lousydropout/keyvault/main/` matched `git show 2b6bf37:<path>` byte for byte. Checked the repository and extension READMEs, PRIVACY.md, browser guide and PDF, Chrome notes, Store description and privacy worksheet, 17 browser illustrations and seven Store graphics. This includes the updated page 8 and the numbered S3 cards. Independent anonymous GETs returned HTTP 200 for the [live listing](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo), [support](https://github.com/lousydropout/keyvault/issues) and [policy](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md). The listing still references 0.5.0 and both correct links. These checks do not inspect the publisher preview or certify the disclosures.

## Publisher review access

**Blocked.** On December 19, Chrome refused read-only browser automation for the existing developer dashboard with “The extensions gallery cannot be scripted.” The signed-out checks above cover the public listing only. No publisher fields changed. The requested owner decision is pending. This is not a deferral.

1. Open **Keyvault Password Manager** in the developer dashboard. Confirm the item ID is `mgdcnfdccekpbegddnhalbibogjohfoo` and check whether Verified CRX Uploads is enabled. Do not change the setting.
2. Compare the category, support and privacy links with the [listing worksheet](../releases/chrome-store-0.7.0-privacy.md#listing). Record which version the preview shows. A 0.5.0 preview cannot verify the 0.7.0 artwork.
3. Review the permission justifications and data categories with the [publisher checks](../releases/chrome-store-0.7.0-privacy.md#publisher-checks-before-certification). Flag IP logging, service retention, transfers and treatment of free-text notes or older encrypted records for owner confirmation. Leave the current disclosures unchanged.
4. Record any discrepancies. If using screenshots, crop out account details, private identifiers and keys. No upload, certification or submission is needed for this review of the current settings.

## Remaining variant register

Read this alongside the [development test paths](2026-12-18-journeys.md#results-by-journey) and [candidate results](0.7.0-c290825-assertions.md). Each status applies only to the specified environment.

| Status | Variant and limit |
| --- | --- |
| Blocked | A01 and A02 Store-managed installation and automatic upgrade to 0.7.0 require publication. The unpacked checks passed. The publisher preview and certifications are [blocked separately](#publisher-review-access). |
| Passed | F01 and F03 native import completion and sensitive export feedback on [21977e8](0.7.0-adf-final.md#packaged-retest-21977e8). This corrects the earlier open result on afd6998. No new native reader result is inferred for c290825. |
| Passed | [D01 lock speech](#d01-lock-feedback-on-c290825) and [E07 independent software scan](#e07-independent-qr-check-on-c290825). Physical scanning remains deferred. |
| Untested | D06, D07 and D11 real sign-in pages and E01, E03, E04, E08 and E09 third-party account enrollment and authentication. Use only synthetic accounts and authorized destinations. The simulated flows do not require a real account. |
| Untested | C06 waiting a real week, A03 and D03 clipboard behavior outside Linux, A04 isolation under a second OS login, and G09–G10 hosted service outage. Simulated time, disposable profiles and loopback are the tested environments. |
| Untested, explicitly deferred | Physical-device scenarios, additional older-client migrations, full live GitHub and S3 rehearsals, and funded wallet activity. Retain the owner's separate quick-check observation and the local Hardhat results. |
| Excluded | B06 Drive, H01–H07 messaging, CLI and native helpers. Historical results do not imply these features ship in 0.7.0. Mobile preview tests M01–M06 are recorded separately from extension coverage. |

## E02 native tab picker on c290825

**Passed in Chrome and Brave.** Use the [verified extraction](2026-12-19-candidate.md#build-c290825) in disposable Linux profiles on separate private Xvfb displays. Run the [Scan tab steps](../releases/chrome-0.7.0-hands-on.md#e02--camera-and-tab-sharing) using only the extension page and a synthetic tab showing the public demo image. No fake capture grant or replacement of getDisplayMedia was used. Press Escape in the first picker and retry. Select the fixture tab and use the browser’s Share button. The first Brave attempt missed the button because its dialog height differed from Chrome. Selecting the correct button worked.

Both browsers reported cancellation without changing the pending queue. After sharing, both produced this [identical preview](0.7.0-ux/c290825/native-tab-preview.png) for Keyvault Demo, alex, HOTP next 42. The video stream observed on playback was inactive with every track ended before saving. Start over preserved the original queue. A separate synthetic counter of 9007199254740993 also survived native capture in both browsers. This does not exercise a physical camera.

### E10 native chooser on c290825

Passed in headed [Chrome](0.7.0-ux/c290825/ch-native-passkey.png) and [Brave](0.7.0-ux/c290825/br-native-passkey.png) on Linux with the extracted release ZIP. Use a fresh profile and isolated display per browser. Serve the popup fixture over loopback HTTPS at signin.example.test with a temporary certificate trusted only by the disposable test environment. Leave virtual authenticators off. Register and sign with Keyvault, start another request and select **Use browser instead**.

Expected and observed in both browsers — Keyvault closed its approval window. The request remained pending after 650 ms and the browser offered a phone or tablet and a USB security key for example.test. Escape returned `NotAllowedError` with just the site tab left. No device was selected. This covers browser handoff and cancellation. Physical authentication remains deferred.

An earlier intercepted page without valid TLS returned the same error immediately, even without the extension. That attempt does not count as a cancellation test. The pending request and visible chooser distinguish the successful runs.

### D01 lock feedback on c290825

Passed in Chrome and Brave on the extracted candidate ZIP. In isolated X11 sessions with private profiles, run Orca with Speech Dispatcher and eSpeak NG routed to a private ALSA file. In a 360 × 740 panel tab, protect a synthetic vault with a passphrase, select All sites, expand the sample login and use Shift+Tab to reach Lock vault. Press Enter and wait for Unlock.

Both runs generated “Lock vault button” followed by “Unlock Keyvault heading 1 clickable” and rendered Unlock. Both produced audio data. Neither synthetic password nor passphrase appeared in the speech output. This checks the spoken destination through Orca's output log and synthesis, without a human listening test. The earlier forward Tab test crossed into browser controls and gave inconclusive speech evidence.

### E07 independent QR check on c290825

Passed in headless Chrome and Brave using the extracted candidate ZIP. In a temporary copy of the otp-transfer fixture, capture the rendered setup canvas after successful passphrase confirmation. Cancel and incorrect passphrases must leave no QR. Read the synthetic PNG using ZBar 0.23.93 with `zbarimg --quiet --nodbus --raw`, then parse the URI locally with PyOTP 2.9.0. Compare the issuer, account, algorithm, digits, starting counter and first code to the fixture and the extension's Generate code result.

Both scans recovered Store, alex, SHA256, eight digits and counter 9007199254740993. Both first codes matched. PyOTP's `at(0)` uses the imported initial counter. Passing that counter again as the offset produced a mismatch in the first test harness attempt. No physical handset or third-party online service was used. No QR or code is retained in this report.

### A01 native toolbar on c290825

Passed on Linux in headed [Chrome](0.7.0-ux/c290825/ch-toolbar.png) and [Brave](0.7.0-ux/c290825/br-toolbar.png). Load the extracted ZIP into a new profile on a private X11 display. On a blank tab, pin Keyvault from Extensions if needed and click its hexagonal toolbar icon using a display-level pointer event. In each profile, exactly one SIDE_PANEL context opened at the loaded extension's side_panel/index.html and the header showed 0.7.0. The first Chrome harness queried the worker before startup. Waiting for startup allowed the same unmodified package to run. Store-managed installation remains blocked pending publication.

### Public CI on 2b6bf37

All seven [test suites](https://github.com/lousydropout/keyvault/actions/runs/50566866423) and [security checks](https://github.com/lousydropout/keyvault/actions/runs/50566866389) passed. The [Chromium build log](https://github.com/lousydropout/keyvault/actions/runs/50566866423/job/156029636598) reported ZIP SHA-256 `2cd8947d00c16194b8d34244410a56af176fe693796644ca9e3506350befb84b`, matching the signed candidate's ZIP. The browser-extension tree was unchanged from c290825.

### Direct wallet contrast check on c290825

**Passed** in Linux Chrome and Brave with the extracted candidate and locally served frontend. Follow the [wallet runner instructions](0.7.0-wallet-ux-final.md) with axe-core 4.10.3. The original incomplete node is the paste textarea `#backupInput`. It is separate from the file selector.

In the empty import form and after submitting a single opening brace, inspect the unblended foreground and background and require a text contrast ratio of at least 4.5 to 1. In both states and browsers the text and fill were RGB (245, 245, 250) over (31, 31, 40), with full opacity throughout the ancestor chain, no gradient and no placeholder. The [runner](../../frontend/test/e2e/wallet-ux.mjs) now independently asserts the ratio. Both full reruns measured 15.04 to 1 twice and passed the functional checks. Each included 43 panel scans. The incomplete axe results remain in the logs.

### Additional desktop authorization and backup checks

**B04 passed** in Linux Chrome and Brave. From a clean c290825 source archive run `bun run test:github-device` with each browser executable specified by `KEYVAULT_BROWSER` and `KEYVAULT_LOAD_CDP=1` for Chrome only. Both simulated GitHub flows allowed retries following denial and expiry, then approved the synthetic OAuth client. This optional build does not establish live OAuth support in the release ZIP.

**G04 passed** in both browsers. In a disposable copy of the same archive, use the executable and extension loading method from extension-profile.mjs in publication.mjs. Preserve the localhost resolver and separate profile directories. Run `node frontend/test/e2e/publication.mjs --hardhat-github` with local Hardhat and simulated GitHub. Three manual backups preserved all queued changes without a transaction. One explicit publication confirmed all three revisions on both profiles. The file limit prevented stale publication, later edits copied successfully, and disconnect retained the files. These are local development builds.

**G07 and G08 passed** using the same disposable launcher with `--hardhat-race` on Chrome 159.0.8154.112 and Brave 159.0.8154.107. Both browsers passed the [12 same-login cases](0.7.0-c290825-assertions.md#wallet-and-optional-authorization-checks), independent in-flight edits, exact acknowledgements, preservation of unrelated changes and fresh restore. This repeats the Chromium development scenarios with each desktop browser separately.

### Wallet target spacing on c290825

**Passed with a scroll-position limitation.** Repeat the wallet walkthrough with axe in Chrome and Brave. Before each centered rescan, focus each flagged target and check its rectangle and pointer hits using document.elementFromPoint. In delete review, save repository and destinations, all six focused controls were at least 32 CSS px high and the nine samples at offsets of −11, 0 and 11 px along each axis hit the intended control or its descendants.

At pinned endpoint, “How do I connect a second browser?” was initially partly above the viewport. Focus moved the top from −12.5 to 225.5 CSS px. The 258 × 20 px disclosure relies on spacing. The ±11 px vertical probes fall outside it. Repeating at ±9 px inside the control passed. The closest other visible interactive rectangle was 22 px from the disclosure center in both browsers. Check buttons, inputs, links, summaries, selects, textareas, button roles and tab stops, excluding ancestors and descendants. Both complete reruns passed. Centering cleared the initial axe flags. This does not guarantee a full target at arbitrary partial scroll offsets.

### Journey coverage reconciliation

Compared the first column of the [flow definitions](../guide/flows.md) with the assertion and ID columns of the [browser evidence](0.7.0-c290825-assertions.md), expanding inclusive ID ranges and counting shared assertions for each listed journey. Of 86 A–G IDs, 85 have at least one mapped result. B06 is the excluded Drive integration. The 58 IDs in printed assertions and 27 more in the supplemental tables cover different test environments. This count does not establish that every variant passed. Keep the [remaining variant register](#remaining-variant-register) with these results.

### C07 manual deep check announcement

**Failed intermittently on c290825.** Reproduced the [earlier observation](0.7.0-ux-final.md#accessibility-evidence-and-limits) using the extracted ZIP with Linux Chrome and Brave, private X11 displays, separate profiles and Orca with Speech Dispatcher. Route synthesized audio to a private file. Run the headed github-vault.mjs --backups fixture with GitHub and two simulated S3 locations. At the manual deep check, focus Run deep verification and press Enter. Hold the manifest read for 1.8 seconds and release. Wait for the successful report and leave focus alone for at least 3.8 seconds. Repeat three times, checking the speech output between activation and the next attempt. Compare the simulated objects before and after.

Expected a spoken outcome on each completion. All six visible reports matched and the objects were unchanged. Brave conveyed the result once in three tries. Chrome conveyed it twice, including one statement that all locations shared the same history. Hearing only the button name does not establish the outcome. In a separate experimental build, adding a persistent status while keeping the changing button name missed all six results. That experiment was discarded.

**Passed on the local fix.** Keep the focused action name stable and present progress separately in the persistent status. Derive its completion text from the same summary as the visible heading. The [C07 regression](../../frontend/test/e2e/github-vault.mjs) failed in Chrome and Brave on the original ZIP. The revised production build passed both full backup suites, including recovery from the second backup alone. The initial isolated fix and the final source build each produced the correct deep verification announcement exactly once for three of three activations per browser. No provider objects changed during verification. Repeat on the replacement ZIP before signing.

### Replacement 28b4dc8

**Passed for C07.** Two clean archives of 28b4dc8 with separate frozen installs and different time zones produced byte-identical ZIPs with SHA-256 `6bbf1c5601fdcfa43808f35d5009a720d4649da395cc351cadc564a077b8b52e`. Repeated the [manual deep check](#c07-manual-deep-check-announcement) on a fresh extraction. Each browser announced “Deep verification. All backups match” exactly once per manual completion, three of three in Chrome and three of three in Brave. A separate scheduled verification in Brave finished before the first manual activation and is outside this count. Both browser backup runs passed with 54 clean axe scans each. The mounted UI suite passed 391 tests.

**Passed 109 functional runs on the replacement ZIP.** The [run ledger](0.7.0-28b4dc8-runs.json) records browser, command, status, exit code and accessibility scans for 44 Chrome, 44 Brave and 21 Chromium runs on Linux. Use [these browser settings](#additional-provider-cases-on-c290825), set KEYVAULT_DIST to the new extraction, KEYVAULT_LEGACY_DIST to extracted 0.5.0, KEYVAULT_UX_SITE to the local production wallet site and KEYVAULT_AXE_SOURCE to axe-core 4.10.3. Place both ZIPs under browser-extension/packages for unpacked upgrade. Run the legacy reader setup below first and serialize localhost server tests.

- **Passed after fixture corrections.** Brave wallet compatibility with S3 initially stopped before loading the extension because the mobile fixture lacked papaparse. Run `npm ci --ignore-scripts` in the archive's mobile directory. A retry using a relative unpacked path timed out on extension discovery. The absolute path passed. Concurrent automatic-sync fixtures competed for port 8787. The separate Brave retry passed after Chrome released the port.
- **Passed named assertions.** Compared each browser, command and PASS message with the [c290825 index](0.7.0-c290825-assertions.md). Of 311 previous combinations, 308 were unchanged. C07 retained the schedule checks and added a persistent result and stable action in all three browsers. D14 added a damaged icon restore check in each browser. The new total is 314. The [development builds and separate manual checks](0.7.0-c290825-assertions.md#chrome-and-brave-walkthrough-coverage) retain their original scope.
- **Accessibility observations.** Of 1,327 panel scans, 16 carried observations, eight per wallet run. These include the [scroll-dependent target sizes](#wallet-target-spacing-on-c290825) and [incomplete contrast checks](#direct-wallet-contrast-check-on-c290825). Both browsers again measured 15.04 to 1 on the empty and invalid input. The focused spacing probes belong to c290825.
- **Passed separately.** Repeat `node frontend/test/e2e/credential-memory.mjs` on each of the three browsers. All three retained usernames in the idle list without the synthetic password, note or masked field markers after collection. The CSV preview retained at most one matching record. Lock during editing cleared sampled markers. This sampling does not prove erasure. All seven offline release verifier tests passed.

### Variant evidence disposition for 28b4dc8

Use the [99 flow definitions](../guide/flows.md) for expected outcomes, the [journey table](2026-12-18-journeys.md#results-by-journey) for alternate paths, and the following register for the applicable build and outcome. Each status applies to the specified environment. This is a record of coverage, including omissions.

| Status | Scope | Procedure and observed result |
| --- | --- | --- |
| Passed | 28b4dc8, Linux, isolated browsers and simulated providers | [109 commands with exit codes and scan counts](0.7.0-28b4dc8-runs.json). Follow [replacement setup](#replacement-28b4dc8) and the [assertion index](0.7.0-c290825-assertions.md). The C07 and D14 assertion changes are recorded above. |
| Passed | Earlier build or development fixture | [Manual and development evidence](#release-evidence-index) and [supplemental browser coverage](0.7.0-c290825-assertions.md#chrome-and-brave-walkthrough-coverage) identify the source for each additional path. B04 optional OAuth, local Hardhat and Anvil use separate builds. The M01–M06 emulator results cover the mobile preview only. |
| Failed | Superseded packages and fixture attempts | [Regression index](#browser-regression-evidence-by-finding), [C07 speech](#c07-manual-deep-check-announcement) and [fixture corrections](#replacement-28b4dc8). Retain these failures alongside the successful reruns. |
| Blocked | A01, A02 Store delivery and publisher review | [Publisher checks](#publisher-review-access) require dashboard access. Store-managed installation and upgrade require an available Store version. Unpacked install and upgrade were exercised separately. |
| Untested | Live accounts, other operating systems and real service outages | [Variant limits](#remaining-variant-register) and [live storage exclusions](0.7.0-storage-final.md#coverage-and-skipped-live-configurations). Provider simulations do not establish live service behavior. The owner's observation remains independent. |
| Untested | Mobile preview variants | M02 failed writes with unrelated rows and M05 browser fallback lack corresponding physical-device evidence. See the [development matrix](2026-12-18-journeys.md#results-by-journey) for individual emulator cases. |
| Untested in this release | Deferred or excluded | Physical devices, funded transactions, selected migrations and full live storage rehearsals were deferred. B06, H01–H07 and CLI tools are outside this package. Existing encrypted record preservation remains in scope. |

**Passed two additional wallet transfer runs.** Using the replacement ZIP and the setup above, repeat `github-vault.mjs --wallet-compat --s3-primary` in Chrome and `github-vault.mjs --wallet-compat` in Brave. These complement the opposite pair in the 109-run ledger. Both rejected unreadable input without writing, recovered all ten revisions from the selected primary without local wallet state, restored the edited note and icon, and returned to the initial after icon removal. This makes 111 passing functional runs across the two records.

### Regression review on 28b4dc8

Read the [original KV-01 through KV-12 register](0.7.0-security-final.md#december-18-finding-register) alongside [fix commits and reproductions](0.7.0-security-final.md#replacement-disposition-by-finding), [additional regressions](0.7.0-security-final.md#other-confirmed-fixes) and the [UX finding index](#browser-regression-evidence-by-finding). Historical code observations and manual reproductions are identified in those reports. The following checks cover subsequent changes against the [replacement run ledger](0.7.0-28b4dc8-runs.json).

| Change | Regression and result |
| --- | --- |
| Protection notices, sensitive exports, Fill, generator and notes | [Before and after](#integrated-accessibility-fixes-before-repackaging) and [integrated checks](#combined-de56fb1-checks). Protection, browser-import, login-fill and panel passed on the replacement. The mounted vault search tests cover the e68cded tracking change. |
| Wallet destinations and Back focus | [Initial findings](0.7.0-wallet-ux-final.md#open-findings), corrected in 06db5bc. Both wallet-ux runs checked labels and return focus on the two Back paths. See the separate contrast and spacing observations above. |
| OTP, scanner and locked denial at zoom | [Seven original failures per browser](0.7.0-authentication-ux-final.md#reproduce-the-regression) and [integrated checks](#combined-de56fb1-checks), corrected in 2a09da7. Authentication-feedback passed in all three browsers. |
| Backup removal, Manage backup and comparison layout | [Keyboard evidence](0.7.0-storage-keyboard-final.md) and [360 px regression](#replacement-comparison-c290825). Both primary choices and the two-backup checks passed on the replacement. |
| CSV speech and successful retry | [Packaged native reproduction and verification](0.7.0-adf-final.md#packaged-retest-21977e8). The functional browser-import cases passed again on 28b4dc8. Native speech results remain tied to their recorded builds. |
| Local history size and restore | [Compaction and integrity checks](#compact-local-snapshots-cef3091), [damaged icon](#d14-damaged-remote-icon-batch) and [replacement](#replacement-28b4dc8). Both destination types passed clean-profile restoration and damaged-input checks. |
| Silent manual verification | [Failed and passed runs](#c07-manual-deep-check-announcement). 28b4dc8 passed the packaged keyboard regression and repeated native speech checks. |

KV-06 remains a development advisory. The supported frozen Bun install applies the tracked patch and runs the [five validation cases](../../contract/test/Validation.ts). An npm install does not apply that patch. Keep the tooling update and audit follow-up separate from the packaged browser runtime.

**Public CI passed on 28b4dc8.** All [seven suites and the aggregate report](https://github.com/lousydropout/keyvault/actions/runs/50569853299) and the [security workflow](https://github.com/lousydropout/keyvault/actions/runs/50569853254) succeeded on the exact source commit. The [Chromium job](https://github.com/lousydropout/keyvault/actions/runs/50569853299/job/156039004604) includes the revised C07 action and announcement regression and the damaged D14 icon test. Extracting the unique SHA-256 from its ZIP build line and passing it to the [offline verifier](2026-12-19-candidate.md#build-28b4dc8) confirmed the local ZIP, both CRX3 signatures, original upload identity and 23 files. This completes the regression review for the documented 0.7.0 extension fixes. The environment limits, development advisory and publisher checks remain separate.
