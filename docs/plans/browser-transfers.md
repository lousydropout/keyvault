# Same-vault transfers through the owner CLI

## Scope

Move one API key, token or password between two unlocked Keyvault panels on the same computer. Both profiles must already have the same vault key. They may have different local passphrases, repositories or browsers. Start with desktop Chrome, Brave and Chromium on Linux. Keep this optional and separate from the coding-agent socket and MCP. No remote service, webpage, clipboard or CLI argument is needed to carry the secret.

## Intended flows

1. **Install once.** Build the owner CLI from trusted source. Run `keyvault-browser install chrome EXTENSION_ID` for Chrome and repeat for Brave or Chromium as needed. Restrict the native host manifest to the specified extension origin. Provide an uninstall command.
2. **Prepare the panels.** In each unlocked profile open **Settings → Browser transfer**. Choose **Send** in one, **Receive** in the other. Grant native messaging on demand. Each panel shows its own temporary ID. Sessions expire after three minutes. Closing the section, locking or navigating away disconnects it.
3. **Route.** Run `keyvault-browser browsers` to see temporary IDs and roles. Run `keyvault-browser send --from SOURCE --to DESTINATION`. Leave it running. An ID is a routing label. Compare the other ID on each panel with the intended browser before approving.
4. **Approve receipt.** The recipient authorizes one incoming secret from that sender. Its extension sends an authenticated readiness message. The sender verifies this before offering any secret. A vault mismatch ends the request.
5. **Choose and send.** In the source panel enter a label and new token, choose the password field of a saved login, or forward a previously received secret. Explicitly approve sending to the displayed recipient. Never include an OTP seed, passkey, note, sync configuration or vault key as part of a login transfer.
6. **Receive.** The destination authenticates the message and saves one encrypted, local-only item under a new ID. It acknowledges success after saving. Show the label and allow explicit copy and deletion inside the destination panel. Never replace existing logins or provider settings, even for duplicate labels. Logging out clears received items. Normal vault sync remains the way to replicate full records.
7. **Cancel and retry.** Either side can decline. Disconnect, expiry, malformed messages and verification failures end the attempt. Start with new IDs to retry. If the connection drops after sending, check the destination before retrying because the receipt may have been lost.

## Boundaries and tests

Use a distinct HKDF purpose for transfer AES-256-GCM keys for both master and legacy vault backups. Each authenticated message binds version, direction, both fresh random session IDs and expiration. Use fresh IVs, strict ordering and one transfer per connection. The relay handles routing metadata, timing, size and opaque encrypted frames. It has no access to vault keys or plaintext. The two panels authenticate possession of the same vault secret. This does not establish the identity of a person or protect a compromised endpoint.

Keep the native host installation and runtime sockets private to the OS user. Never mount them in a coding-agent sandbox. Keep credentials out of process arguments, error output and log files. Test a working transfer across disposable profiles, wrong vaults, reflected or modified frames, replay, timeout, disconnect, denial, lock and duplicate labels. Keep cross-vault sharing, remote devices, general vault queries and agent access outside this first implementation.
