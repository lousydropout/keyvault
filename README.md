# Keyvault

[![Tests on main](https://github.com/lousydropout/keyvault/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/lousydropout/keyvault/actions/workflows/tests.yml?query=branch%3Amain)

Keyvault is an open-source password manager. Save logins, generate one-time codes and use passkeys from the browser side panel. Keep your own vault key and choose where to store encrypted records.

[Browser guide](docs/guide/keyvault-user-guide.md) · [Browser PDF](output/pdf/keyvault-user-guide.pdf) · [Mobile guide](mobile/docs/user-guide.md) · [Mobile PDF](output/pdf/keyvault-mobile-user-guide.pdf) · [Privacy](PRIVACY.md) · [Website](https://www.blockchainkeyvault.com/home)

## Start here

This guide covers **0.7.0** for Chrome and Brave, currently in release testing. The [superseded build](docs/reviews/0.7.0-documentation.md#before-submission) predates fixes for locking, authentication, backup, import, wallet recovery and narrow panels. Check the version and extension ID in `chrome://extensions` or `brave://extensions`. If you have 0.5.0, use the [0.5.0 guide](https://github.com/lousydropout/keyvault/blob/v0.5.0/docs/guide/keyvault-user-guide.md) and [release archive](https://github.com/lousydropout/keyvault/releases/tag/v0.5.0). See the [0.7.0 release notes](docs/releases/chrome-0.7.0-notes.md).

> **Upgrading from 0.5.0?** The first connected GitHub sync can upgrade the repository when the updated panel opens unlocked, even without edits. Version 0.5.0 cannot read the new history. Prepare each [Store](#updating-a-web-store-installation) or [unpacked](#upgrading-an-unpacked-extension) installation first.

- **Chrome Web Store.** Check the version on the [official listing](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo). Choose **Add to Chrome** for a first install. Keep an existing installation in its original profile.
- **First install from a trusted ZIP.** Extract it into a permanent directory. Enable **Developer mode**, select **Load unpacked** and choose the folder containing `manifest.json`. Open **Keyvault Password Manager** from the Extensions menu.
- **Starting a new vault.** [Protect this browser](#local-vault-and-recovery), choose a destination below and save the key file outside that destination. Try a fictional login and test recovery in another profile.
- **Already have a vault?** Leave the working device intact. After local setup, [restore the existing vault](#restore-on-another-device). A new vault generates a different key.

## Choose storage

| Goal | What to choose | How changes leave the browser |
| --- | --- | --- |
| Sync through a private repository | [Use GitHub](#github-vault) | The open, unlocked panel reads and writes encrypted history with your repository token. |
| Sync through a private bucket | [Use S3](docs/guide/keyvault-user-guide.md#use-s3) | Keyvault signs requests directly to the HTTPS endpoint with your storage credentials. |
| Publish with a wallet | [Blockchain](docs/guide/keyvault-user-guide.md#publish-to-a-blockchain) | Astar and Base providers receive address queries. Publishing encrypted records needs wallet approval, may incur fees and creates a public, potentially permanent history. |
| Share pending wallet edits | [Automatic sync](#automatic-sync) | Your optional server receives signed requests and encrypted edits. Publication stays manual. |

**Cloud backups.** With GitHub or S3 as primary, use **Sync → Additional backups → Add S3 backup** for each separate location. [Verify backups](docs/guide/keyvault-user-guide.md#verify-backups-in-the-extension) compares histories. **Back up now** checks the numbered originals even when a grouped copy is readable. A quick check can overlook a missing or damaged file. Run a deep check and [test recovery](docs/guide/keyvault-user-guide.md#restore-access). Provider requests and retained versions can cost money. **Sync → Change primary storage → Move to S3** changes where this profile syncs and leaves the old copy in place.

**Cloud records.** Use **Tools → Secure notes** for standalone notes and **Settings → Site icons** for optional icon capture. Both sync through GitHub or S3. Login exports omit them. Update every device before adding new record types.

**Wallet backups.** **Sync → Manual uploads → GitHub backups → Push** makes a one-way copy. Repeating a push can create duplicates. Check the restored logins even when the backup has more files than the chain has entries. Pending edits still await wallet approval. [Recover an interrupted publication](docs/guide/keyvault-user-guide.md#recover-an-interrupted-publication) before sending another transaction. Use a private, non-fork repository and keep the older `entries/` format within 999 files. A new repository helps only if the history fits. [Refresh before switching devices](docs/guide/keyvault-user-guide.md#edit-a-wallet-login-on-two-devices). The newest timestamp wins for the whole login in accepted wallet history. For two-way cloud sync, turn off automatic server sync and use **Settings → Wallet and storage → Move vault to GitHub** or **Move to S3**.

**Release scope.** The Chrome package has no OpenPGP messaging, contact management, page detection for messages, Shamir recovery, Google Drive, CLI or native helpers. [Existing encrypted messaging records](docs/guide/keyvault-user-guide.md#earlier-messaging-records) remain supported for preservation in synced history and recovery. Wallet-only contacts remain local. Before leaving an experimental Drive build, verify a separate supported copy with that build.

## Local vault and recovery

Choose **Passphrase** on **Protect this browser**. Enter at least 15 characters twice, store the recovery code outside the profile and confirm. Use **Settings → Browser protection** to change this choice. The unlocked extension can read your credentials. Websites and their scripts can read filled fields immediately. Locking leaves filled fields, clipboard contents and browser Save dialogs outside Keyvault’s control.

| Ask for passphrase | When the vault locks |
| --- | --- |
| After 5 minutes of inactivity (default) | After five minutes without panel activity, including time asleep, or when you close the panel. Late input requires unlocking again. |
| Hourly, Daily, Weekly, Monthly (30 days) | After 1 hour, 24 hours, 7 days or 30 days from the last unlock. Activity does not extend the deadline. These choices survive browser restarts. |
| After browser restart | When the browser fully exits or the extension reloads or updates. Closing the last window may leave the browser running. |
| On screen lock or browser restart (Chrome) | Also locks when Chrome reports a locked screen or screensaver. Allow the optional `idle` permission when prompted. If you revoke it, the next unlock returns to the five-minute default. Chrome has no general OS login trigger. |
| No passphrase | Opens automatically. Anyone using this profile can access the vault. There is no local recovery code or **Lock vault** button. |

**Save the key separately from the data.** Protect downloads and keep an independent way to sign in to your storage account. A provider can lose access to files or serve an older copy.

| What to keep | What it does |
| --- | --- |
| **Settings → Vault backup → Download vault backup** | An unencrypted key file, `keyvault_backup.json` or legacy `encryption_key.json`. Anyone with this key and the records can read them. A current master backup also enables signing sync updates. |
| **Settings → Import and export → Export encrypted JSON** | A dated login snapshot including login notes, linked sites, field mappings, authenticator secrets and software passkeys. Import requires a vault using the same key. |
| Local passphrase and recovery code | Unlock or reset protection on this existing profile. Neither replaces a missing vault key after logout or device loss. |
| **Sync → Restore on another device → Download checkpoint** | A signed receipt for this destination. Save one after important changes and use **Manage backup → Download backup checkpoint** for each additional copy. A receipt alone contains no usable login backup. |
| **Settings → Import and export → Export sync connections** | Optional encrypted provider settings, credentials and checkpoints. The matching key can unlock those credentials. Keep the two apart. Recovery still needs accessible remote records. |

**If the key is missing**, download it from a working profile before clearing anything. If all usable profiles and matching keys are lost, Keyvault cannot decrypt the remaining encrypted copies. If all records are lost, the key alone cannot recreate them. Keep independent account recovery methods.

### Updating a Web Store installation

1. [Chrome updates extensions automatically](https://developer.chrome.com/docs/extensions/develop/concepts/extensions-update-lifecycle). While still on 0.5.0, open **Sync** in each browser using GitHub and wait for **Verified on GitHub**. In **Settings**, save **Download vault backup** and **Export encrypted JSON** separately. Keep independent access to GitHub. Close the panels.
2. Keep the original profile and extension. Check **Details** in `chrome://extensions` or `brave://extensions`. Verify the version and look for the Store ID in the address bar after `?id=` (expected `mgdcnfdccekpbegddnhalbibogjohfoo`). Review any new permission prompt. Wait for each browser sharing the repository to receive 0.7.0 before opening Keyvault. A remembered unlock can start sync immediately.
3. If one browser has already upgraded the repository, stop editing in 0.5.0. Preserve each profile with pending edits and let it update in place. Never uninstall, load the ZIP alongside it or try to install a developer CRX to recover an existing vault. Check **Vault → All sites**, the destination and [sync status](docs/guide/keyvault-user-guide.md#upgrade-github-storage) before resuming edits.

### Upgrading an unpacked extension

1. In the old version, finish syncing all devices. Save the key and fresh encrypted login export separately. In 0.5.0 look in **Settings** for **Download vault backup** and **Export encrypted JSON**. Keep profiles with unsent edits intact. The extension folder holds the program. The browser profile holds your data.
2. Record the extension ID, path, destination and latest logins. Close panels. Back up the program folder, replace its contents with the extracted build at the same path and select **Reload** on the existing entry. Update all browsers sharing the repository before opening the panel. For a Store installation, follow the [separate update steps](#updating-a-web-store-installation).
3. Compare the ID and version. If the ID differs or setup unexpectedly looks empty, stop. Return to the original profile and installation. Avoid uninstalling, clearing local storage or downgrading. [Check the GitHub migration](docs/guide/keyvault-user-guide.md#upgrade-github-storage) and verify **Vault → All sites**, **Sync** and a fresh restore before retiring any copy.

## GitHub vault

### Set up or move a vault

1. Choose **Use GitHub → New vault** or, for a wallet, use the move controls under **Settings → Wallet and storage** after backing up.
2. [Create a private repository](https://github.com/new) under your personal account. Initialize it with a README. Confirm the name in Keyvault and choose **My private repo is ready**.
3. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) restricted to the vault repository. Grant **Contents → Read and write**, leave **Metadata** read-only and leave Administration and account permissions off.
4. Connect the token, check the destination, download the vault key and verify you have the file before confirming. [Illustrated setup](docs/guide/keyvault-user-guide.md#connect-a-private-repository).

### If a GitHub tab does not open

Choose **Copy link** and paste the address into a new tab. Check the destination before entering credentials.

### How GitHub sync works

The open, unlocked panel syncs after edits and checks every minute. Select **Sync now** and look for **Verified on GitHub**. Review conflicts before resolving them. A choice can remove a sign-in method. Keyvault preserves the highest verified next HOTP counter for the same login and factor. Offline devices can still issue duplicate codes.

GitHub stores numbered encrypted batches under `keyvault-entries/` and a signed index in `keyvault.json`. Keep the original files even when grouped files appear. A fresh profile without a trusted checkpoint can accept an older valid history. [Format and migration](docs/guide/keyvault-user-guide.md#upgrade-github-storage).

### Log out and test a GitHub restore

Use another profile for a rehearsal. **Lock vault** keeps local data. **Settings → Log out → Review logout** opens a confirmation. Confirming clears this profile’s vault, keys, tokens, local recovery data and unsynced edits. Verify sync, independent provider access, key and backups before [logging out](docs/guide/keyvault-user-guide.md#lock-or-log-out).

### Restore on another device

Complete local protection. Choose **Use GitHub → Restore** or **Use S3 → Restore**. Supply access to the original location, its key and the latest matching checkpoint. Without a checkpoint you must acknowledge the risk of stale data. Alternatively use [Restore from connections file](docs/guide/keyvault-user-guide.md#move-sync-connections-to-another-device) with both files. Verify recent edits before resuming work. See [recovery options and stop conditions](docs/guide/keyvault-user-guide.md#restore-access).

## Import passwords from Chrome or Brave

Open **Settings → Import and export → Import from Chrome or Brave**. Follow the [import guide](docs/guide/keyvault-user-guide.md#import-passwords-from-chrome-or-brave) to export a password CSV, preview it locally and resolve conflicts. Keyvault skips duplicates and leaves conflicting accounts unchanged unless you choose otherwise. **Confirm import** queues your selections for encrypted storage. Leaving the import cancels a pending write until it reaches browser storage. Recheck the vault before retrying. Verify the result, then delete the plaintext file. Passkeys and authenticator keys require separate setup.

## Additional sign-in fields

Use **Vault → New login → Additional fields** for forms such as AWS IAM. [Detect, pick or manually map fields](docs/guide/keyvault-user-guide.md#map-additional-sign-in-fields), including the account ID, username and password. Choose the extra fields you need and use **Test fields** to preview matches without entering values on the page. **Use site mapping** reuses the latest setup on the same HTTPS origin with blank additional values. Encrypted sync and encrypted login exports preserve the mappings. Plain CSV omits them.

## Authenticator codes and passkeys

- [TOTP and HOTP](docs/guide/keyvault-user-guide.md#add-an-authenticator) accept a manual key or `otpauth://` link in **Authenticator**. Keyvault also scans website setup QR codes. Use HOTP on one device at a time and sync before switching. Closing the card or locking cancels an unfinished generation before counter reservation. A reserved counter stays advanced. Copying the same displayed code again leaves it unchanged.
- [Passkeys](docs/guide/keyvault-user-guide.md#use-a-passkey) work on compatible HTTPS sites. Keyvault defaults to **Panel + popup** in Automatic mode. If the site asks for your account first, choose **Fill username** on its passkey card. Start passkey sign-in on the site. Approve in the unlocked panel or in a separate Keyvault window after clicking a site’s passkey button. For panel-only prompts, turn off **Show passkey requests when the panel is closed** in **Settings → Passkeys**. In Manual mode, choose **Vault → This site → Use passkeys on this tab** first. Requests requiring user verification need a fresh passphrase check. The popup rechecks site access through delivery. Switching to **On click** blocks a pending approval and another request on the still-open tab.
- [Transfer authenticators](docs/guide/keyvault-user-guide.md#move-from-google-authenticator-or-authy) under **Settings → Import and export**. Scan Google Authenticator exports, review duplicates or save an encrypted authenticator-only backup. To move one code to another app, choose **Show setup QR** on the login.
- Encrypted exports include OTP secrets, counters and passkey private keys. Keyvault rejects incomplete or unsupported structured exports instead of silently importing passwords alone. Older encrypted CSV-only files still work. Plaintext CSV omits those factors and exposes passwords. Keep independent account recovery methods.

## What Chrome can access

The [packaged manifest](browser-extension/manifests/manifest.chrome.json) declares `storage`, `sidePanel`, `activeTab` and `scripting`, GitHub API access and optional HTTPS hosts for user-selected storage. Three bundled scripts run in the top frame of permitted HTTPS pages for site matching, fill, passkeys and the wallet bridge. A toolbar click can grant temporary tab access. Keyvault rechecks restricted access and can reconnect its fill script. Restricting site access can disable these features.

Only the screen-lock option requests `idle`. Cached site icons use optional `favicon`. QR capture uses the browser’s camera or sharing prompt. The [privacy policy](PRIVACY.md) and [Store disclosures](docs/releases/chrome-store-0.7.0-privacy.md) explain what stays local, what websites receive and what providers can see.

## Mobile app and password autofill

Use test accounts with the [mobile preview](mobile/README.md#build-and-install). Android has emulator coverage. iOS still needs signed device testing. [Transfers](mobile/docs/user-guide.md#move-logins-between-phone-and-browser) are manual. The phone preserves OTP and passkey data for backup. Use the extension for codes and passkey sign-in.

## Automatic sync

**This optional server feature applies to blockchain mode only.** GitHub vaults sync directly with GitHub. Keyvault saves edits in this browser first. With automatic sync off, the extension sends no new edits to a sync server or Turso. GitHub backups and blockchain publication are separate actions under **Sync → Manual uploads**.

Use this optional preview to see a pending login change in a second browser before publishing it on-chain. Each browser needs the same wallet address, the same vault keys and access to the same Keyvault sync server. Each profile can have a different local passphrase.

While the panel is open and unlocked, Keyvault exchanges signed, encrypted edits on connection, after changes, when returning to the panel or network, and every minute. **Sync now** checks immediately. An upload leaves edits pending until a wallet transaction is confirmed. The server can see timing and record sizes. It can also withhold updates, so keep a separate vault backup and encrypted export.

### Try it on one computer

This local exercise requires the developer build. The release package accepts an HTTPS server.

1. Run `bun run local:chrome` in `browser-extension` for the developer build. In a disposable Chromium profile, load the unpacked extension, enter a test wallet address and create a new vault. Save the **vault backup** separately for the second profile. Use fake logins only. The first transfer links this profile to the server URL and wallet.
2. Open **Sync → Automatic sync → Set up automatic sync → Local test → Download setup file**. Save the signed public file as `~/Downloads/keyvault-cache-policy.json`. It authorizes the test vault and extension. Never send the private vault backup to the server.
3. From the root of this checkout with Bun and the project dependencies installed, run the following command. Leave it running.

   ```sh
   bun run sync:local
   ```

   If the download has another name, pass the path as in `bun run sync:local "/path/to/setup.json"`. The server listens on `http://127.0.0.1:8787/sync` and saves the encrypted history to a local SQLite file. It prints the file path at startup. This command never connects to Turso.
4. When the terminal shows **Listening**, click **Enable sync**. Keyvault checks access first. If the check fails, sync stays off. Once the status reads **On**, add a fake login. Look for **Encrypted edit stored.** in the terminal.
5. To see the login on another profile, load the same unpacked folder there, enter the same test wallet address and import the first profile’s **vault backup**. Choose **Sync → Automatic sync → Set up automatic sync → Local test → Enable sync**. Reuse the running server. Check **Vault** for the login.

Choose **Turn off** in each test profile, then press Ctrl+C in the terminal. This stops future checks and the local server. Previously sent edits and requests already in flight are unaffected. Restarting the same command reuses the SQLite file under `$XDG_STATE_HOME/keyvault/sync-tests` or `~/.local/state/keyvault/sync-tests`.

### Connect to a server you already have

Choose **Sync → Automatic sync → Set up automatic sync**. In the developer build, select **Existing server**. Ask the operator for the HTTPS URL ending in `/sync`. They need the signed public setup file from **Setting up the server yourself?** to authorize your extension and vault. Select **Enable sync**. A second device needs its extension origin authorized too. The bundled test launcher accepts one origin at a time.

The server operator chooses the storage backend. A hosted service can use Turso. Only the operator needs database credentials. Do not paste a database token, repository URL or wallet website into the server field. **Turn off** stops future checks in this profile and leaves existing server copies in place.

See the [automatic sync guide](docs/reviews/2026-12-13-automatic-sync.md) for hosted staging, conflict resolution and confirmation, and [signed cache access](docs/reviews/2026-12-13-vault-secret.md) for authentication details.

## What the tests cover

The [Tests workflow](.github/workflows/tests.yml) runs on pushes and pull requests to `main`. Each run checks extension logic, mounted UI, wallet frontend, local contracts, cache and mobile. A seventh job compares the extracted Chrome ZIP with the build assets and runs Chromium in disposable profiles. It checks installation, storage isolation, locking, fill, authenticator enrollment, concurrent edits and recovery from simulated providers. Optional GitHub device sign-in uses a separate test build. Open **Results · all seven suites** on the run summary for test counts, Chromium steps and extension coverage. This reporting job combines six test counts and lists Chromium separately. The two extension coverage reports overlap. It uses synthetic inputs and requires no personal vault or cloud credentials.

See the [user journeys and remaining manual checks](docs/guide/flows.md) and [recorded recovery tests](docs/reviews/2026-12-18-storage-rehearsal.md). A green badge means those automated suites passed on that commit. Live provider access, real browser permission prompts and independent security review require separate evidence.

## Internal review

See the [0.7.0 documentation review](docs/reviews/0.7.0-documentation.md), [0.7.0 candidate checks](docs/reviews/2026-12-19-candidate.md) and [December 18 extension review](docs/reviews/2026-12-18-extension-review.md) for findings, screenshots, test coverage and remaining risks. This is a project self-review.

## Design papers

The idle credential list retains display information and encrypted copies of current logins. Indexing and sync can still decrypt entire collections. Run `bun run test:credential-memory` to check for retained synthetic passwords and notes in a disposable Chromium profile after garbage collection. This test cannot prove secure erasure or protect an unlocked vault from compromised extension code.

The [2024 design](docs/papers/white-paper.md#the-idea-behind-the-first-vault) explains why encrypted revisions fit a chain or a private repository. The technical paper shows [how numbered files and group checkpoints work](docs/papers/technical-paper.md#numbered-batches-and-checkpoints) and [what the browser reveals during fill](docs/papers/technical-paper.md#from-the-side-panel-to-a-sign-in-form).

[OpenPGP messaging and recovery](docs/plans/openpgp-and-recovery.md) are outside 0.7.0. Existing encrypted contact and key records remain in vault history. See the [release checklist](docs/releases/chrome-0.7.0.md).

| Paper | Read online | Download | Source |
| --- | --- | --- | --- |
| White paper · Custody, recovery and storage choices | [HTML](https://www.blockchainkeyvault.com/papers/white-paper) | [PDF](output/pdf/keyvault-white-paper.pdf) | [Markdown](docs/papers/white-paper.md) |
| Mathematics · Key derivation, encryption and authentication | [HTML](https://www.blockchainkeyvault.com/papers/mathematics) | [PDF](output/pdf/keyvault-mathematics.pdf) | [Markdown](docs/papers/mathematics.md) |
| Technical paper · File formats, conflicts and verification | [HTML](https://www.blockchainkeyvault.com/papers/technical-paper) | [PDF](output/pdf/keyvault-technical-paper.pdf) | [Markdown](docs/papers/technical-paper.md) |

## Deployments

| Network | Address | Explorer |
|---------|---------|----------|
| Astar | `0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0` | [Blockscout](https://astar.blockscout.com/address/0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0) |
| Base | `0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403` | [Basescan](https://basescan.org/address/0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403) |
| Localhost | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | - |

## Development

Use Node.js 24 and Bun from the repository root. Start with a disposable browser profile and synthetic logins.

```sh
bun install --frozen-lockfile
bun run test
bun run typecheck:extension
(cd browser-extension && bun run build)
```

The root test command runs five suites covering cache, extension, wallet frontend, extension hooks and contract. [Browser checks](browser-extension/README.md#browser-checks) and [wallet publication](frontend/README.md) run separately. See the [contract guide](contract/README.md) for Anvil and Hardhat. Use the [release checklist](docs/releases/chrome-0.7.0.md) before packaging.

Mobile has its own npm lockfile. Run `npm ci`, `npm run typecheck`, `npm test` and `npm run test:coverage` in `mobile/`. See [mobile development](mobile/README.md) for transfer and Android tests.

### Dependency checks

Install from the root `bun.lock` with `bun install --frozen-lockfile`. When updating packages, also refresh the root `package-lock.json` in a separate clean checkout with `npm install --package-lock-only --ignore-scripts`. Running `npm ci` in a Bun checkout replaces its installed dependencies.

Hardhat still requires Zod 3. The [Bun patch](patches/zod@3.25.76.patch) rejects oversized constrained arrays and sets before parsing their elements. The [contract checks](contract/test/Validation.ts) exercise the actual module resolutions. npm installs do not apply this patch. See the [audit follow-up](docs/reviews/2026-12-18-remediation.md) for remaining limitations.

Use `bun audit --production` to check runtime packages and `bun audit` to include development tools. Run `npm audit --omit=dev` to check the production tree in the npm lockfile.

## Earlier Versions

This repository represents a refactor from an earlier ink!-based implementation. The conversion to Solidity was made to improve block explorer compatibility and verification capabilities.

Earlier repositories include the following.
- [password-manager](https://github.com/lousydropout/password-manager) - Frontend and ink! smart contract
- [password-manager-extension](https://github.com/lousydropout/password-manager-extension) - Chrome extension

## License

This project is licensed under the GPL-3.0 License - see the [LICENSE](https://github.com/lousydropout/keyvault/blob/main/LICENSE) file for details.

## Acknowledgements

This project is supported by Astar's Unstoppable Community Grant program. See [UCG Overview](https://docs.google.com/presentation/d/1HH8651zROJjE3cXFCGCsP3-dXwMR2TvoclYT0WkuF5E/edit#slide=id.g24e462a4831_0_0) for details.

### Awards and Recognition
- **3rd Place** - Polkadot ink! Hackathon (Oct/Nov 2023) - Most Innovative ink! dApp
- **Honorable Mention** - Best projects using ink!athon or AZERO.ID

Special thanks to Astar's Sofiya Vasylyeva for ongoing mentorship and support throughout the development process.

For more details about the hackathon, see Tina Bregović's write-up [Polkadot ink! Hackathon powered by Encode Club—Prizewinners and Summary](https://www.blog.encode.club/polkadot-ink-hackathon-powered-by-encode-club-prizewinners-and-summary-0ee9efac42ea#a067).
