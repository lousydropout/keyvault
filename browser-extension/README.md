# Keyvault browser extension

[User guide](../docs/guide/keyvault-user-guide.md) · [Privacy policy](../PRIVACY.md) · [Chrome permissions](../README.md#what-chrome-can-access)

Use `bun run build` for the Chrome release. Use `bun run local:chrome` for the localhost wallet, SQLite test server or optional OAuth device flow. Both write to `dist/`. Rebuild the release after running development tests.

## Local unlock options

**Protect this browser** and **Settings → Browser protection** let each profile use a passphrase (default) or open automatically. [Local vault and recovery](../README.md#local-vault-and-recovery) explains key storage, fixed intervals, browser restart and Chrome screen lock. The latter requests the optional `idle` permission only when selected. Run `bun run test:protection` from the repository root to build and test these choices in a disposable Chrome profile.

## Owner CLI storage setup

The Linux development build supports [encrypted S3 setup](../docs/guide/keyvault-user-guide.md#create-s3-storage-with-the-owner-cli) in the new primary, move and additional backup forms. Run `bun run keyvault` and choose **Connect a browser**. After delivery the draft is encrypted locally. Use **Set up with AWS CLI** to resume it. Discarding a draft leaves the AWS key active. See **Review or clean up S3 setups** in the owner CLI. Run `bun run test:s3-setup` from the repository root to test with an isolated Chromium profile, fake AWS CLI and intercepted S3 requests. The [GitHub CLI shortcut](../docs/guide/keyvault-user-guide.md#prepare-the-repository) creates a private repository and leaves token selection to the owner.

## Local browser transfer

On Linux, the development build supports [one-time transfers between unlocked panels](../docs/guide/keyvault-user-guide.md#transfer-a-secret-between-browser-profiles). Install the owner CLI host for each browser, then use **Settings → Browser transfer**. Choose one secret, one sync connection or **All sync connections**. Verify the destinations in the receiving panel before applying. Native messaging is optional. Received secrets stay encrypted in that browser profile and are deleted on logout. The coding-agent CLI has no transfer tools.

For another device, [export sync connections separately](../docs/guide/keyvault-user-guide.md#move-sync-connections-to-another-device). The encrypted file includes provider credentials. Keep it separate from the vault key. A fresh profile can use **Restore from connections file** without the CLI.

## Import passwords

Use **Settings → Import from Chrome or Brave** to [preview a browser CSV](../docs/guide/keyvault-user-guide.md#import-passwords-from-chrome-or-brave). See [matching and persistence](../docs/plans/browser-password-import.md) for implementation details. **Import encrypted JSON** handles Keyvault backups separately.

## Authenticator codes and passkeys

See the [setup, sign-in and backup guide](../README.md#authenticator-codes-and-passkeys) for step-by-step instructions.

- To attach [TOTP](https://www.rfc-editor.org/rfc/rfc6238) or [HOTP](https://www.rfc-editor.org/rfc/rfc4226) to a login, choose **Scan setup QR** or paste a manual key or an `otpauth://` link into **Authenticator** under **Vault → New login** or **Edit login** (the pencil).
- In the updated source build, open [Settings → Transfer authenticators](../docs/guide/keyvault-user-guide.md#move-from-google-authenticator-or-authy) for Google transfer QR codes or encrypted authenticator-only backups. Scanning uses the local QR library and the browser’s camera or screen picker. No additional manifest permissions are needed.
- Use **Show setup QR** on a login to share the setup key with another authenticator app. Confirm each reveal. The QR hides after 30 seconds or on focus loss.
- In the source build, **Fill username** on a matching passkey card enters just the saved username on the original HTTPS site. For a login that also has a password, **Fill login** is a separate action. The website starts the passkey request and you approve it in Keyvault.
- For [WebAuthn](https://www.w3.org/TR/webauthn-3/) registration and sign-in, **Settings → Passkeys** defaults to Automatic in the source build. The unlocked panel handles requests first. In the Chrome build, **Show passkey requests when the panel is closed** is on by default. Turning it off keeps Automatic prompts in the unlocked panel only. A recent interaction on the active HTTPS page is required for the popup. Manual keeps the 0.5.0 workflow under **Vault → This site → Use passkeys on this tab**. Disabled leaves requests to the browser. This needs browser support for main-world content scripts.

The panel binds each request to the active top-level HTTPS origin, checks the relying party domain against public and private suffixes and asks for approval. Only a fresh passphrase check sets the WebAuthn user verification flag. With no passphrase, requests that require verification are blocked and offer browser fallback. Registration saves the encrypted login before returning the public key. The content scripts relay public WebAuthn inputs and responses. Signing happens in the unlocked extension panel.

## GitHub primary storage

Choose **Use GitHub** for a new vault or restore. Follow the [repository and permission guide](../docs/guide/keyvault-user-guide.md#connect-a-private-repository). Create the private repository before requesting a token. See [manual navigation](../README.md#if-a-github-tab-does-not-open) if a tab fails to open.

The 0.6.1 build writes encrypted numbered batches and a signed index in a single Git commit per update. Each batch uses the same compact credential encoding as the blockchain path. Read the [format and concurrency notes](../docs/plans/github-storage.md#encrypted-history-and-concurrency) before changing the codec. The [one-time upgrade](../docs/guide/keyvault-user-guide.md#upgrade-github-storage) runs automatically on first sync, including after a restore. All browsers that use the repository need 0.6.1 or later to continue syncing.

For optional [GitHub OAuth device sign-in](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow), register an OAuth app with device flow enabled. Build with `VITE_GITHUB_CLIENT_ID=YOUR_PUBLIC_CLIENT_ID bun run local:chrome` from this directory. Never put a client secret in an extension. The device flow requests the broad `repo` scope. For single-repository access, use a fine-grained token. Reconnect when access expires.

To test a restore in the same browser, first verify sync and download the vault backup file. **Settings → Log out** erases local Keyvault data, including unsynced edits and saved tokens. Follow the [logout and GitHub restore guide](../README.md#log-out-and-test-a-github-restore). Use **Lock vault** to keep the local copy.

## Automatic sync in blockchain mode

Optional and off by default. Local edits stay in this browser until you choose a destination. **Sync → Set up automatic sync** lets two unlocked panels share pending encrypted edits. The local test uses SQLite. An existing server can use Turso. GitHub pushes and wallet transactions remain manual. See the [setup steps and test with two browser profiles](../README.md#automatic-sync).

## Installation

Install [Bun](https://bun.sh/docs/installation) and Node.js 24 LTS, then install the workspace dependencies from the repository root.

```bash
git clone git@github.com:lousydropout/keyvault.git
cd keyvault
bun install --frozen-lockfile
```

## Testing

### Unit tests and coverage

Run these commands from the repository root.

```bash
bun run test                      # All six workspace suites
bun run test:browser-extension    # Bun unit tests
bun run test:extension-hooks      # Vitest with jsdom
bun run typecheck:extension       # Extension and both test suites
bun run test:coverage:extension   # Run both suites and write reports
```

For one file, run `bun test src/utils/otp.test.ts` from `browser-extension/` or `bun run test:extension-hooks localVault` from `frontend/`.

- Bun measures files loaded by its unit tests. The LCOV report is in `browser-extension/coverage/unit/lcov.info`.
- Vitest measures the mounted components, hooks and storage tests against the full extension source tree, including unvisited files. Open `browser-extension/coverage/hooks/index.html` for line-by-line results. The storage tests use Web Crypto and an in-memory IndexedDB with isolated browser state.

The suites exercise some of the same files and use different denominators. Compare each report with its own previous run. Averaging their percentages would double-count shared code.

### Browser checks

Run these commands from the repository root. The browser test builds the Chrome extension, loads it in a disposable Chromium profile and uses a synthetic HTTPS site. It exercises OTP setup and edits, passkey creation, cancellation, locking, signature verification and deletion without a wallet or live account.

```bash
bunx playwright-core install chromium
bun run test:protection
bun run test:login-fill
bun run test:form-fields
bun run test:authenticators
bun run test:otp-transfer
bun run test:browser-transfer  # Linux, disposable profiles and native hosts
bun run test:passkey-popup
bun run test:browser-import
bun run test:automatic-sync
bun run test:github-vault
node frontend/test/e2e/panel.mjs
```

The panel test seeds synthetic legacy storage, checks in-place encryption and verifies the login editor, search, GitHub settings, sync and message tools at 320, 360 and 480 pixels. Set `PANEL_SCREENSHOTS` to a local directory to save sample previews. The automatic sync test uses two disposable profiles and a temporary SQLite database on loopback port 8787. Stop any local test server before running it. The GitHub test uses a mock API and disposable profiles. The protection test exercises optional passphrases, timed unlock and recovery. The popup test verifies a new key and signature with the panel closed, checks the browser fallback and exercises cancellation. The import test checks preview, masking, cancellation, lock, stale conflicts and preservation of factors. These browser tests accept `KEYVAULT_DIST` to test a specific unpacked Chrome build in a temporary profile.

### Two browsers and a local blockchain

Run these tests one at a time from the repository root. Each starts a temporary Hardhat node on port 8545 and a local wallet site on port 5173. Both use disposable Chromium profiles, synthetic logins and a simulated wallet. Transactions are mined on the test contract.

- `bun run test:wallet-race` delays a chain read while the other browser saves a login. It also publishes two batches containing concurrent edits and deletions to the same logins. Both browsers and a fresh restore must agree. The test checks that unrelated changes survive and only matching revisions leave the pending queue.
- `bun run test:wallet-backups` uses a wallet vault with a simulated private GitHub repository. Three manual GitHub pushes must leave the changes pending without starting a wallet transaction. The second profile decrypts each backup. One explicit blockchain push then confirms the batch in both browsers.
- `bun run test:publication` uses Anvil and a local SQLite cache. It covers competing edits with conflict resolution, restart after broadcast and offline publication.

**Manual wallet conflict behavior.** Last write wins among accepted revisions of each login. A blocked write cannot supersede a confirmed entry on another device. The newest device timestamp wins for the whole login, with later chain entries breaking ties. A newer edit can restore a deleted login or overwrite another field. Other logins in the batch resolve independently. [Refresh before switching devices](../docs/guide/keyvault-user-guide.md#edit-a-wallet-login-on-two-devices).

**Backup frequency.** A manual GitHub backup can repeat pending revisions from earlier backups. Compare recovered logins, since the number of numbered files can differ from the number of blockchain entries. A GitHub-primary vault uses a separate sync workflow and does not publish to a blockchain.

## Development

From `browser-extension/`, run `bun run build-firefox` for `packages/keyvault-firefox.zip` or `bun run build` for an unpacked Chromium/Brave build in `dist/`. Both commands write to `dist/`, so build Chromium last if you need both outputs.

For Chromium, follow the [installation steps](../README.md#start-here) using `dist/`. For an existing installation, follow [upgrading an unpacked extension](../README.md#upgrading-an-unpacked-extension). Test Firefox builds as temporary add-ons in an isolated development profile. The Chrome guide describes the Chromium build.

### XState 5 workflows and tests

The [state machines](src/machines) decide which actions can run, when they can be retried and what must happen before a write. Solid 2 renders the current step. Browser adapters handle permissions, storage, network calls and cryptography. Form values, decrypted records, files and live browser handles stay outside the machines.

- Vault access handles setup, unlock, recovery, session expiry, and logout. A lock interrupts pending setup.
- Passkey connections track the active request. The panel and popup share the approval flow. Canceling a request invalidates its pending result, even if a site reuses the request ID.
- Login and note editors guard preparation, save and delete. Fill checks the tab and field type before releasing a value. Passkey username fill cannot request a password.
- GitHub, S3 and Drive setup require a key download for create or move. Restore requires a validated backup and a checkpoint decision for current vault formats. Importing connection files requires review and a second read before installation.
- Primary sync debounces edits separately from periodic checks. Conflict review pauses automatic sync until all decisions are made. An unsuccessful resolution keeps the choices. A new conflict set clears them.
- Each automatic backup batch runs independently of primary sync. Its destinations settle before scheduled verification. Manual checks, updates and CLI verification have separate confirmation and retry steps.
- Wallet setup distinguishes an empty account from failed discovery. The automatic sync client coalesces overlapping requests. Publishing a message key requires opening a wallet page first.
- Authenticator transfer, QR scanning, contact trust, protection changes and sensitive exports each guard their own review or cancellation steps.
- Browser password imports require a preview and confirmation. A changed vault requires a fresh review.
- Browser transfers enforce separate send and receive sequences. Closing either end stops that session.

Keep passphrases, recovery codes, private keys, storage tokens, and imported passwords out of machine events and context. Run `bun test src/machines/__tests__` from `browser-extension/` for transition tests. These include a simulated clock for timeouts and tests for duplicate, canceled, and out-of-order events. Run `bun run test:extension-hooks` at the repository root for UI integration tests.

### Solid 2 panel lifecycle

The [panel entry point](src/side_panel/index.solid.tsx) runs in Solid 2. The [vault gate](src/side_panel/VaultGate.solid.tsx) handles setup, unlock, recovery, lock and logout. The [passkey popup](src/side_panel/PasskeyPopup.solid.tsx) uses the same gate and approval dialog as the panel. It never loads the dashboard.

After unlock, the [dashboard entry](src/side_panel/dashboard.ts) mounts the [setup and dashboard router](src/side_panel/main.solid.tsx). Locking, logging out or changing protection disposes that root and its subscriptions. The [wallet dashboard](src/side_panel/walletDashboard.solid.tsx) and [cloud dashboard](src/github/Dashboard.solid.tsx) share [panel pages](src/side_panel/pages.solid.tsx), [navigation and tab tracking](src/side_panel/panelState.ts) and [Settings](src/side_panel/settings.solid.tsx). Settings reads the exportable key file on demand after authorization.

The [navigation bar](src/components/header.solid.tsx) uses the dashboard’s current view. Tools and login actions share a [keyboard-accessible menu](src/components/MenuButton.solid.tsx).

[Wallet setup](src/side_panel/walletSetup.solid.tsx) runs before the wallet dashboard mounts. When several networks have entries, Keyvault reads from the selected network with the most entries. It saves the network choice when setup finishes. [Automatic sync](src/components/AutomaticSync.solid.tsx) runs across tab changes while the panel stays open and unlocked. Closing its setup form discards unfinished connection checks. Turning sync off stops polling and retains the previous destination for reconnecting.

[GitHub setup](src/github/Setup.solid.tsx) and [S3 and Google Drive setup](src/storage/CloudSetup.solid.tsx) run in Solid. Changing providers or switching between creation and restore starts a fresh access form. [Session checks](src/components/solidStore.ts) prevent a late response from continuing setup after the form closes or the vault locks. The Chrome release build excludes the optional GitHub device sign-in module.

The [cloud Sync tab](src/github/CloudSync.solid.tsx) owns the forms for reconnecting storage, resolving conflicts, managing additional backups and [checking recovery files](src/storage/BackupChecks.solid.tsx). Closing a login review hides its password again. The [dashboard](src/github/Dashboard.solid.tsx) keeps automatic sync running across tab changes.

The [Settings sections](src/components/SettingsGroup.solid.tsx) for passkeys, icons, browser transfer, backup verification, imports, exports and logout run in Solid. Closing a section disposes its forms and helper connections. The [wallet section](src/side_panel/walletSettings.solid.tsx) queries networks only while open. It displays repository names and URLs without keeping tokens in the list. [Storage subscriptions](src/utils/watchStore.ts) reject stale reads. [Writes](src/utils/writeStore.ts) check the vault session before committing changes.

[Contacts](src/side_panel/ContactBook.solid.tsx), [message keys](src/side_panel/generateKeypair.solid.tsx), [wallet messages](src/side_panel/encryptDecrypt.solid.tsx) and [page messages](src/side_panel/pageMessages.solid.tsx) run in Solid. The [message key subscription](src/side_panel/messageKeys.ts) selects only the current public key. Signing and decryption read the matching private key on demand. Changing the page, selected message, sender or recipient key disposes the [review](src/side_panel/reviewMessages.solid.tsx) and cancels its worker. Changing the wallet, network or key resets the publication workflow.

The [manual upload screen](src/side_panel/sync.solid.tsx) runs in Solid. Refresh status checks enabled chains and GitHub backups together. Each target uses its existing XState 5 workflow. The screen reads only the number of pending changes until you push. A GitHub backup leaves those changes pending for blockchain confirmation. The [saved publication controls](src/components/PublicationRecovery.solid.tsx) check for the original wallet before resuming.

The [Vault list](src/side_panel/credentials.solid.tsx) groups accounts by site. A new active tab or origin resets the list. Updates within the same tab preserve expanded groups. The [login editor](src/side_panel/loginForm.solid.tsx) keeps a draft tied to the revision you opened, including field mappings, authenticator settings and the site icon. Saving checks that revision against the vault.

- Use `.solid.tsx` and `/** @jsxImportSource @solidjs/web */` for Solid views. Vite and Vitest use the same [compiler configuration](solid-plugin.ts). The [build](vite.config.ts) checks all emitted chunks for React dependencies. Some tests still use React adapters to mount Solid views.
- Keep machines independent of the view. [createActorSnapshot](src/components/solidActor.ts) starts an actor on mount and stops it on disposal. Use `createWorkflow` to check the live actor before starting a write. Keep secrets and browser handles outside actor state.
- Use [createOperation](src/components/solidActor.ts) for a single asynchronous action. Recheck session and origin after waiting for browser responses. Key a view by the active tab and origin when navigation should discard its state.
- Run `bun run test:extension-hooks` and `bun run test:browser-extension` from the repository root. After a production Chrome build, run `node frontend/test/e2e/protection.mjs` and `node frontend/test/e2e/passkey-popup.mjs` to check when Chromium loads the dashboard. Run `node frontend/test/e2e/hardhat-contacts.mjs` to exercise manual chain discovery and refresh in a disposable profile.

## Credential storage

Read the [technical paper](../docs/papers/technical-paper.md) for local field protection, GitHub replication and wallet publication. The [mathematics](../docs/papers/mathematics.md) covers key derivation and authentication.

## How Chrome pages and the side panel communicate

**Vault** opens on **This site**. It keeps unrelated site names out of view, including while checking the tab and on pages where Keyvault cannot connect. Choose **All sites** to browse everything. Opening another tab or reloading a page resets the filter and search.

Vault groups logins by saved host. Sites with multiple matching entries show a count. Expand a site to choose an account, then expand the account to copy, view an authenticator, edit or delete. Current-site matches show their account names and a direct **Fill** button for passwords. Each login keeps its own linked sites and fill checks. Search still finds hidden usernames.

If the panel can’t connect, allow Keyvault access to the HTTPS sign-in page. **Refresh page** appears only when Keyvault can verify an eligible HTTPS address. If the browser hides the address, reload the sign-in page from the browser toolbar. Reloading can clear unsaved form entries. Browser settings pages stay quiet and **All sites** remains available.

Use [Additional fields](../docs/guide/keyvault-user-guide.md#map-additional-sign-in-fields) in the login editor to detect controls, pick a field on the page or enter an HTML identifier. Select which extras to add and choose **Test fields** to highlight matches before saving. **Advanced field mappings** holds username and password targets. The [XState machine](src/machines/fieldMapping.machine.ts) handles detection, review, picking and testing without storing credential values. Each encrypted login can store username and password targets, text, masked text, checkboxes and dropdowns. The latest mapping is reusable on the same primary HTTPS origin. Keyvault copies only the setup. Additional values stay with their account and are excluded from plaintext CSV. Mobile preserves them in encrypted transfers.

The Vault tab shows exact HTTPS and explicitly linked origins first, then matching hostnames from most specific to least specific. On `us-east-1.console.aws.amazon.com`, a login for `aws.amazon.com` appears above `amazon.com`. A sibling such as `signin.aws.amazon.com` stays out of **This site**. Matching respects public and private suffix boundaries and requires an exact origin for nonstandard ports. Keyvault shows the destination on the button for hostname matches and keeps the stored website unchanged. A username-only step receives no password. Choose **Fill** again when the password field appears. Keyvault never submits the form.

To use a password on another HTTPS site, open **Vault → All sites → ⋯** on the login and check the address. **Fill on this site** fills once. **Add this site** remembers that exact HTTPS origin for the same login and leaves the page untouched. Remove it in **Edit login → Additional websites**. These entries sync with the encrypted credential and survive encrypted JSON transfers. Plain CSV exports only the primary website. Passkey matching stays separate.

The active tab supplies its origin through an isolated top-frame script. The panel uses the tab ID and origin to decide whether a login matches. **Fill** checks the active site again and the receiving script checks the expected HTTPS origin before writing to fields. Site matching does not require the full tab URL, title or a list of visited pages.

The Chrome service worker routes a single popup request between the original top-level document and a dedicated extension window. It checks the sender, document, active tab in the original window and approval window identity. The panel and popup share request validation, verification, signing and save logic. A fresh popup unlock counts for the current request. With remembered access, requests that require verification still prompt for a passphrase. The wallet bridge checks the configured origin and correlates replies with the pending publication ID. The extension checks chain confirmation separately.

The Chrome service worker enables the side panel and restricts local storage access to trusted extension contexts. Content scripts cannot read the vault directly. See [Chrome release verification](../docs/releases/chrome-0.5.0.md) for the permission inventory and review steps.


### Cloud records and encrypted messages

With a GitHub, S3 or Drive primary, choose **Tools → Secure notes** to store standalone private text. Under **Settings → Site icons** you can hide icons or opt in to saving a cached favicon when creating a login for the active HTTPS site. In **Edit login**, choose **Cache favicon** or **Refresh favicon**, check the preview and select **Update credential**. Expand **Site icon** to choose a matching subdomain’s favicon, upload a PNG or remove the icon. Chromium requests the optional `favicon` permission for browser cache access. Upgrade every device before using either feature. The signed cloud batches accept two additional encrypted tuple types, 4 for notes and 5 for site icons. The icon row stores the exact group key and compressed PNG bytes together. The browser constructs a data URL for display. These records are excluded from the wallet codec and login exports.

**Tools → Page messages** enables visible OpenPGP block detection for one HTTPS origin at a time. Review and verify signed ciphertext inside the panel. See the [guide](../docs/guide/keyvault-user-guide.md#read-an-encrypted-message-on-a-website). From the project root, run `bun run test:contacts` and `bun run test:cloud-storage` for local provider fixtures and messaging tests.
