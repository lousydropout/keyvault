# KeyVault Browser extension

## Authenticator codes and passkeys

See the [setup, sign-in and backup guide](../README.md#authenticator-codes-and-passkeys) for step-by-step instructions.

- To attach [TOTP](https://www.rfc-editor.org/rfc/rfc6238) or [HOTP](https://www.rfc-editor.org/rfc/rfc4226) to a login, paste a manual key or an `otpauth://` link into **Authenticator** under **Vault → New login** or **Edit login** (the pencil).
- For [WebAuthn](https://www.w3.org/TR/webauthn-3/) registration and sign-in, select **Use passkeys on this tab** in **Vault → This site** before starting the request on the website. This needs browser support for main-world content scripts.

The panel binds each request to the active top-level HTTPS origin, checks the relying party domain against public and private suffixes and requires fresh local passphrase verification. Registration saves the encrypted login before returning the public key. The content scripts relay public WebAuthn inputs and responses. Signing happens in the unlocked extension panel.

## GitHub primary storage

After local setup, choose **Use GitHub** for wallet-free creation and restore. To move the current vault, use **Settings → Move vault to GitHub**. Follow the [repository setup, sync and restore instructions](../README.md#github-vault). If a GitHub tab fails to open, choose **Copy link** or follow the [manual steps](../README.md#if-a-github-tab-does-not-open). Create the private repo on GitHub first, then choose **My private repo is ready**. Select **Only select repositories** and pick just the vault repo. Under **Permissions → Repositories → Add permissions**, search for **Contents**, check it and close the menu. Set **Access** on the Contents row to **Read and write**. Leave the required Metadata permission at **Read-only**. GitHub should show **Repositories 2** and **Account 0**. Leave Administration off. Keep the vault backup JSON outside the repository.

For optional [GitHub OAuth device sign-in](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow), register an OAuth app with device flow enabled. Build with `VITE_GITHUB_CLIENT_ID=YOUR_PUBLIC_CLIENT_ID bun run build` from this directory. Never put a client secret in an extension. The device flow requests the broad `repo` scope. For single-repository access, use a fine-grained token. Reconnect when access expires.

To test a restore in the same browser, first verify sync and download the vault backup file. **Settings → Log out** erases local Keyvault data, including unsynced edits and saved tokens. Follow the [logout and GitHub restore guide](../README.md#log-out-and-test-a-github-restore). Use **Lock vault** to keep the local copy.

## Automatic sync in blockchain mode

Optional and off by default. Local edits stay in this browser until you choose a destination. **Sync → Set up automatic sync** lets two unlocked panels share pending encrypted edits. The local test uses SQLite. An existing server can use Turso. GitHub pushes and wallet transactions remain manual. See the [setup steps and test with two browser profiles](../README.md#automatic-sync).

## Installation

Requirements: I use `bun` and the `package.json` scripts assume you have `bun` installed. If you don't, please check out the [Bun installation page](https://bun.sh/docs/installation) for information on how to install `bun` on your computer.

Next, clone this repo and go into the `browser-extension` directory.

```bash
$ git clone git@github.com:lousydropout/keyvault.git
$ cd keyvault/browser-extension
```

Install the packages required for this project:

```bash
$ bun install
```

Test that your installation ran okay:

```bash
$ bun test
```

## Testing

### Testing authenticators

Run these commands from the repository root. The browser test builds the Chrome extension, loads it in a disposable Chromium profile and uses a synthetic HTTPS site. It exercises OTP setup and edits, passkey creation, cancellation, locking, signature verification and deletion without a wallet or live account.

```bash
bun install --frozen-lockfile
bun run test
bunx playwright-core install chromium
bun run test:authenticators
bun run test:automatic-sync
bun run test:github-vault
node frontend/test/e2e/panel.mjs
```

The panel test seeds synthetic legacy storage, checks in-place encryption and verifies the login editor, search, GitHub settings, sync and message tools at 320, 360 and 480 pixels. Set `PANEL_SCREENSHOTS` to a local directory to save sample previews. The automatic sync test uses two disposable profiles and a temporary SQLite database on loopback port 8787. Stop any local test server before running it. The GitHub test uses a mock API and disposable profiles. All four browser tests accept `KEYVAULT_DIST` to test a specific unpacked Chrome build in a temporary profile.

### Running Tests

```bash
# Run all tests
bun test

# Run with coverage report
bun test --coverage

# Run specific test file
bun test src/utils/credentials.test.ts

# Watch mode
bun test --watch
```

### Coverage

Current coverage: **82.83% lines**, **71.06% functions** (429 tests)

| Category | Coverage | Notes |
|----------|----------|-------|
| Core utilities | 93-100% | `encryption.ts`, `csv.ts`, `utility.ts`, `getHostname.ts` |
| Credentials | 70% | Business logic well-tested; uncovered lines are error logging paths |
| Network functions | 55% | `getEntries.ts` - requires contract mocking; signatures validated |
| UI components | 0-36% | Thin Radix UI wrappers - no business logic to test |

### Testing Philosophy

- **Test real logic, not mocks** - Focus on business logic and edge cases
- **Quality over quantity** - 429 meaningful tests > 600 tests with mock verification
- **Coverage as a guide** - 70% coverage of real logic > 90% coverage including constants

## Development

From `browser-extension/`, run `bun run build-firefox` for `packages/keyvault-firefox.zip` or `bun run build` for an unpacked Chromium/Brave build in `dist/`. Both commands write to `dist/`, so build Chromium last if you need both outputs.

For whatever reason(s), Firefox and Chromium-based browsers (i.e. Brave, Chrome, Chromium) expect different formats for their browser extensions. Firefox expects a `XPI` file for the Mozilla-approved version and a `zip` file otherwise (Developer edition). For Chromium-based browsers, you have to provide the path to the directory containing your extracted files.

## Loading the keyvault extension into Firefox Developer Edition

Note: "Mozilla requires all extensions to be signed by Mozilla in order for them to be installable in Release and Beta versions of Firefox." (see https://wiki.mozilla.org/Add-ons/Extension_Signing.) As far as I know, [Firefox Developer Edition](https://www.mozilla.org/en-US/firefox/developer/) will work. So, at the current time, using `keyvault` will assume you have `Firefox Developer Edition` installed.

First, we need to disable requiring signatures for Add-ons.

1. On Firefox, go to [about:config](about:config),
2. type in `xpinstall.signatures.required` and set it to `false`.

Then, to install the add-on,

1. On Firefox, go to [about:addons](about:addons).
2. To the right of `Manage Your Extensions`, there is a Settings/Gear icon. Click on it.
3. Select `Install Add-on From File...` and select `keyvault/browser-extension/packages/keyvault-firefox.zip`.

## Loading the keyvault extension into a Chromium browser (e.g. Chrome and Brave)

1. Go to [chrome://extensions/](chrome://extensions/)
2. Ensure that `Developer mode` is `enabled`.
3. Click on `Load unpacked` and select the `keyvault/browser-extension/dist/` directory.

For an existing installation, [upgrade the same unpacked folder](../README.md#upgrading-an-unpacked-extension) and use **Reload**. Verify **v0.4.5** in the panel before setting up a passphrase. Keep your recovery code and vault backup separately. A previous build cannot read migrated storage.

## Credential Storage Architecture

GitHub mode uses a signed encrypted revision log and a local checkpoint. See the [GitHub storage design](../docs/plans/github-storage.md). The sections below describe blockchain mode.

### Storage Keys

| Key | Type | Purpose |
|-----|------|---------|
| `encrypteds` | `Encrypted[]` | Credentials synced to blockchain (encrypted entries from chain) |
| `pendingCreds` | `Cred[]` | New credentials added locally, not yet pushed to any chain |
| `credentials` | `Cred[]` | Decrypted credentials for display |

### Credential Lifecycle

```
┌─────────────────────────────────────────────────────────────────────┐
│                        LOCAL (Browser Storage)                       │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│   User adds credential                                              │
│          │                                                          │
│          ▼                                                          │
│   ┌──────────────┐                                                  │
│   │ pendingCreds │  ◄── Plain Cred[] objects (unencrypted)         │
│   └──────────────┘                                                  │
│          │                                                          │
│          │ User clicks "Push" on Sync page                          │
│          ▼                                                          │
│   ┌──────────────────────────────────────────────────┐              │
│   │ Extension encrypts using encryptEntries()        │              │
│   │ (requires cryptoKey from useCryptoKeyManager)    │              │
│   └──────────────────────────────────────────────────┘              │
│          │                                                          │
│          ▼                                                          │
│   ┌──────────────────────────────────────────────────┐              │
│   │ Sends Encrypted[] to frontend dApp via Chrome    │              │
│   │ messaging, dApp submits to blockchain            │              │
│   └──────────────────────────────────────────────────┘              │
│          │                                                          │
│          ▼                                                          │
├─────────────────────────────────────────────────────────────────────┤
│                        BLOCKCHAIN                                    │
│   ┌──────────────────────────────────────────────────┐              │
│   │ Smart Contract stores encrypted entry            │              │
│   │ (Astar, Base, or localhost)                      │              │
│   └──────────────────────────────────────────────────┘              │
├─────────────────────────────────────────────────────────────────────┤
│                        LOCAL (after sync)                            │
│          │                                                          │
│          │ Extension fetches entries from chain                      │
│          ▼                                                          │
│   ┌──────────────┐                                                  │
│   │  encrypteds  │  ◄── Synced entries from blockchain              │
│   └──────────────┘                                                  │
│          │                                                          │
│          │ Decrypted for display                                    │
│          ▼                                                          │
│   ┌──────────────┐                                                  │
│   │ credentials  │  ◄── Merged view: encrypteds + pendingCreds     │
│   └──────────────┘                                                  │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

### Sync Status Calculation

The Sync page determines if a chain is "behind" by comparing:

```
// Pending credentials are bundled into 1 entry when encrypted
pendingEntryCount = pendingCreds.length > 0 ? 1 : 0
localEntryCount = encrypteds.length + pendingEntryCount

maxEntries = max(blockchain entries across all chains, localEntryCount)

For each chain:
  behind = maxEntries - chain.numEntries
  status = behind === 0 ? "up-to-date" : "behind"
```

This ensures:
1. **New local credentials** show chains as "behind" (need to push)
2. **Cross-chain sync** shows chains behind if another chain has more entries
3. **Fully synced** shows "Up to date" only when all chains match local count

### Push Flow

When user clicks "Push":
1. Calculate `deltaFromEncrypteds` = existing encrypted entries the chain is missing
2. If `pendingCreds.length > 0` and `cryptoKey` exists:
   - Encrypt all pending credentials into one entry: `encryptEntries(cryptoKey, pendingCreds)`
   - Add to delta
3. Send combined delta to frontend dApp via Chrome messaging

### Key Files

| File | Responsibility |
|------|----------------|
| `side_panel/sync.tsx` | Passes `encrypteds`, `pendingCreds`, and `cryptoKey` to MultiChainSync |
| `components/MultiChainSync.tsx` | Encrypts `pendingCreds` on push, calculates sync status |
| `machines/multiChainSync.machine.ts` | XState machine for sync status discovery and push |
| `side_panel/addCred.tsx` | Adds new credentials to `pendingCreds` |
| `side_panel/main.tsx` | Provides `cryptoKey` to Sync page |
| `utils/credentials.ts` | `encryptEntries()` - encrypts Cred[] into Encrypted |

## Process for transmitting data from React app to chrome extension side panel

### Process Overview

1. **React App Sends Data**: The React app sends data (e.g., ciphertext) to the extension's content script using `window.postMessage`. This is triggered by a user action, such as clicking a submit button.

   ```jsx
   // Inside the React app
   const sendData = (ciphertext) => {
     window.postMessage(
       { type: "FROM_PAGE", ciphertext },
       window.location.origin
     );
   };
   ```

2. **Content Script Receives Data**: The extension's content script listens for messages from the page. Upon receiving a message, it verifies the origin to ensure security, then sends the data to the background script or directly updates `chrome.storage.local`, depending on your architecture.

   ```javascript
   // Inside the content script
   window.addEventListener("message", (event) => {
     if (
       event.origin === window.location.origin &&
       event.data.type === "FROM_PAGE"
     ) {
       chrome.runtime.sendMessage({ ciphertext: event.data.ciphertext });
     }
   });
   ```

3. **Background Script / Storage Update**: The background script listens for messages from the content script and updates `chrome.storage.local` with the received data. Alternatively, the content script might update the storage directly.

   ```javascript
   // Inside the background script or content script
   chrome.runtime.onMessage.addListener((message) => {
     if (message.ciphertext) {
       chrome.storage.local.set({ ciphertext: message.ciphertext });
     }
   });
   ```

### Custom Hook for Side Panel

The `useBrowserStore` custom hook abstracts interactions with `browser.storage.local` (using webextension-polyfill), enabling components (like those in the side panel) to easily get and set stored values. It also listens for changes in storage to update the component state in real time.

- **Hook Definition**: The hook uses `useState` to manage local state, `useEffect` to fetch the initial value from storage, another `useEffect` to listen for storage changes, and a final `useEffect` to update storage when the state changes.

  ```typescript
  function useBrowserStore<T>(key: string, defaultValue: T, persist: boolean = false) {
    const [value, setValue] = useState<T>(defaultValue);

    // Fetch initial value from storage
    // Listen for storage changes  
    // Update storage when the state changes

    return [value, setValue, hasLoaded];
  }
  ```

- **Real-Time Updates**: Includes logic to listen for changes in `browser.storage.local` or `browser.storage.session` using `browser.storage.onChanged.addListener`, ensuring that the component state reflects the latest stored values.
- **Persistence Options**: Supports both session storage (default) and local storage via the `persist` parameter.

### Graceful Error Handling with Promises

When sending messages within the extension (e.g., from content script to background script or from the React app through a direct `chrome.runtime.sendMessage` call), use promise-based error handling to gracefully handle situations where the receiving end isn't available.

```javascript
chrome.runtime.sendMessage({ ciphertext }).catch((error) => {
  console.log(
    "Receiving end does not exist, message will be processed when available."
  );
});
```

### Putting It All Together

- The React app sends user input to the content script.
- The content script forwards this input to the background script or directly to storage.
- The side panel uses the `useBrowserStore` hook to automatically fetch and display the stored data. The hook also ensures the side panel's state stays updated with any changes in storage, offering a reactive UI without manual refreshes.
- Error handling mechanisms are in place to ensure the extension behaves gracefully, even when parts of it are not active or available.

This process outlines a robust method for data transmission in a Chrome extension, leveraging modern React practices and Chrome's extension capabilities to create a seamless user experience.
