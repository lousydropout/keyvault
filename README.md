# Keyvault

Keyvault is an open-source password manager. Save logins, generate one-time codes and use passkeys from the browser side panel. Keep your own vault key and choose where to store encrypted records.

[Interactive demo](https://www.blockchainkeyvault.com/how-it-works) · [Website](https://www.blockchainkeyvault.com/home) · [Chrome Web Store](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo) · [Chrome 0.5.0 ZIP](https://github.com/lousydropout/keyvault/releases/download/v0.5.0/keyvault-chrome-0.5.0.zip) · [Privacy](PRIVACY.md)

## Start here

Check the version in **Extensions → Manage extensions → Keyvault → Details**. Follow the guide for your installed version.

| Product | What you can do | Guide |
| --- | --- | --- |
| Extension development build | Sync with GitHub, S3-compatible storage or Drive, or publish with a wallet | [Cloud setup and restore](docs/guide/keyvault-user-guide.md#use-s3-or-google-drive) |
| Chrome / Brave 0.5.0 preview | Choose GitHub or wallet storage, save passwords, OTPs and passkeys | [Illustrated guide](docs/guide/keyvault-user-guide.md) · [PDF](output/pdf/keyvault-user-guide.pdf) |
| Chrome / Brave 0.2.0 | Use a wallet and save a key before upgrading | [Desktop guide](https://www.blockchainkeyvault.com/docs) |
| Mobile preview | Save and fill passwords offline, transfer encrypted files | [Mobile guide](mobile/docs/user-guide.md) · [PDF](output/pdf/keyvault-mobile-user-guide.pdf) |
| Storage setup CLI (Linux source build) | Preview or create a [private GitHub repo](docs/guide/keyvault-user-guide.md#prepare-the-repository) or a dedicated S3 bucket and IAM key | [Send S3 settings to the extension](docs/guide/keyvault-user-guide.md#create-s3-storage-with-the-owner-cli) |
| Backup checks (source build) | Compare revisions and item counts across your primary and backups, or test recovery from exported files | [Sync → Verify backups](docs/guide/keyvault-user-guide.md#verify-backups-in-the-extension) |
| Sync connections file (source build) | Restore the cloud primary and backups on another device with the encrypted file and separate vault key | [Export and restore connections](docs/guide/keyvault-user-guide.md#move-sync-connections-to-another-device) |
| Local browser transfer (Linux source build) | Send one secret, one cloud connection or the primary and all backups between profiles using the same vault key | [Set up the owner CLI](docs/guide/keyvault-user-guide.md#transfer-a-secret-between-browser-profiles) |
| Coding agent preview | Approve limited GitHub checks and Vercel status reads | [Agent guide](agent-cli/USER_GUIDE.md) · [PDF](output/pdf/keyvault-agent-user-guide.pdf) |

**Linux owner CLI.** Run `bun run keyvault` from a trusted checkout to open the [guided menu](docs/guide/keyvault-user-guide.md#open-the-owner-menu). Connect a browser, set up S3, create a private GitHub repository, transfer a secret or [verify cloud backups](docs/guide/keyvault-user-guide.md#verify-backups-with-the-owner-cli). Review each action before confirming.

**First install from ZIP.** Extract the [release archive](https://github.com/lousydropout/keyvault/releases/tag/v0.5.0) to a permanent folder. In `chrome://extensions` or `brave://extensions`, enable **Developer mode → Load unpacked**. Select the folder containing `manifest.json`. Open Keyvault from the Extensions menu.

**Returning after logout?** [Restore the original vault](#restore-on-another-device). Keep another working profile intact until you verify the result.

## Choose storage

| Goal | Route | How changes leave the browser |
| --- | --- | --- |
| Sync without a wallet | [Private GitHub vault](#github-vault) | The unlocked panel syncs encrypted history directly to one repository. |
| Use a private bucket (source build) | [S3-compatible storage](docs/guide/keyvault-user-guide.md#s3-compatible-storage) | Direct HTTPS with signed requests, immutable encrypted batches and a conditional manifest update. |
| Use Google Drive (source build) | [Drive app data](docs/guide/keyvault-user-guide.md#google-drive) | Encrypted files in the app’s hidden storage. Requires Google authorization. |
| Publish with a wallet | [Astar or Base](docs/guide/keyvault-user-guide.md#publish-to-a-blockchain) | **Sync → Manual uploads → Open**, connect the same account on the [wallet page](https://dapp.blockchainkeyvault.com/), then **Push** in the extension. Check fees before approving. |
| Share pending wallet edits | [Optional automatic sync](#automatic-sync) | A configured server receives encrypted edits. Wallet publication is still manual. |

**Development build only.** To keep GitHub as your primary and back up to both services, open **Sync → Additional backups**. Choose **Add S3 backup**, then **Add Google Drive backup**. After successful sync, this browser copies verified changes to each destination independently. [Recovery and access instructions](docs/guide/keyvault-user-guide.md#add-backups-without-changing-primary-storage).

To make S3 or Drive your primary instead, select **Use S3 or Google Drive** during setup or **Sync → Change primary storage → Move to S3 or Google Drive**. Moving leaves the old copy intact. Keep your vault key file separately and save a signed checkpoint for each destination.

In the development build, [Secure notes and site icons](docs/guide/keyvault-user-guide.md#secure-notes-and-site-icons) sync through GitHub, S3 and Drive. Both use the encrypted vault history. **Settings → Site icons** controls visibility and optional favicon capture when saving a new login. Automatic capture is off by default. Update every device before adding either record type. Older clients can stop syncing when they encounter an unfamiliar record.

The [storage interface](browser-extension/src/storage/types.ts) shares signed history, conflict handling and restore checks across GitHub, S3 and Drive. Blockchain publication still needs wallet approval. For Chrome sign-in, set `KEYVAULT_GOOGLE_CLIENT_ID` to a Chrome Extension OAuth client ID matching the installed extension when building. Without it, Drive accepts a temporary app data token. Run `bun run test:cloud-storage` to test isolated provider fixtures in Chromium.

A manual GitHub upload from wallet mode is a one-way backup. Use **Settings → Move vault to GitHub** for two-way GitHub sync. Earlier public transactions and remote copies remain.

**One vault across your devices.** For [manual wallet sync](docs/guide/keyvault-user-guide.md#edit-a-wallet-login-on-two-devices), last write wins among accepted revisions of each login. A conflict that blocks a write leaves it out of shared history. The newest device timestamp wins for the whole login, with later chain entries breaking ties. A newer edit can bring back a deleted login. Refresh from the chain before editing on another device. GitHub-primary sync has its own conflict review.

In the **development build**, expand **Wallet and storage** first. The manual wallet backup requires a private repository that is not a fork. Use a dedicated repository. The older `entries/` format supports up to 999 files. If a backup would exceed this limit, export encrypted JSON and save the key separately. A new repository helps only when the history to upload fits within the limit. This limit applies to manual backups only.

## Local vault and recovery

**Who can read a password?** Keyvault uses [Chrome’s extension storage](https://developer.chrome.com/docs/extensions/reference/api/storage), separate from a website’s local storage. The Chrome worker restricts local access to trusted extension contexts. Keyvault also encrypts credentials under a profile key. An unlocked panel can read them, and a site can read the login you fill even before you submit it. Use a passphrase and a short inactivity lock on shared computers. See the [credential walkthrough](docs/papers/white-paper.md#who-can-read-a-saved-password) and [technical controls](docs/papers/technical-paper.md#what-isolates-a-saved-password).

On **Protect this browser**, choose a passphrase of at least 15 characters and save the recovery code separately, or explicitly opt into **No passphrase**. This protects the local copy, including existing credentials and repository tokens. It does not upload anything. Change the choice in **Settings → Browser protection**.

| Ask for passphrase | When the vault locks |
| --- | --- |
| After 5 minutes of inactivity (default) | After five minutes without typing or clicking in the panel, or when you close it. |
| Hourly, Daily, Weekly, Monthly (30 days) | After 1 hour, 24 hours, 7 days or 30 days from the last unlock. Activity does not extend the deadline. These choices survive browser restarts. |
| After browser restart | When the browser fully exits or the extension reloads or updates. Closing the last window may leave the browser running. |
| On screen lock or browser restart (Chrome) | Also locks when Chrome reports a locked screen or screensaver. Allow the optional `idle` permission when prompted. If you revoke it, the next unlock returns to the five-minute default. Chrome has no general OS login trigger. |
| No passphrase | Opens automatically. Anyone using this profile can access the vault. There is no local recovery code or **Lock vault** button. |

| What to keep | What it does |
| --- | --- |
| Vault backup JSON | A master backup supplies the secret for both decryption and signing. Anyone with this file and the encrypted records can read the vault. |
| Browser passphrase and recovery code | Unlock or recover local storage in that browser profile. They cannot decrypt the GitHub vault by themselves. |
| GitHub access token | Lets Keyvault read and write the repository. Replace expired tokens from **Sync → Disconnect or replace token**. |
| Independent encrypted export | Lets you recover logins with your vault key if the repository becomes unavailable. Keep GitHub account recovery methods outside this vault too. |

**Save two files** in Settings. **Download vault backup** creates an unencrypted key file. **Export encrypted JSON** saves a dated copy of your logins. Protect them separately. Refresh the export after changes.

In the **updated 0.6.1 source build**, downloading an existing key or exporting plaintext CSV requires your local passphrase each time, even while unlocked. Passphrase-free profiles show a warning and ask you to confirm. Anyone with access to that profile can confirm.

**Recovery in the updated 0.6.1 build.** Save a signed receipt from **Sync → Restore on another device → Download checkpoint** outside the GitHub repository. Refresh it after important changes. Restoring with this file checks that the repository contains the history you saved. **Settings → Browser protection → Rotate recovery code** replaces a local code you no longer trust. A passphrase reset also replaces that code.

### Upgrading an unpacked extension

Save both files first. Back up the current extension folder, then replace its build files at the same path and click **Reload** on the existing extension. Keep the original profile and installation. A separate installation may have a different ID and empty storage. Check **Vault → All sites** (**All** in earlier builds) and **Sync** before retiring the old copy. Avoid downgrading encrypted profile data.

## GitHub vault

### Set up or move a vault

1. Choose **Use GitHub → New vault** or back up a wallet vault, turn off server sync and select **Settings → Move vault to GitHub**.
2. [Create a private repository](https://github.com/new) under your personal account first. Add a README. Confirm the name in Keyvault and choose **My private repo is ready**.
3. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for **Only select repositories**. Select that one repo. Under **Repositories → Add permissions**, set **Contents** to **Read and write**. Keep **Metadata** read-only. Leave Administration and account permissions off.
4. Connect the token in the panel, check the repository and save the vault backup outside GitHub. Confirm creation or migration. See the [illustrated setup](docs/guide/keyvault-user-guide.md#connect-a-private-repository).

### If a GitHub tab does not open

Use **Copy link** and paste it into a new tab. On GitHub, the token form lives under **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.

### How GitHub sync works

The unlocked panel checks after edits and every minute. **Sync now** runs a check immediately. Look for **Verified on GitHub**. Review conflicting edits before resolving them. The updated 0.6.1 source build warns about lost sign-in methods and keeps the highest known HOTP counter for the same login and authenticator, whichever edit wins. Keyvault checks the signed history against a local checkpoint. A repository owner can remove or rewrite history. A fresh install cannot detect every rollback.

The **0.6.1 source build** saves changes in numbered encrypted batches under `keyvault-entries/`. Each update includes a signed, encrypted index in `keyvault.json`. Keyvault retains every numbered file. Group checkpoints such as `1-5.group.enc` let a new browser download several batches in one request. Update all devices to 0.6.1 before syncing grouped vaults. [See the storage design](docs/plans/github-storage.md#encrypted-history-and-concurrency).

**Upgrading from 0.5.0?** Before opening 0.6.1, sync each device and save your vault key and a fresh encrypted export separately. **The first sync automatically upgrades the repository**, even without new edits. It replaces `keyvault-v1.json` on the default branch. Update every browser that uses the vault. The 0.5.0 ZIP cannot sync or restore the upgraded repository. [Upgrade steps](docs/guide/keyvault-user-guide.md#upgrade-github-storage).

### Log out and test a GitHub restore

Prefer a second profile for testing. **Lock vault** keeps local data. In the development build, expand **Settings → Log out** and choose **Review logout**. Confirming clears the profile, including unsynced edits, tokens and local recovery data. Verify sync, save both files and confirm independent GitHub access before [logging out](docs/guide/keyvault-user-guide.md#lock-or-log-out).

### Restore on another device

Complete local setup, choose **Use GitHub → Restore**, connect a valid token and check the same repository. Select the original `keyvault_backup.json` or `encryption_key.json`. Choose **Restore from GitHub**. Verify recent logins and sync status. For older numbered files, follow [Restore access](docs/guide/keyvault-user-guide.md#restore-access).

## Import passwords from Chrome or Brave

In the updated 0.6.1 source build, open **Settings → Import and export → Import from Chrome or Brave**. Follow the [import guide](docs/guide/keyvault-user-guide.md#import-passwords-from-chrome-or-brave) to export a password CSV, preview it locally and resolve conflicts. Keyvault skips duplicates and leaves conflicting accounts unchanged unless you choose otherwise. **Confirm import** queues your selections for encrypted storage. Verify the result, then delete the plaintext file. Passkeys and authenticator keys require separate setup.

## Additional sign-in fields

In the development extension, use **Vault → New login → Additional fields** for forms such as AWS IAM. [Detect, pick or manually map fields](docs/guide/keyvault-user-guide.md#map-additional-sign-in-fields), including the account ID, username and password. Choose the extra fields you need and use **Test fields** to preview matches without entering values on the page. **Use site mapping** reuses the latest setup on the same HTTPS origin with blank additional values. Encrypted sync and encrypted login exports preserve the mappings. Plain CSV omits them.

## Authenticator codes and passkeys

- [TOTP and HOTP](docs/guide/keyvault-user-guide.md#add-an-authenticator) accept a manual key or `otpauth://` link in **Authenticator**. The updated 0.6.1 source build also scans website setup QR codes. Use HOTP on one device at a time. Sync before switching to avoid reusing counters.
- [Passkeys](docs/guide/keyvault-user-guide.md#use-a-passkey) work on compatible HTTPS sites. The 0.6.1 Chrome source build defaults to **Panel + popup** in Automatic mode. If the site asks for your account first, choose **Fill username** on its passkey card. Start passkey sign-in on the site. Approve in the unlocked panel or in a separate Keyvault window after clicking a site’s passkey button. For panel-only prompts, turn off **Show passkey requests when the panel is closed** in **Settings → Passkeys**. In 0.5.0 or Manual mode, choose **Vault → This site → Use passkeys on this tab** first. Requests requiring user verification need a fresh passphrase check.
- [Transfer authenticators](docs/guide/keyvault-user-guide.md#move-from-google-authenticator-or-authy) in the source build under **Settings**. Scan Google Authenticator exports, review duplicates or save an encrypted authenticator-only backup. To move one code to another app, choose **Show setup QR** on the login.
- Encrypted exports include OTP secrets, counters and passkey private keys. Plaintext CSV omits those factors and exposes passwords. Keep independent account recovery methods.

## What Chrome can access

The v0.5.0 build uses `storage` for local and session data, `sidePanel` for the vault and `https://api.github.com/*` for repository operations. Only the screen-lock option requests Chrome’s optional `idle` permission. It has no `tabs`, `activeTab`, externally connectable pages or HTTP matches. Chrome may still warn that Keyvault can read and change data on websites. Its packaged scripts run on top-level HTTPS pages so the unlocked panel can match the active origin, fill a login you select and prompt for supported passkey requests according to your settings. The extension does not save a browsing history.

The development Chrome build also declares `activeTab` and `scripting`. A toolbar click can grant temporary access to reconnect the bundled fill script on an already-open HTTPS tab after an extension reload. Keyvault checks the top frame’s live origin again before offering a login. It still requires a click to fill.

The host permission list is not a list of all network destinations. Blockchain mode contacts network providers and can use an HTTPS sync server you choose. See the [privacy policy](PRIVACY.md) for what is sent, retained and deleted. The Chrome release excludes developer-only localhost access and optional GitHub OAuth device sign-in.

## Mobile app and password autofill

Use test accounts with the [mobile preview](mobile/README.md#build-and-install). Android has emulator coverage. iOS still needs signed device testing. [Transfers](mobile/docs/user-guide.md#move-logins-between-phone-and-browser) are manual. The phone preserves OTP and passkey data for backup. Use the extension for codes and passkey sign-in.

## Agent CLI and desktop approvals (preview)

Run the [offline demo](agent-cli/USER_GUIDE.md#try-the-desktop-demo) before configuring live access. The [agent host](agent-cli/README.md) uses separate provider tokens. Keep the trusted owner environment isolated from the agent.

## Automatic sync

**This optional server feature applies to blockchain mode only.** GitHub vaults sync directly with GitHub. Keyvault saves edits in this browser first. With automatic sync off, the extension sends no new edits to a sync server or Turso. GitHub backups and blockchain publication are separate actions under **Sync → Manual uploads**.

Use this optional preview to see a pending login change in a second browser before publishing it on-chain. Each browser needs the same wallet address, the same vault keys and access to the same Keyvault sync server. Each profile can have a different local passphrase.

While the panel is open and unlocked, Keyvault exchanges signed, encrypted edits on connection, after changes, when returning to the panel or network, and every minute. **Sync now** checks immediately. An upload leaves edits pending until a wallet transaction is confirmed. The server can see timing and record sizes. It can also withhold updates, so keep a separate vault backup and encrypted export.

### Try it on one computer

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

## Internal review

See the [December 18 extension review](docs/reviews/2026-12-18-extension-review.md) for findings, screenshots, test coverage and remaining risks. This is a project self-review.

## Design papers

In the development build, the idle credential list retains display information and encrypted copies of current logins. Indexing and sync can still decrypt entire collections. Run `bun run test:credential-memory` to check for retained synthetic passwords and notes in a disposable Chromium profile after garbage collection. This test cannot prove secure erasure or protect an unlocked vault from compromised extension code.

The [2024 design](docs/papers/white-paper.md#the-idea-behind-the-first-vault) explains why encrypted revisions fit a chain or a private repository. The technical paper shows [how numbered files and group checkpoints work](docs/papers/technical-paper.md#numbered-batches-and-checkpoints) and [what the browser reveals during fill](docs/papers/technical-paper.md#from-the-side-panel-to-a-sign-in-form).

**Development build only.** [Tools → Contacts](docs/guide/keyvault-user-guide.md#use-encrypted-contacts) supports manual OpenPGP exchange, full fingerprint verification and removal of trust. GitHub, S3 and Drive vaults sync encrypted contacts. Wallet contacts stay in this browser. [Tools → Page messages](docs/guide/keyvault-user-guide.md#read-an-encrypted-message-on-a-website) offers per-site detection in Chrome. Shamir recovery remains [planned](docs/plans/openpgp-and-recovery.md). See the [0.7.0 checklist](docs/releases/chrome-0.7.0.md).

[Compare AES-256 search times](https://www.blockchainkeyvault.com/home#key-search) for classical and hypothetical quantum machines. Sections 10–12 of the mathematics paper explain the model and its limits.

[Explore the interactive examples](https://www.blockchainkeyvault.com/home#design) to follow a key derivation, resolve competing edits or step through a one-time code. The [published test vectors](browser-extension/src/github/paper.test.ts) check the signed snapshot and browser key slot in sections 7 and 8 of the mathematics paper.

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

The root test command runs six suites covering agents, cache, extension, wallet frontend, extension hooks and contract. [Browser checks](browser-extension/README.md#browser-checks) and [wallet publication](frontend/README.md) run separately. See the [contract guide](contract/README.md) for Anvil and Hardhat. Use the [release checklist](docs/releases/chrome-0.5.0.md) before packaging.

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
