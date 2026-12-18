# Keyvault

> **Which version do I have?** The [Chrome Web Store](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo) currently offers 0.2.0. Follow the [0.2.0 desktop guide](https://www.blockchainkeyvault.com/docs) for wallet setup and backups. The [illustrated guide](docs/guide/keyvault-user-guide.md) and PDF cover the **0.5.0 preview**. Check the manifest version when building from source.

Keyvault encrypts your logins in the browser. Choose a [private GitHub repository](#github-vault) or a blockchain for storage. GitHub works without a wallet, smart contract, sync server or database account. The extension can also [generate TOTP and HOTP codes and create or use passkeys](#authenticator-codes-and-passkeys).

[Chrome user guide](docs/guide/keyvault-user-guide.md) · [PDF guide](output/pdf/keyvault-user-guide.pdf) · [Restore after logout](#restore-on-another-device) · [Privacy policy](PRIVACY.md)

## What Chrome can access

The v0.5.0 build uses `storage` for local and session data, `sidePanel` for the vault and `https://api.github.com/*` for repository operations. Only the screen-lock option requests Chrome’s optional `idle` permission. It has no `tabs`, `activeTab`, externally connectable pages or HTTP matches. Chrome may still warn that Keyvault can read and change data on websites. Its packaged scripts run on top-level HTTPS pages so the unlocked panel can match the active origin, fill a login you select and handle passkeys when enabled for that tab. The extension does not save a browsing history.

The host permission list is not a list of all network destinations. Blockchain mode contacts network providers and can use an HTTPS sync server you choose. See the [privacy policy](PRIVACY.md) for what is sent, retained and deleted. The Chrome release excludes developer-only localhost access and optional GitHub OAuth device sign-in.

## Mobile app and password autofill

**[Mobile user guide](mobile/docs/user-guide.md)** · [Download the PDF](output/pdf/keyvault-mobile-user-guide.pdf)

[Keyvault Mobile](mobile/README.md) is a React Native app for Android and iPhone. You can generate, save, search, edit, favorite and delete logins offline. Unlock with device authentication and use Keyvault as a password provider in other apps. You can start with an empty vault without a wallet.

**This is a development preview. Use test logins.** Android has been exercised on an emulator. The iOS app and AutoFill extension still need a signed build and device testing. Mobile changes stay on the phone until you export them. There is no automatic sync, wallet signing or blockchain publication on mobile.

| Platform | Password provider | How to try it |
| --- | --- | --- |
| Android 11+ | Autofill for supported login forms. Android 14+ also supports password retrieval and saving through Credential Manager. | In Keyvault, open **Settings → Open autofill settings** and select Keyvault. Edit a login and choose **Link an Android app** for native apps. |
| iOS 15.1+ | Password AutoFill extension for matching domains. Add and edit passwords in Keyvault. | Build both targets in Xcode, then enable Keyvault in the system password AutoFill settings. |

For Chrome on Android, also select **Chrome → Settings → Autofill services → Autofill using another service** and restart Chrome. Save the exact HTTPS sign-in domain in Keyvault.

### Run the Android preview

Install Node.js 22.11+ and the [Android build prerequisites](mobile/README.md#android). Connect a test device with a screen lock or start an emulator with a PIN. The mobile app has its own npm lockfile.

```bash
cd mobile
npm ci
cd android
./gradlew :app:installPreview
```

Open **Keyvault → Create vault**. The preview includes its JavaScript bundle and runs without a development server. See the [iOS build instructions](mobile/README.md#ios) for signing, App Groups and extension setup.

### Move passwords between devices

Encrypted transfers with Chrome 0.5.0 preserve authenticator setup keys, HOTP counters and passkeys, including logins without passwords. The mobile preview stores these for backup only. Use Chrome to generate codes or sign in with passkeys. A backup is a snapshot. Check the latest HOTP counter before using a restored login.

1. In the updated extension's **Settings**, choose **Export encrypted JSON** and **Download vault backup**. The first file holds encrypted logins. The second is an unencrypted key that also authorizes sync updates. Keep them separate and protect the key.
2. In the mobile app, open **Settings → Backups & transfers → Import from extension**. Select the encrypted JSON first, then the matching `keyvault_backup.json` or legacy `encryption_key.json`. Unlock, review and import. Matching saved logins are skipped.
3. For phone recovery, choose **Create encrypted backup** and store its new recovery code separately from the file. Make a new backup after changes. The browser's key file alone cannot restore phone-only passwords.

See [backups and transfers](mobile/README.md#backups-and-transfers) for the reverse transfer, limitations and restore steps.

## Local vault and recovery

On first setup, Keyvault encrypts saved logins, pending changes, vault keys and GitHub settings (including the access token) in this browser. Choosing how to unlock the local copy leaves your storage provider, sync keys and existing backups in place. Nothing is uploaded by this step.

Select **Passphrase** (recommended) or **No passphrase** on **Protect this browser**. To change it later, open **Settings → Browser protection**. Choose **Change protection** and confirm your current passphrase, or **Add passphrase** to start protecting an automatically opening vault. Each browser profile has its own setting. Existing protected profiles keep the five-minute default.

| Ask for passphrase | When the vault locks |
| --- | --- |
| After 5 minutes of inactivity (default) | After five minutes without typing or clicking in the panel, or when you close it. |
| Hourly, Daily, Weekly, Monthly (30 days) | After 1 hour, 24 hours, 7 days or 30 days from the last unlock. Activity does not extend the deadline. These choices survive browser restarts. |
| After browser restart | When the browser fully exits or the extension reloads or updates. Closing the last window may leave the browser running. |
| On screen lock or browser restart (Chrome) | Also locks when Chrome reports a locked screen or screensaver. Allow the optional `idle` permission when prompted. If you revoke it, the next unlock returns to the five-minute default. Chrome has no general OS login trigger. |
| No passphrase | Opens automatically. Anyone using this profile can access the vault. There is no local recovery code or **Lock vault** button. |

**Lock vault** ends remembered access early. Restart and screen-lock modes keep a key in browser session memory. Timed modes and **No passphrase** keep a non-exportable key in this profile’s IndexedDB. The extension enforces elapsed time and clears an expired key on the next check, including when you reopen the panel. The key has no hardware-enforced expiry. Use the default on shared devices.

For passphrase protection, enter at least 15 characters twice. Reveal or copy the recovery code and save it privately outside the profile before choosing **Encrypt local vault**. If you restart setup, save the new code. **Use recovery code** resets a forgotten passphrase and restores the five-minute default. The code still works after a reset. Removing the passphrase invalidates it. Recovery needs the original browser data. Losing both unlock methods can leave unsynced changes inaccessible.

For a new device, keep your [vault backup](docs/reviews/2026-12-13-vault-secret.md) and an encrypted login export. Existing AES key files still work. Read the [migration, recovery and autofill guide](docs/reviews/2026-12-12-local-vault.md) before upgrading a profile. The Chrome panel test covers an upgrade with synthetic data in a disposable browser profile.

### Upgrading an unpacked extension

1. Keep a current copy of your vault key and an encrypted credential export. A backup of the extension folder contains program files only.
2. In Chrome, check **Extensions → Keyvault → Details → Loaded from**. Rebuild or copy the Chrome build into that same folder. Close other Keyvault panels, click **Reload** on the existing extension and refresh any open sign-in pages. Loading a separate worktree as a new extension can open a separate vault.
3. Look for **Keyvault v0.5.0**. Unlock your existing protected vault as usual. When upgrading from unprotected storage, complete **Protect this browser** using [the options above](#local-vault-and-recovery). Older builds cannot read every new storage format. Avoid downgrading in place.
4. Open **Vault → All** to find your logins. Search checks sites, usernames and notes. **This site** and **Fill** require an exact HTTPS origin. If you have older entries saved as hostnames, use the pencil to edit the website to its full, verified HTTPS address.

## GitHub vault

Choose this option for automatic sync and restore through a personal, private repository on github.com. No GitHub ruleset is required. This mode works directly from the extension. It never needs a wallet, Vercel or Turso.

### Set up or move a vault

1. In a new browser profile, protect the browser and choose **Use GitHub → New vault**. For a vault already in this browser, use **Settings → Move vault to GitHub**. First, check that the logins you want are present, save an encrypted export and turn off automatic server sync if enabled.
2. Enter a repository name, for example `keyvault`. Keyvault turns spaces into hyphens as you type or paste, so `keyvault credentials` becomes `keyvault-credentials`. Choose **Create on GitHub**. Check the name, your personal account and **Private** visibility on [GitHub’s new repository page](https://github.com/new?owner=@me&visibility=private&name=keyvault). Turn on **Add README** to initialize the default branch, then click **Create repository**. If you already have a dedicated private repo, just enter its name in Keyvault.
3. Return to Keyvault, check that the name matches and choose **My private repo is ready**. GitHub can only grant access to a specific repository once it exists. This flow needs one token.
4. Choose **Create a token on GitHub**. Keyvault prefills the token name and a reminder in the description. You still need to select the repository and permission on [GitHub’s fine-grained token form](https://github.com/settings/personal-access-tokens/new?name=Keyvault+sync).

   - Choose your personal account as **Resource owner** and set an expiration.
   - Under **Repository access**, choose **Only select repositories**. Select just the private vault repo.
   - Under **Permissions → Repositories**, click **Add permissions**. Type `Contents` in **Search**, check **Contents**, then close the menu.
   - On the **Contents** row, open **Access** and choose **Read and write**. Keyvault needs this to [save the encrypted vault file](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents). GitHub adds **Metadata** automatically. Leave **Administration** off.

   GitHub should now show **Repositories 2** and **Account 0**. The two repository permissions apply to your one selected repo.

   | Permission | Access |
   | --- | --- |
   | Contents | Read and write |
   | Metadata (required) | Read-only |

5. Check that **All repositories** is off. Choose **Generate token**. Copy it into **Repository token** in Keyvault, choose **Connect GitHub**, confirm the repository name and choose **Check repository**. Keyvault checks ownership and privacy. Review the token’s scope on GitHub yourself.
6. Choose **Download vault backup** and keep that private key file somewhere safe outside the repo. Choose **Create GitHub vault** or **Switch to GitHub**. The extension writes a signed, encrypted file named `keyvault-v1.json` and checks the uploaded bytes. An existing vault file is never replaced during setup.
7. Open **Sync** and check for **Verified on GitHub**. Migration copies the vault on this browser, including pending edits. This profile stops using blockchain sync. The original chain records and manual backups stay in place.

If an older setup link requested **Administration** across all repositories, close that form. If you already generated the temporary **Keyvault setup** token, [revoke that token on GitHub](https://github.com/settings/personal-access-tokens). Keep your separate, repository-specific sync token.

**Advanced · Create via API** is optional. Use it only if you already have a short-lived token limited to [Repository creation](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user) write access. It can create repositories on your account. Confirm the account and name, choose **Create private repository**, then revoke the setup token. Keyvault discards it after creation. Continue with step 4 for the separate sync token.

### If a GitHub tab does not open

Choose **Copy link** beside the GitHub action, open a browser tab with Ctrl+T (⌘T on a Mac), paste the address and press Enter. **Tab didn’t open? Continue manually** also shows the full address and menu path. You can select and copy the address yourself if clipboard access fails.

- To open the repository form manually, choose **+ → New repository** on GitHub and follow step 2.
- To open the token form manually, choose your GitHub profile picture → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Name it **Keyvault sync** and follow steps 4 and 5. Paste the generated token into Keyvault. The link you copied earlier is only the address of the form.

### Log out and test a GitHub restore

**Settings → Log out** clears Keyvault’s local vault, keys, saved tokens, sync history, preferences and session data across all Keyvault panels in this browser profile. GitHub files, blockchain records, backups you already downloaded and other browser profiles stay in place. Logging out does not revoke a token on GitHub.

1. Check **Sync → Verified on GitHub** and note the repository name. If changes are pending or sync is paused, resolve them first. Unsynced changes are lost on logout.
2. Choose **Settings → Download vault backup**. Keep the JSON key file somewhere private outside the repository. Earlier vaults may download as `encryption_key.json`. Keep an independent **Export encrypted JSON** copy of your logins as well. You need the original key file for GitHub restore, even if you remember your passphrase and recovery code.
3. Make sure you can access your GitHub account independently and have a valid token for this repository, or can create another. Choose **Settings → Log out**, review the warning, check the acknowledgment and choose **Log out and clear local vault**.
4. At **Protect this browser**, choose local protection again. The old recovery code can no longer recover the cleared vault. Follow the restore instructions below starting at step 2.

For a temporary lock, choose **Lock vault**. To stop syncing and keep the local vault, choose **Sync → Disconnect or replace token → Disconnect GitHub**.

### Restore on another device

Use these steps after **Log out** or on a new device. If the panel says **Unlock Keyvault**, your local vault still exists. Unlock it with that browser’s passphrase or use its recovery code.

1. On **Protect this browser**, choose [how to open this profile](#local-vault-and-recovery). With a passphrase, save the new recovery code. Skip this step if you already see **Choose your storage**.
2. Choose **Use GitHub → Restore**. Leave the existing private repository in place. Use a valid token for that repo or [make a new fine-grained token](#set-up-or-move-a-vault) with **Contents → Read and write** for that repo alone.
3. Paste the token in **Repository token** and choose **Connect GitHub**. Verify the owner, enter the repository name alone (for example `keyvault`) and select **Check repository**.
4. Under **Choose your vault backup**, select the original `keyvault_backup.json` or legacy `encryption_key.json`. If another browser still opens the vault, get a fresh copy there via **Settings → Download vault backup**. Keep that browser intact.
5. Select **Restore from GitHub**. Keyvault reads `keyvault-v1.json` from the repo and verifies and decrypts the history locally. Check **Vault → All** for a recent login and **Sync → Verified on GitHub** before retiring the old copy.

A dated `keyvault_credentials_*.encrypted.json` is a separate login export. Use **Settings → Import CSV or encrypted JSON** with the matching vault key to recover missing entries. Import skips existing website and username pairs. The repository file, login export, passphrase and recovery code cannot replace the private key file.

For an older, manual GitHub backup, select **Import an older backup with numbered .enc files** before checking the repo. Select the matching key file and choose **Import and start sync**. Keyvault keeps the originals and creates the signed vault file. Compare the restored entries with a trusted copy because older backups may be incomplete.

| What to keep | What it does |
| --- | --- |
| Vault backup JSON | Supplies the private keys for cross-device restore. Anyone with this file and the encrypted records can read the vault. |
| Browser passphrase and recovery code | Unlock or recover local storage in that browser profile. They cannot decrypt the GitHub vault by themselves. |
| GitHub access token | Lets Keyvault read and write the repository. Replace expired tokens from **Sync → Disconnect or replace token**. |
| Independent encrypted export | Lets you recover logins with your vault key if the repository becomes unavailable. Keep GitHub account recovery methods outside this vault too. |

### How GitHub sync works

The panel saves locally first, syncs after changes and checks every minute while open and unlocked. **Sync now** checks immediately. Offline edits stay on this device. When two devices change the same item, use **Sync → Needs review** to pick a version. Disconnecting removes the stored token and leaves local and remote data intact.

Keep the repo private. GitHub sees file sizes and update times. Keyvault checks the repo identity, branch, visibility, signature and previously verified history. A repository owner can still delete or rewrite history. A brand-new device cannot detect every rollback. Updates rewrite the full encrypted file, currently limited to 6 MiB. See [storage design and limits](docs/plans/github-storage.md).

## Authenticator codes and passkeys

A login in the browser extension can hold a password, one authenticator setup key and multiple passkeys. You can also save a login with just an authenticator or passkey. Existing password entries work as before. **Update the extension on every device before editing these logins.** Older versions can drop the new fields when saving a change.

### Set up TOTP or HOTP

1. Open the site's two-factor authentication settings and choose an authenticator app. If it shows a QR code, look for the manual setup key. Keep the site's recovery codes somewhere separate from Keyvault.
2. Unlock Keyvault. Choose the pencil (**Edit login**) or **Vault → New login**. For a new entry, fill in the URL and username. Clear the generated password if you only want to save codes.
3. In **Authenticator**, paste the Base32 setup key or the entire `otpauth://` link. A temporary six-digit code won't work as a setup key. Check the settings shown below the field and choose **Add credential** or **Update credential**.
4. Copy a code from the credential card and enter it on the site to finish setup.

| Code type | Setup with a manual key | Using the credential card |
| --- | --- | --- |
| Time-based (TOTP) | Keep **Time (TOTP)**. The default is six digits, SHA-1 and 30 seconds. | Click the code to copy it. The countdown shows when the code will refresh. If codes fail, check the device clock. |
| Counter-based (HOTP) | Choose **Counter (HOTP)** and enter the site's **Next counter**, starting at 0 unless the site specifies another value. | Choose **Generate code**, then click the code to copy it. **Next code** consumes another counter value. Copying a code again leaves the counter unchanged. |

An `otpauth://totp/` or `otpauth://hotp/` link supplies its own settings. Keyvault supports SHA-1, SHA-256 and SHA-512 with 6–8 digits. A TOTP link can specify the period in seconds. An HOTP link must include a counter.

**Use HOTP on one device at a time.** Keyvault saves the next counter as an encrypted edit before displaying each code. Sync the change and check the next counter on the receiving device before switching. Two offline devices or a stale backup can reuse a counter. If you advance too far, follow the site's instructions for resynchronizing the authenticator.

### Create or use a passkey

1. Open the site's HTTPS sign-in or security page. Unlock the extension and select **Vault → This site → Use passkeys on this tab**. Wait until the panel says **Ready**.
2. Start the action on the website. To register, choose the site's option to add a passkey. To sign in, choose its passkey sign-in option.
3. Check the site address, passkey domain and account shown by Keyvault. When registering, choose an existing login for that site or **New login**. When signing in, select the matching account.
4. Check the account, enter your local passphrase **only in the extension panel** if prompted and choose **Save passkey** or **Sign in**. Wait for the website to confirm success.

The default five-minute setting verifies the passphrase for each passkey request. With remembered access, Keyvault asks again when the website requires user verification. With **No passphrase**, choose **Use browser instead** for sites that require verification, or add a passphrase first. A click alone only confirms user presence.

Choose **Use browser instead** to use a different provider. **Stop**, locking the vault, changing tabs, leaving **This site** or loading another document ends the connection. If the browser prompt appears first, cancel it, enable Keyvault for the current page and retry the site's action.

Keyvault creates software passkeys for top-level HTTPS pages using WebAuthn ES256 (P-256). It supports discoverable credentials, anonymous attestation and sites that specify which keys to allow or exclude. The browser handles conditional and silent requests, external security keys, requests without ES256 support and extensions beyond `credProps`. Some sites start a request before the panel connects. To use Keyvault for an account with an existing device-bound passkey, register an additional passkey on the site.

**Tools → Generate keypair** is for OpenPGP messages between wallets. Register passkeys from the website’s own security page.

### Sync, backup and removal

- **Sync** transfers authenticator settings and passkeys with the encrypted login. Each HOTP use adds a pending edit. TOTP refreshes and passkey sign-ins do not create new revisions.
- In blockchain mode, **Settings → GitHub repositories** configures a private repository and a fine-grained token with Contents read/write access for that repository. **Sync → GitHub Repositories → Push** appends encrypted copies. This older upload view only checks the file count. A repeated push of pending edits can create additional copies. Use [GitHub vault](#github-vault) for verified two-way sync and restore.
- **Settings → Export encrypted JSON** includes the current OTP settings, HOTP counters and passkey private keys. Keep the file separate from **Download vault backup**, which supplies the keys needed to decrypt it. Use **Import CSV or encrypted JSON** to restore credentials with the same vault key. Import skips existing URL and username pairs.
- **Export unencrypted CSV** omits OTP secrets and passkeys. It skips entries that only contain authenticators.
- **Edit login → Remove → Update credential** removes a factor from a login. If it is the only sign-in method, add another method first or delete the login. Revoke the old factor on the website too. Removing it from Keyvault leaves earlier encrypted revisions in the append-only history.

Anyone with both your vault decryption key and your encrypted records can recover the password and its stored factors. Keep independent recovery methods outside this vault.

## Automatic sync

**This optional server feature applies to blockchain mode only.** GitHub vaults sync directly with GitHub. Keyvault saves edits in this browser first. With automatic sync off, the extension sends no new edits to a sync server or Turso. GitHub backups and blockchain publication are separate actions under **Sync → Manual uploads**.

Use this optional preview to see a pending login change in a second browser before publishing it on-chain. Each browser needs the same wallet address, the same vault keys and access to the same Keyvault sync server. Each profile can have a different local passphrase.

While the panel is open and unlocked, Keyvault exchanges signed, encrypted edits on connection, after changes, when returning to the panel or network, and every minute. **Sync now** checks immediately. An upload leaves edits pending until a wallet transaction is confirmed. The server can see timing and record sizes. It can also withhold updates, so keep a separate vault backup and encrypted export.

### Try it on one computer

1. Run `bun run local:chrome` in `browser-extension` for the developer build. In a disposable Chromium profile, load the unpacked extension, enter a test wallet address and create a new vault. Save the **vault backup** separately for the second profile. Use fake logins only. The first transfer links this profile to the server URL and wallet.
2. Open **Sync → Set up automatic sync → Local test → Download setup file**. Save the signed public file as `~/Downloads/keyvault-cache-policy.json`. It authorizes the test vault and extension. Never send the private vault backup to the server.
3. From the root of this checkout with Bun and the project dependencies installed, run the following command. Leave it running.

   ```sh
   bun run sync:local
   ```

   If the download has another name, pass the path as in `bun run sync:local "/path/to/setup.json"`. The server listens on `http://127.0.0.1:8787/sync` and saves the encrypted history to a local SQLite file. It prints the file path at startup. This command never connects to Turso.
4. When the terminal shows **Listening**, click **Enable sync**. Keyvault checks access first. If the check fails, sync stays off. Once the status reads **On**, add a fake login. Look for **Encrypted edit stored.** in the terminal.
5. To see the login on another profile, load the same unpacked folder there, enter the same test wallet address and import the first profile’s **vault backup**. Choose **Sync → Set up automatic sync → Local test → Enable sync**. Reuse the running server. Check **Vault** for the login.

Choose **Turn off** in each test profile, then press Ctrl+C in the terminal. This stops future checks and the local server. Previously sent edits and requests already in flight are unaffected. Restarting the same command reuses the SQLite file under `$XDG_STATE_HOME/keyvault/sync-tests` or `~/.local/state/keyvault/sync-tests`.

### Connect to a server you already have

Choose **Sync → Set up automatic sync**. In the developer build, select **Existing server**. Ask the operator for the HTTPS URL ending in `/sync`. They need the signed public setup file from **Setting up the server yourself?** to authorize your extension and vault. Select **Enable sync**. A second device needs its extension origin authorized too. The bundled test launcher accepts one origin at a time.

The server operator chooses the storage backend. A hosted service can use Turso. Only the operator needs database credentials. Do not paste a database token, repository URL or wallet website into the server field. **Turn off** stops future checks in this profile and leaves existing server copies in place.

See the [automatic sync guide](docs/reviews/2026-12-13-automatic-sync.md) for hosted staging, conflict resolution and confirmation, and [signed cache access](docs/reviews/2026-12-13-vault-secret.md) for authentication details.

### Developer notes

The [sync protocol and encrypted browser journal](docs/plans/sync-protocol.md) are available for integration testing with in-memory, SQLite and Turso adapters. The [Turso staging report](docs/reviews/2026-12-13-turso.md) explains how to run the hosted database test. The [browser and cache report](docs/reviews/2026-12-13-cache.md) covers concurrent updates and recovery with the cache offline. The [publication and migration report](docs/reviews/2026-12-13-publication.md) covers frontend verification and restore tests. The hosted API and automatic migration remain disabled in the released workflow. The extension still publishes legacy bundles. See [ADR-004](memory-bank/decisions/adr-004-encrypted-remote-staging.md), the [test-first plan](docs/plans/2026-12-12-remote-staging.md), and the [security/readiness report](docs/reviews/2026-12-12-report.md).

## Agent CLI and desktop approvals (preview)

**User guide** · [Markdown](agent-cli/USER_GUIDE.md) · [PDF](output/pdf/keyvault-agent-user-guide.pdf)

The [agent-cli workspace](agent-cli/README.md) lets a coding agent check GitHub CI results or Vercel deployment states through a CLI or a local MCP server. You choose one repository and Git ref, one Vercel project, or both. A trusted host makes the requests and returns counts and states. Agents cannot request passwords, run arbitrary HTTP calls, deploy, or sign transactions.

**Try the offline desktop demo** from the repository root on Linux or macOS with Bun, Node.js 22.19+ and Python 3 with Tk. No account, token, wallet or backup is required.

```sh
bun install --frozen-lockfile
bun run build:agent
node agent-cli/dist/keyvault-host.cjs demo codex --desktop
```

Select **GitHub checks** or **Vercel deployments** and click **Simulate agent request**. Choose **Approve once** or **Deny** within 30 seconds. The result and session activity appear in the same window. Click **Revoke access** to end the demo.

For a terminal-only walkthrough, see [Try the CLI manually](agent-cli/README.md#try-the-cli-manually).

**Before using real tokens**, follow the [owner setup, sandbox and MCP guide](agent-cli/README.md#using-real-tokens). The host uses a separate encrypted local token store. Anyone who can reach a session socket can exercise its grant. Give an isolated agent only its own socket directory and the client bundle. An agent with unrestricted access to your user account can bypass this separation.

## System Architecture

The mobile app uses a local encrypted vault and native password providers. It exchanges encrypted password files with the browser extension.

GitHub mode connects the browser extension directly to the GitHub REST API. The diagram below covers blockchain mode.

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ Browser         │    │ Frontend        │    │ Smart Contract  │
│ Extension       │───▶│ (React App)     │───▶│ (Blockchain)    │
│                 │    │                 │    │                 │
│ • Encrypt/      │    │ • Wallet        │    │ • Store         │
│   Decrypt       │    │   Integration   │    │   Encrypted     │
│ • UI/UX         │    │ • Transaction   │    │   Data          │
│ • Local Storage │    │   Management    │    │ • Public Keys   │
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

### Component Interactions

1. **Browser Extension** → **Frontend**: Sends encrypted credential data via postMessage API
2. **Frontend** → **Smart Contract**: Submits encrypted data to blockchain via wallet transactions
3. **Smart Contract**: Stores encrypted blobs and public keys on-chain with append-only structure

## Deployments

| Network | Address | Explorer |
|---------|---------|----------|
| Astar | `0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0` | [Blockscout](https://astar.blockscout.com/address/0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0) |
| Base | `0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403` | [Basescan](https://basescan.org/address/0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403) |
| Localhost | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | - |

## Quick Start

### GitHub only

Use [Bun](https://bun.sh) and Node.js 24 LTS. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
cd browser-extension
bun run build
```

Load `browser-extension/dist` as an unpacked extension and follow [GitHub vault setup](#github-vault). For Firefox, run `bun run build-firefox` and follow the [browser instructions](browser-extension/README.md).

### Blockchain development prerequisites
- Node.js 24 LTS and Bun
- [Foundry](https://book.getfoundry.sh/getting-started/installation) for local blockchain
- MetaMask or compatible Web3 wallet
- Firefox Developer Edition (for Firefox users) or Chromium-based browser (Chrome, Brave, etc.)

### Local Development Setup

1. **Clone and setup**:
   ```bash
   git clone https://github.com/lousydropout/keyvault.git
   cd keyvault
   ```

2. **Start local blockchain** (Terminal 1):
   ```bash
   cd contract
   bun install
   bun run local:node
   ```

3. **Deploy smart contract** (Terminal 2):
   ```bash
   cd contract
   bun run local:deploy
   # Note the deployed address
   ```

4. **Start frontend** (Terminal 3):
   ```bash
   cd frontend
   bun install
   bun run dev
   ```

5. **Install browser extension**:
   ```bash
   cd browser-extension
   bun install
   bun dev
   # Load the extension in your browser (see browser-extension/README.md)
   ```

### Production Usage
Build Chrome with `bun run build` in `browser-extension`. Choose [GitHub](#github-vault) for wallet-free sync. For blockchain publication, connect the same wallet on [the wallet site](https://dapp.blockchainkeyvault.com) and select the matching Astar or Base network. See [Publish to a blockchain](docs/guide/keyvault-user-guide.md#publish-to-a-blockchain).

## Project Structure

- [**`/agent-cli`**](agent-cli/README.md) · Owner service, desktop approvals, read-only CLI and MCP server
- **`/mobile`** - React Native vault, Android Autofill and Credential Manager services, iOS AutoFill extension
- **`/contract`** - Hardhat project containing the Keyvault smart contract
- **`/frontend`** - React application for Web3 interactions and UI
- **`/browser-extension`** - Browser extension for credential management and encryption

## Purpose and Security Model

### Core Purpose
Keyvault encrypts revisions locally and syncs them through the storage provider chosen by the user.

### Security Approach
- **Client-side encryption** protects saved logins in the extension and mobile app using AES-GCM.
- **Revision history** retains earlier encrypted changes. GitHub mode checks for concurrent edits and rollback against the local checkpoint.
- **OpenPGP** supports signed, encrypted messages between wallet addresses in blockchain mode.
- **Blockchain publication** requires wallet approval. GitHub mode uses repository authorization instead.

## Data Structure and Storage

### Credential Format
Keyvault stores credentials as encrypted JSON objects with the following structure:

#### Password Credentials (Addition/Update)
```json
{
  "version": 1,
  "type": 0,
  "id": "<unique_credential_id>",
  "timestamp": "<last_updated_timestamp>",
  "isDeleted": false,
  "url": "<website_url>",
  "username": "<username>", 
  "password": "<password>",
  "description": "<optional_description>"
}
```

A live login may also carry an `otp` object and a `passkeys` array. These are optional trailing fields in the encrypted credential array. HOTP counters use decimal strings to preserve 64-bit values. Each passkey includes the relying party ID, credential ID, user handle, username, creation time and PKCS#8 private key. The extension returns only public registration data and signed assertions to the site.

#### Password Credentials (Deletion)
```json
{
  "version": 1,
  "type": 0,
  "id": "<unique_credential_id>",
  "timestamp": "<deletion_timestamp>",
  "isDeleted": true,
  "url": "<website_url>"
}
```

#### Additional Credential Types
The system also supports:
- **Keypair Credentials** (`type: 1`): For storing cryptographic key pairs
- **Secret Share Credentials** (`type: 2`): For Shamir's Secret Sharing
- **Contact Credentials** (`type: 3`): For storing contact information

#### Credential Versioning System
- **`id`**: A unique identifier (generated using `crypto.getRandomValues()`) that remains constant across all versions of a credential
- **`timestamp`**: Used to order versions chronologically within a credential chain
- **Credential Chains**: All versions of a credential share the same `id`, forming a chronological chain of updates
- **New Credentials**: Get a new randomly generated `id`
- **Updated Credentials**: Keep the same `id` but get a new `timestamp`
- **Deleted Credentials**: Create a deletion record with the same `id` and `isDeleted: true`

### Blockchain Storage Process
1. **Compression**: Credentials are shortened using the `createKeyShortener` utility, which converts objects to compact arrays by removing keys and trimming trailing null/undefined values
2. **Bundling**: Multiple shortened credentials are bundled together into arrays
3. **Serialization**: Bundles are serialized using MessagePack for efficient binary encoding
4. **Encryption**: Serialized bundles are encrypted using AES-GCM with unique initialization vectors (IVs)
5. **On-Chain Storage**: Encrypted blobs are stored as base64-encoded strings in the smart contract's `entries` mapping

### Revision history

The contract appends encrypted entries. GitHub mode replaces a signed, encrypted history file using the previous file revision to check for concurrent writes. Other devices can create conflicting edits. Resolve these in **Sync**. Removing a login leaves earlier revisions in history. A repository owner can delete or rewrite the GitHub copy, so keep independent backups.

## Encryption Details

### Algorithm: AES-GCM
- **Security**: Strong encryption with built-in authentication
- **Performance**: Efficient for both encryption and decryption
- **IV Requirement**: Each operation uses a unique Initialization Vector
- **Format**: Stored as `iv + ciphertext` concatenated string

### Why AES-GCM?
- Industry-standard encryption with proven security
- Provides both confidentiality and integrity protection
- Efficient performance for web applications
- Wide browser support for WebCrypto API

## Network Support

### Supported Networks
- **Localhost** (Chain ID: 31337): Hardhat development network
- **Shibuya** (Chain ID: 81): Astar testnet (contract deployment only)
- **Astar** (Chain ID: 592): Production mainnet
- **Base** (Chain ID: 8453): Production mainnet

**Note**: Frontend and browser extension support localhost, Astar, and Base. Shibuya support is available for contract deployment but not in the frontend interface.

### Network Configuration
- Chain selection is handled dynamically at runtime via the extension's chain selector
- Smart contract addresses are configured in `CHAIN_CONFIGS` and automatically selected per network
- Wallet network switching is handled through the UI

## Development Commands

### Contract Development
```bash
cd contract
bun run local:node      # Start local blockchain
bun run local:deploy    # Deploy to localhost
bun run hardhat console --network localhost # Interactive contract debugging
```

### Frontend Development
```bash
cd frontend
bun run dev            # Development server
bun run build          # Production build
bun run lint           # Code linting
```

### Browser Extension Development
```bash
cd browser-extension
bun run build         # Chrome release, HTTPS sites only
bun run local:chrome  # Developer build with localhost testing
bun run build-firefox # Firefox archive
bun test              # Run test suite
```

### Dependency checks

Install from the root `bun.lock` with `bun install --frozen-lockfile`. When updating packages, also refresh the root `package-lock.json` in a separate clean checkout with `npm install --package-lock-only --ignore-scripts`. Running `npm ci` in a Bun checkout replaces its installed dependencies.

Use `bun audit --production` to check runtime packages and `bun audit` to include development tools. Run `npm audit --omit=dev` to check the production tree in the npm lockfile.

The root Zod 4 dependency keeps the optional ABI validation peer on the patched release. Hardhat and its plugins still require Zod 3 for contract development. Track [the upstream advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) when updating Hardhat. The `ws` override keeps ethers and viem on a shared patched 8.x version.

### Testing

Run these commands from the repository root. Use `bun run test` so each suite runs in its own environment. A bare `bun test` at the root also tries to run the Vitest suites without their browser environment.

```bash
bun install --frozen-lockfile
bun run test                     # Agent CLI, cache, extension, frontend, mounted extension tests and contracts
bun run test:agent              # Offline broker, CLI and MCP client tests
bun run typecheck:extension      # Includes Bun and Vitest test files
bun run test:coverage:extension  # Separate Bun and Vitest coverage reports
```

[Extension testing](browser-extension/README.md#testing) explains how to read the reports and run a single test. The browser checks run separately with disposable profiles and synthetic data.

```bash
bunx playwright-core install chromium
bun run test:protection      # Passphrase choices, locking and recovery
bun run test:authenticators  # Site matching, OTP and passkeys
bun run test:github-vault    # Private repo, logout and restore using a mock API
bun run test:automatic-sync  # Two profiles and a local SQLite service
```

The root runner executes the agent CLI, cache, extension, frontend, mounted hooks and contract suites even when one fails. Run the [mobile checks](mobile/README.md#verification) separately with `cd mobile && npm ci && npm run typecheck && npm test && npm run test:transfer`. Run `npm run test:coverage` in `mobile/` for the vault model, sign-in methods and encrypted transfer modules. The [repair results](docs/reviews/2026-12-12-regression-report.md#repair-results) cover the December 12 regressions and remaining verification gaps.

For **end-to-end tests**, run `bun run test:publication` at the root for browser publication and recovery. After the [Android emulator setup](mobile/README.md#android-end-to-end-tests), run `cd mobile && npm run test:e2e` to exercise the React Native app, both Android password provider APIs, encrypted backup recovery and transfers with the extension. The mobile runner creates its own temporary emulator and synthetic logins.

## Troubleshooting

### Common Issues

**Contract deployment address mismatch**:
- Check deployed address with: `bun hardhat ignition status localhost-london`
- Update `frontend/src/localKeyvaultAddress.ts` if needed

**Extension communication failures**:
- Verify extension is loaded and active
- Check browser console for postMessage errors
- Ensure frontend origin matches extension permissions

**Wallet connection issues**:
- Confirm MetaMask is installed and unlocked
- Verify correct network selection (localhost/Astar)
- Check wallet permissions for the application

**Transaction failures**:
- Ensure sufficient gas/tokens for transactions
- Verify contract address is correct for the network
- Check wallet nonce synchronization

## Earlier Versions

This repository represents a refactor from an earlier ink!-based implementation. The conversion to Solidity was made to improve block explorer compatibility and verification capabilities.

Previous repositories:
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

For more details about the hackathon, see Tina Bregović's write-up: [Polkadot ink! Hackathon powered by Encode Club—Prizewinners and Summary](https://www.blog.encode.club/polkadot-ink-hackathon-powered-by-encode-club-prizewinners-and-summary-0ee9efac42ea#a067).
