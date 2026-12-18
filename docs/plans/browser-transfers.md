# Same-vault transfers through the owner CLI

## Scope

Move a selection of cloud connections or one API key, token or password between two unlocked Keyvault panels on the same computer. Both profiles must already have the same vault key. They may have different local passphrases, repositories or browsers. Start with desktop Chrome, Brave and Chromium on Linux. Keep this optional and separate from the coding-agent socket and MCP. No remote service, webpage, clipboard or CLI argument is needed to carry the secret.

## Intended flows

1. **Install once.** Build the owner CLI from trusted source. Run `keyvault-browser install chrome EXTENSION_ID` for Chrome and repeat for Brave or Chromium as needed. Restrict the native host manifest to the specified extension origin. Provide an uninstall command.
2. **Prepare the panels.** In each unlocked profile open **Settings → Browser transfer**. Choose **Send** in one, **Receive** in the other. Grant native messaging on demand. Each panel shows its own temporary ID. Sessions expire after three minutes. Closing the section, locking or navigating away disconnects it.
3. **Route.** Run `keyvault-browser browsers` to see temporary IDs and roles. Run `keyvault-browser send --from SOURCE --to DESTINATION`. Leave it running. An ID is a routing label. Compare the other ID on each panel with the intended browser before approving.
4. **Approve receipt.** The recipient authorizes one incoming transfer from that sender. Its extension sends an authenticated readiness message. The sender verifies this before offering any secret. A vault mismatch ends the request.
5. **Choose and send.** For a secret, enter a label and new token, choose the password field of a saved login, or forward a previously received secret. Explicitly approve sending to the displayed recipient. Never include an OTP seed, passkey, note, sync configuration or vault key as part of a login transfer.
6. **Receive.** For a secret, the destination authenticates the message and saves one encrypted, local-only item under a new ID. It acknowledges success after saving. Show the label and allow explicit copy and deletion inside the destination panel. Never replace existing logins or provider settings, even for duplicate labels. Logging out clears received items. Normal vault sync remains the way to replicate full records.
7. **Cancel and retry.** Either side can decline. Disconnect, expiry, malformed messages and verification failures end the attempt. Start with new IDs to retry. If the connection drops after sending, check the destination before retrying because the receipt may have been lost.

## Cloud connections

Choose one configured destination or **All sync connections**. The encrypted payload includes provider access, role, destination and a verified history checkpoint for each. The receiver saves a pending draft separately from the secret inbox. A receipt confirms storage only. The user reviews destinations and requests verification before provider access. A backup alone leaves the primary unchanged. Replacing the primary requires separate approval. Existing unrelated backups stay connected.

For another device the source can export all connections under the same transfer key with a fresh random IV and distinct authenticated context `keyvault-connections-v1`. The file has no session deadline. It can be reused by anyone with the matching vault key. A clean profile needs the separate key file, while an existing cloud profile uses its unlocked key. Neither route transfers browser protection or wallet settings.

Verify the destination identity, remote history and transferred checkpoint for every connection. Require an existing local history to be a verified prefix of the proposed primary, and each backup history to be a prefix of that primary. Rebuild verification caches from remote data. Recheck local state under writer locks before saving all changes in one local write. No setup operation creates or writes to a remote destination. Subsequent normal sync can publish changes.

## Boundaries and tests

Use a distinct HKDF purpose for transfer AES-256-GCM keys for both master and legacy vault backups. Each authenticated message binds version, direction, both fresh random session IDs and expiration. Use fresh IVs, strict ordering and one transfer per connection. The relay handles routing metadata, timing, size and opaque encrypted frames. It has no access to vault keys or plaintext. The two panels authenticate possession of the same vault secret. This does not establish the identity of a person or protect a compromised endpoint.

Keep the native host installation and runtime sockets private to the OS user. Never mount them in a coding-agent sandbox. Keep credentials out of process arguments, error output and log files. Test a working transfer across disposable profiles, wrong vaults, reflected or modified frames, replay, timeout, disconnect, denial, lock and duplicate labels. Keep cross-vault sharing, remote pairing, general vault queries and agent access outside this first implementation.
