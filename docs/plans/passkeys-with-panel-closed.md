# Passkey approvals with the side panel closed

18 December 2026 · Implemented in the Chrome 0.6.1 source build

## Behavior

In **Settings → Passkeys → Automatic**, **Show passkey requests when the panel is closed** defaults to on. A saved off preference is preserved on upgrade. Manual and Disabled never open the popup. The unlocked panel has priority. With the panel closed, a recent interaction on the active HTTPS page allows a separate extension window to ask for approval. Each request needs an explicit decision. See the [user guide](../guide/keyvault-user-guide.md#use-a-passkey-with-the-panel-closed).

[Chrome's side panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel#programmatically_open_the_side_panel_on_user_interaction) requires a user interaction to open the panel. A site's WebAuthn request can arrive later. [Creating an extension popup window](https://developer.chrome.com/docs/extensions/reference/api/windows#method-create) works independently of that side panel requirement.

## How requests are handled

1. The [isolated top frame](../../browser-extension/public/passkeyBridge.js) checks the local setting through the worker. The popup path requires a visible, focused page, active user activation and a trusted interaction within five seconds. Switching from the panel clears the old interaction. Conditional and silent mediation stay with the browser.
2. The [service worker](../../browser-extension/src/scripts/background.chrome.ts) accepts one pending request. It checks [sender metadata](https://developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender), the active tab in the original focused window and the origin of the specific document. It opens a dedicated approval window with a fixed extension URL, then verifies the responding page’s URL, tab and window. No challenge or account data is included in the URL. A 750 ms throttle limits repeated openings.
3. The [popup](../../browser-extension/src/side_panel/PasskeyPopup.tsx) validates the request against the original origin. It uses the same [vault gate](../../browser-extension/src/side_panel/VaultGate.tsx) and [approval logic](../../browser-extension/src/side_panel/passkeys.tsx) as the panel. A fresh unlock can verify this request. A remembered session alone cannot satisfy required verification. The worker never opens the vault.
4. The approval page rechecks the original document before signing or saving, and the worker checks again before returning the result. Switching tabs in the original window, navigation, lock, abort, closing the popup or a lost connection cancels the request. The timeout is at most two minutes. The popup sends a heartbeat while open because the [worker can stop](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle). There is no persistent replay queue.
5. A new passkey is saved locally. The normal panel handles subsequent sync. The popup does not run the dashboard or initiate publication.

## Verification

Run `bun run test:passkey-popup` from the repository root. To exercise Brave against the same build, run `KEYVAULT_BROWSER=/usr/bin/brave-browser node frontend/test/e2e/passkey-popup.mjs` with the path to your installation.

The [browser test](../../frontend/test/e2e/passkey-popup.mjs) passed in disposable Chromium and Brave profiles against a simulated HTTPS site. It checks panel priority, registration, signature verification, incorrect passphrases, remembered access, denial, native handoff, window close, abort, same-origin navigation, tab changes, lock and disabling the feature. The native handoff uses a stub. Live providers, OS prompts and worker termination during approval still need separate testing.
