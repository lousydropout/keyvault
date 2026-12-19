# Keyvault user journeys and test coverage

[Development results and remaining checks](../reviews/2026-12-18-journeys.md)

This is the release checklist for the 0.7.0 browser experience, including the wallet page and mobile handoffs. Start with the user's goal. Follow the linked guide, try the failure path, then reopen the vault to confirm what persisted. Use disposable profiles and synthetic data.

Each ID identifies a user outcome. The last column points to the closest test suite or a manual check. A suite is a starting point for checking coverage. Its presence alone does not prove every variation passes. **Manual** means a reviewer still needs to exercise that path. Keep IDs stable when labels change.

- Run a named browser scenario with `bun run test:<name>` from the repository root. See [scripts](../../package.json) and [browser scenarios](../../frontend/test/e2e).
- `UI/name` refers to the matching [mounted panel test](../../frontend/test/extension-hooks). Run the group with `bun run test:extension-hooks`. The [public tests](../../.github/workflows/tests.yml) also cover extension logic, wallet frontend, contracts, cache and mobile.
- Check [recorded restore evidence](../reviews/2026-12-18-storage-rehearsal.md) separately. A fixture pass leaves the corresponding live check open.

## Start, protect and leave a browser

[Installation and protection](keyvault-user-guide.md#set-up-your-vault) · [Lock and logout](keyvault-user-guide.md#lock-or-log-out)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| A01 | Install from the store or load the extracted build, open the toolbar icon | Panel opens in the right profile. Verify version and extension ID before upgrading | installation + manual store and toolbar |
| A02 | Upgrade an existing unpacked profile in place | Protect existing entries, compare counts and retain the original key. A second extension ID opens separate storage | protection + manual upgrade |
| A03 | Set a passphrase and save the recovery code | Reject short or mismatched values and missing acknowledgement. Reveal, hide and copy only on request | UI/vaultGate |
| A04 | Choose no passphrase | Require the warning acknowledgement. Restart and reopen without a password prompt | protection |
| A05 | Unlock, enter an incorrect phrase, retry | Wrong phrase leaves the gate closed. A correct phrase loads the intended profile | UI/protection |
| A06 | Change protection or add or remove a passphrase | Authenticate first, cancel or complete, reopen with the chosen policy and unchanged logins | protection |
| A07 | Select each timed unlock interval | Check expiry before and after restart and wake. Reopening must respect the saved deadline | UI/rememberedKey |
| A08 | Choose browser restart or screen lock | Exercise grant, denial, revocation, ordinary idle, screen lock and restart | protection + manual OS lock |
| A09 | Rotate the local recovery code, then reset a forgotten phrase | Require acknowledgement. Old code fails after rotation. A code alone cannot rebuild a cleared profile | protection |
| A10 | Lock during fill, export, editing or a second open panel | Hide secrets everywhere, cancel stale work, keep local data for the next unlock | protection, credential-memory |
| A11 | Expand logout, cancel, then confirm with pending edits | Warn before clearing. Cancel preserves state. Confirm clears local and session data, keeps remote history and returns to setup | github-vault |
| A12 | Clear site access or change browser permissions | Restricted tabs offer no inappropriate reload or fill. Revoked access requires a new grant | login-fill + manual browser permissions |

## Choose or reconnect storage

[GitHub](keyvault-user-guide.md#connect-a-private-repository) · [S3 and Drive](keyvault-user-guide.md#use-s3-or-google-drive) · [Sync](keyvault-user-guide.md#sync-between-browsers)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| B01 | Create a private repository on GitHub or select an existing one | Normalize names and show manual instructions if opening a tab fails. Reject public repos, forks and wrong owners | github-vault |
| B02 | Create a repository through advanced setup | Verify account and name before creation. Replace the setup token with repository credentials | github-vault |
| B03 | Connect with a repository token and create a vault | Require key download, verify destination and stop on existing history or missing permissions | github-vault |
| B04 | Use a build with optional GitHub device sign-in | Confirm account, handle denial and expired codes. Stock build offers token setup | github-device + manual live sign-in |
| B05 | Create S3 primary with bucket URL, region and access keys | Verify conditional writes and read-back. Test a temporary session, denied access and wrong region | cloud-storage + live S3 |
| B06 | Create Drive primary using browser sign-in or a temporary token | Bind to the correct account. Cancel, renew or reconnect without overwriting a vault | cloud-storage + manual live Drive |
| B07 | Save online, offline and after a restart | Local pending changes survive failure. Reconnect, sync and verify on a second browser | github-vault |
| B08 | Run Sync now while automatic sync is active | Avoid duplicate commits. Handle a lost reply by checking remote history before retry | github-independent, UI/githubStorage |
| B09 | Edit different logins on two browsers | Preserve both edits after both profiles refresh | github-independent |
| B10 | Edit the same login or delete on one browser | Review both versions, hide secrets initially, choose each outcome and verify convergence and unrelated edits | github-vault, UI/githubStorage |
| B11 | Replace, revoke or expire a token | Reconnect to the original destination. Reject an unintended repository or account change | cloud-storage, UI/cloudSetup + manual expiry |
| B12 | Upgrade a legacy GitHub vault or numbered backup | First sync upgrades supported history. Preserve originals and reject an incomplete or rolled-back source | github-vault |
| B13 | Move wallet to cloud or switch primary | Download the key and verify the destination. Cancel or interrupt before confirmation and check the original remains usable | github-vault, cloud-storage |
| B14 | Disconnect and reconnect without moving | Stop automatic writes, preserve local data and resume with verified credentials | cloud-storage |
| B15 | Remote history disappears, changes identity or loses a batch | Stop, retain the trusted checkpoint and report the problem. Never replace it silently | UI/backupHealth, github-vault |

## Back up and recover

[Multiple destinations](keyvault-user-guide.md#add-backups-without-changing-primary-storage) · [Check copies](keyvault-user-guide.md#verify-backups-in-the-extension) · [Connections](keyvault-user-guide.md#move-sync-connections-to-another-device) · [Restore](keyvault-user-guide.md#restore-access)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| C01 | Save or re-download the vault key | Require confirmation and keep the file separate from records. Cancelling saves nothing | github-vault |
| C02 | Add S3, Drive or both as backups | Keep primary unchanged. Require synced history and a distinct destination | cloud-storage |
| C03 | One backup fails while another succeeds | Identify the stale copy, retry just that copy, verify matching revisions | cloud-storage |
| C04 | Remove a backup | Stop future uploads while retaining remote files and the remaining destinations | cloud-storage |
| C05 | Download a checkpoint for each destination | Verify the correct destination and revision on restore. Try a wrong or newer receipt | UI/backupHealth, cloud-storage |
| C06 | Run a quick check after sync or on demand | Compare history and pending state. A quick result must preserve a previous deep failure warning | UI/verification |
| C07 | Run or schedule a deep check, then turn scheduling off | Read original batches, detect missing objects and compare item counts without remote writes | cloud-storage, UI/backupHealth |
| C08 | Run a two-file recovery rehearsal | Validate key and connections locally, check destinations, clear file inputs and leave the active vault untouched | cloud-storage |
| C09 | Export sync connections | Include primary, backups and credentials in a separate encrypted file. Block incomplete selections and a changed vault | UI/connectionFiles |
| C10 | Import connections into an existing vault | Preview, discard or approve. Require explicit primary switch. Wrong key, unavailable provider or denied permission leaves settings intact | UI/connectionFiles |
| C11 | Restore from connections on a fresh profile | Select both files, review destinations, verify history, restore primary and check backup roles | cloud-storage |
| C12 | Restore GitHub after logout or on a new machine | Create local protection, choose Restore, supply provider access and original key. Check with receipt and explicit opt-out | github-vault |
| C13 | Restore S3 or Drive primary from a clean browser | Use original key, destination credentials and checkpoint. Validate login, notes, icons and contacts where present | cloud-storage + manual live Drive |
| C14 | Recover from each backup with GitHub unavailable | Read only the selected provider, confirm the recovered password, leave all histories unchanged | cloud-storage |
| C15 | Recover with missing key, wrong file, tampering or no network | Stop before saving provider settings. Preserve any working profile and retrieve the original files | github-vault, UI/connectionFiles |
| C16 | Restore after browser or machine loss | Test each supported provider and account from a second physical device. Compare recent changes before retiring the first device | cloud-storage + manual second device |

## Manage and fill logins

[Logins](keyvault-user-guide.md#save-and-fill-logins) · [Extra fields](keyvault-user-guide.md#map-additional-sign-in-fields) · [Linked sites](keyvault-user-guide.md#use-one-login-on-another-website) · [Notes and icons](keyvault-user-guide.md#secure-notes-and-site-icons)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| D01 | Browse This site or switch to All sites, search and expand groups | Default to the active site. Clear stale search on tab change. Verify counts, ordering, empty results and collapsed account privacy | UI/vaultList |
| D02 | Create a login, use the active address or type another | Validate required fields, save once, cancel without changes and handle storage failure | UI/loginForm |
| D03 | Generate a password and change options | Respect selected length and character choices. Reveal, copy and hide the intended value | UI/loginForm + manual clipboard |
| D04 | Edit a login, change website or notes | Save only selected edits, preserve unrelated fields and reject stale editor state | UI/loginForm |
| D05 | Delete a login | Cancel preserves the entry. Confirm removes associated methods from the active list and syncs deletion | github-vault |
| D06 | Fill a matching login | Prefer exact matches over parents. Fill only intended visible controls on HTTPS without submitting | login-fill |
| D07 | Fill a two-step sign-in | Fill username first and password on the next step. Recheck destination after navigation | login-fill |
| D08 | Fill on another site once | Review the destination. Cancel or fill once without linking it | login-fill |
| D09 | Add or remove an additional website | Retain the original site. Verify eligibility after restoring and after removing the link | github-vault, login-fill |
| D10 | Repair a disconnected tab | Reopen via toolbar, grant access or refresh the correct tab. Never fill a changed origin | login-fill |
| D11 | Detect, pick or manually name additional fields | Exclude username and password duplicates. Select extras, test fill, then cancel or save | form-fields |
| D12 | Reuse mappings on another login | Restrict reuse to the saved host and port. Test ambiguous, hidden and missing controls | form-fields |
| D13 | Create, search, edit or delete a secure note | Search titles, keep bodies collapsed, verify retry and sync. Wallet-only mode excludes notes | UI/notes, cloud-storage |
| D14 | Enable or hide icons, upload or remove one | Validate images and fall back to initials. Verify grouping and sync | UI/siteIcons, cloud-storage |
| D15 | Opt into auto-capture or manually refresh a favicon | Capture during creation only or explicit edit. Test denial, missing cache and existing custom icon | cloud-storage |

## Authenticators and passkeys

[Authenticator setup and transfers](keyvault-user-guide.md#add-an-authenticator) · [Passkeys](keyvault-user-guide.md#use-a-passkey)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| E01 | Add or replace a Base32 secret or otpauth link | Reject invalid parameters. Undo a replacement or remove it without exposing the old secret | UI/otp |
| E02 | Scan a setup QR from an image, camera or tab | Accept only the chosen code, handle denied capture, stop capture on exit | authenticators + manual camera |
| E03 | Import Google Authenticator transfers | Collect all parts, reject mixed or missing parts, preview and skip, attach or save separately | otp-transfer |
| E04 | Move from a provider without export | Re-enroll on the site, verify the new code and keep the old device until confirmed | otp-transfer + manual provider check |
| E05 | Use TOTP | Display and copy a current code. Check rollover and device clock drift | authenticators |
| E06 | Use HOTP | Persist next counter once per generation. Recopy without incrementing and check conflicts after a stale restore | UI/otp, UI/githubStorage |
| E07 | Show setup QR or export authenticators | Confirm access before disclosure. Cancel, hide and test an encrypted round trip with the same vault key | otp-transfer |
| E08 | Register a passkey on an existing or new login | Verify site and account. Cancel, save, then confirm registration on the site | passkey-popup, UI/passkeyUi |
| E09 | Sign in with a passkey or complete a second factor | Fill username only when needed. Wait for a site challenge, select the account and approve or deny | passkey-popup + manual MFA |
| E10 | Use automatic, panel-only or manual mode | Verify prompt placement with the panel open, closed or locked. Test browser fallback, no matching account and disabled integration | passkey-popup |
| E11 | Switch tabs, navigate, close the popup or lock mid-request | Cancel stale requests and never send the response to a different origin | passkey-popup |
| E12 | Remove a passkey or recover on another device | Revoke at the service, remove locally and test another sign-in method. Check restored credentials with a fresh challenge | Manual provider check |

## Import and export

[Record files and CSV](keyvault-user-guide.md#back-up-your-passwords) · [Device transfer](../../mobile/docs/user-guide.md#move-logins-between-phone-and-browser)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| F01 | Import Chrome or Brave CSV | Preview new, duplicate, conflicting and invalid rows. Cancel leaves history unchanged | browser-import |
| F02 | Resolve import conflicts | Skip, replace or keep both. Recheck stale previews and confirm counts and saved sign-in methods after sync | browser-import, github-vault |
| F03 | Export unencrypted CSV | Confirm sensitive export or cancel. Verify excluded fields, remove plaintext after use | github-vault + manual file inspection |
| F04 | Export encrypted login JSON and reimport | Require matching key. Check passwords, extra fields, OTP state, passkeys, skipped duplicates and malformed files | UI/settings + manual round trip |
| F05 | Exchange files with mobile in each direction | Check type and key, supported fields and counters. Never treat an unreadable structured file as CSV | Mobile test:transfer |

## Wallet and publication

[Wallet setup and sync](keyvault-user-guide.md#publish-to-a-blockchain) · [Concurrent edits](keyvault-user-guide.md#edit-a-wallet-login-on-two-devices)

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| G01 | Choose a wallet, discover history, generate or import a key | Distinguish no entries from network failure. Ignore late responses after changing addresses | UI/walletSetup |
| G02 | Enable a chain and refresh | Check each network independently. A count match alone cannot authorize a push | UI/walletSettings, UI/walletSync |
| G03 | Configure a private GitHub backup in wallet mode | Check token, repository and file limit. Remove a destination without changing chain history | UI/walletSettings + manual limit |
| G04 | Back up frequently, publish later | Repeated GitHub uploads keep pending entries. Only wallet approval starts a transaction | wallet-backups |
| G05 | Open wallet page, connect, approve or reject | Match account and network, review cost, handle rejection, publish only the missing batch | publication |
| G06 | Lose a transaction reply or reload mid-publication | Check saved or supplied hash and finality before retry. Stop on mismatched receipt, reset or divergent history | publication, UI/walletSync |
| G07 | Edit the same login in two profiles | Try both upload orders and equal timestamps. Compare whole-record winner after refresh and a fresh restore | wallet-race |
| G08 | Race edit and deletion with unrelated changes | Test older and newer edits and deletions in both orders. Preserve other IDs and edits still pending | wallet-race |
| G09 | Set up optional server sync on two browsers | Confirm endpoint, enable, verify pending changes and disable. No wallet submission occurs | automatic-sync |
| G10 | Reconnect after server outage or conflicting changes | Verify pinned service and revision ancestry. Pause or retry safely on failure | UI/automaticSync + manual hosted service |
| G11 | Move wallet history to a cloud primary | Verify saved and pending logins, keep the old chain history and stop wallet publication for this profile | github-vault + manual S3 and Drive |

## Existing messaging features

[Contacts and page detection](keyvault-user-guide.md#use-encrypted-contacts). New discovery, key exchange and threshold recovery flows are deferred.

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| H01 | Generate a message identity, view or copy its public key | Verify alias and fingerprint. Check the restored identity before reading messages | contacts |
| H02 | Import a contact from pasted text or file | Preview fingerprint, reject invalid material and cancel before saving | UI/messaging |
| H03 | Verify, withdraw trust and reverify | Compare fingerprints independently. Untrust retains the contact and prevents sending. Check changes after sync | contacts |
| H04 | Sign and encrypt, then decrypt and verify a reply | Check selected recipient and sender. Reject a bad signature or wrong recipient and clear plaintext | contacts |
| H05 | Enable page detection for a site, review and disable | Restrict to the chosen origin. Check edited messages, navigation, lock and removal. No plaintext returns to the page | UI/messaging + manual Brave |
| H06 | Publish a public key via the wallet page | Review address and network. Reject, retry and confirm published key before use | contacts, publication |
| H07 | Exchange wallet-addressed messages | Look up the selected address, handle missing or untrusted keys and verify sender before displaying text | UI/messaging + manual second wallet |

## Companion mobile preview

[Mobile guide](../../mobile/docs/user-guide.md) · [Tests](../../mobile/test). Run `npm test` in `mobile`. System integrations also require device testing.

| ID | Goal and route | Expected result and alternate path | Test |
|---|---|---|---|
| M01 | Set up, unlock and relock | Handle cancelled device authentication, backgrounding and confirm local persistence | Mobile test:e2e + physical restart |
| M02 | Generate, save, find, edit or remove a login | Preserve unrelated records and report failed writes | Mobile test:e2e + manual write failures |
| M03 | Enable Android Autofill and link an app | Fill only a matching app or site. Test cancellation and an unmatched app | Mobile test:e2e + physical Android |
| M04 | Accept or reject Android save and update requests | Confirm account and app before changing the vault | Mobile test:e2e + physical Android 14+ |
| M05 | Use Chrome on Android or Safari on iPhone | Check matching addresses, locked provider and fallback | Android OriginTest, TargetsTest and [Chrome emulator](../../mobile/test/e2e/android-chrome.mjs) + manual device checks |
| M06 | Create and restore a phone backup | Try the wrong file and password, confirm restored entries before erasing the old phone | Mobile test:e2e + manual second phone |

## How to close a coverage gap

For each applicable ID record the build digest, platform, initial storage and lock state, action, expected result, observed result, test name and evidence link. Mark **passed**, **failed**, **blocked** or **untested** separately for each variant. Never infer live success from a simulation.

1. Run the normal path, cancel before confirmation, then interrupt after confirmation. Check disk and remote state after restart and retry. Include a second open panel and a second device where supported.
2. Repeat sensitive paths with a passphrase, without one, while locked and after permission revocation. Inspect screenshots, logs, clipboard, network destinations and hidden fields using synthetic records.
3. Exercise Chrome and Brave at narrow width, keyboard only, increased zoom and with a screen reader. Record where focus lands after errors and how to recover.
4. For storage changes, vary each supported primary and independent backup, missing access, wrong key, stale checkpoint, empty history, offline edits and simultaneous writes. Compare every supported record type on a fresh restore.
5. When adding a feature, add its ID, instructions and test or explicit gap together. Keep instructions usable without screenshots. The future site walkthrough can route by goal, installed version, provider and available files without collecting their contents.
