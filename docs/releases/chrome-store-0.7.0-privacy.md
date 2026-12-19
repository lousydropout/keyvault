# Chrome Web Store materials for Keyvault 0.7.0

Draft for the [existing Store item](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo) and [Chrome manifest](../../browser-extension/manifests/manifest.chrome.json). **Hold submission.** The signed `f09d390` package predates the keyboard fixes and numbered backup cards shown in screenshot 03. Use the [review record](../reviews/0.7.0-docs-final.md) to compare the next verified package with these materials. Complete the [remaining checks](../reviews/0.7.0-docs-final.md#remaining-checks) before submission. No dashboard changes or certifications have been made.

## Listing

- **Name** — Keyvault Password Manager
- **Manifest summary** — Manage passwords, codes and passkeys. Sync your encrypted vault with GitHub, S3-compatible storage or a blockchain.
- **Category** — Privacy & Security
- **Listing copy** — [Long description](chrome-store-0.7.0.txt) · [Release notes](chrome-0.7.0-notes.md)
- **Website** — [Keyvault](https://www.blockchainkeyvault.com) redirects to [/home](https://www.blockchainkeyvault.com/home).
- **Support URL** — Retain [GitHub Issues](https://github.com/lousydropout/keyvault/issues). It is public. Ask for fictional examples only. Keep credentials, codes, vault files and unreviewed logs out of reports.
- **Help** — [0.7.0 browser guide](https://github.com/lousydropout/keyvault/blob/main/docs/guide/keyvault-user-guide.md) · [0.5.0 guide](https://github.com/lousydropout/keyvault/blob/v0.5.0/docs/guide/keyvault-user-guide.md)
- **Privacy policy** — [Public policy URL](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md) · [Candidate text](../../PRIVACY.md)
- **Images** — Use [01–05 in numeric order](chrome-store-0.7.0/), the 440 × 280 small tile and the 1400 × 560 marquee. The package contains `icons/icon128.png`. [Chrome image guidance](https://developer.chrome.com/docs/webstore/images).

## Package and upgrade

Use the existing item `mgdcnfdccekpbegddnhalbibogjohfoo`. The project uses [Verified CRX Uploads](https://developer.chrome.com/docs/webstore/update#protect-package-updates). After release approval, **Package → Upload New Package** takes the verified `keyvault-chrome-0.7.0.crx` signed with the registered upload key. Compare all runtime files with the approved ZIP. Keep the ZIP for unpacked testing. The local signing ID and path-based unpacked IDs do not identify the Store installation.

Check the package version and permission changes before submitting. Relative to the 0.5.0 ZIP, `activeTab` and `scripting` are new requirements. `favicon` and HTTPS host grants are new optional requests. The three HTTPS script matches already existed. Chrome [updates installed Store copies automatically](https://developer.chrome.com/docs/extensions/develop/concepts/extensions-update-lifecycle). Review any prompt Chrome shows. Verify actual Store delivery and [upgrade in the original profile](../../README.md#updating-a-web-store-installation) when available.

## Single purpose

Keyvault manages sign-in credentials. Users save, fill, sync and recover passwords, one-time codes and software passkeys in an encrypted vault using storage they choose.

## Permission justifications

### storage

Keep encrypted records, protected keys, connection settings, pending edits and preferences in the browser profile. Session storage supports unlock until browser restart or screen lock. Local storage access is restricted to trusted extension contexts.

### sidePanel

Display the vault beside the active page so the user can select a login, inspect the destination, approve a passkey request and manage sync and recovery.

### activeTab

A toolbar invocation can grant temporary access to the current tab. Keyvault checks its HTTPS address for site matching and reconnects to an open page after an extension reload. With permission, a local favicon lookup can use the current path without query or fragment.

### scripting

Check the current origin in the isolated top frame when site access is restricted. Recheck access for passkey popups through approval and delivery, even when a script remains on an open tab after revocation. Reconnect the bundled fill script if it is missing and Chrome allows access. These checks send no credential values.

### idle (optional)

When the user chooses **On screen lock or browser restart**, end remembered access on Chrome’s locked signal. Keyvault ignores ordinary active and idle signals and does not store an activity history.

### favicon (optional)

Use Chrome’s local cache to retrieve an icon on request or when saving a new login for the active site after opt-in. Cloud vaults sync the image and site mapping in encrypted form. The extension does not call a third-party icon service.

### Host permissions and site access

Required `https://api.github.com/*` access lets Keyvault authenticate a token, check a repository, optionally create one and transfer encrypted vault history. Optional `https://*/*` access lets users grant a specific S3 endpoint during setup or reconnection. Separately, bundled scripts run in the top frame of permitted HTTPS sites to match the active origin, inspect sign-in fields, fill selected credentials, handle WebAuthn requests and relay encrypted publication data on the configured wallet site. Users can restrict site access. Disconnecting a provider can leave browser grants in place. Wallet mode also queries Astar and Base providers and can exchange signed requests and encrypted edits with an optional HTTPS sync server.

### Remote code

**No.** The extension bundles its executable code. Provider and network replies are data. The wallet website runs separately. No native messaging or Google identity permission is declared. Camera and screen sharing for QR capture use browser prompts.

## Data usage

Draft selections include local handling. Review them against the actual [privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [user data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) and [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use) before submission.

| Category | Proposed selection | Purpose and limits |
| --- | --- | --- |
| Personally identifiable information | Yes | Usernames, emails, provider identities and wallet identifiers support account matching and storage access. Cloud history can include encrypted notes and retained contact details. |
| Authentication information | Yes | Passwords, local passphrases and recovery codes, vault keys, OTP secrets, passkey material, tokens and storage credentials. The selected site can read filled values and receives approved WebAuthn responses. GitHub receives a token. S3 receives signed requests, the access key ID and any session token. Vault records sync encrypted. A key download is unencrypted. |
| Financial and payment information | Yes | Optional wallet addresses, network and transaction identifiers and fees. Approved publication is public and may be permanent. |
| Web history | Yes | The active origin is used locally. Users save login addresses and additional origins. Optional icon capture may use the page path locally. No browsing log or history API. |
| Website content | Yes | Sign-in form metadata, selected field mappings, WebAuthn requests, site icons and user-selected QR images or capture frames. Screens and camera frames are decoded locally. |
| User activity | Yes | Panel input resets the default timer. Recent interaction time gates passkey popups. A user-initiated field picker tracks a selection. Optional lock detection ends remembered access. No keystroke log or analytics. |
| Location | Yes, conservatively | Services contacted over the network can receive the user’s IP address. No geolocation API, GPS or location inference feature. Confirm the dashboard definition and operator logging before filing. |
| Personal communications | Proposed No for 0.7.0 only | No message composition, decryption or scanning. Sync and recovery preserve earlier encrypted keys and contacts. Notes accept free text. Confirm the treatment of preserved data with the publisher before changing the existing declaration. |
| Health information | No | No health feature or intentional collection of health information. Users control their own note content. |

## Publisher checks before certification

The public 0.5.0 item declares seven categories, including personal communications for its wallet message tool. Keep the 0.5.0 disclosure accurate while that version is served. The draft above also flags IP addresses under Location. The [public links](../reviews/0.7.0-docs-final.md#signed-out-links) passed signed-out checks on `e0fdb58`. After the updated materials reach public main, confirm the numbered backup cards on page 7 of the browser guide and in screenshot 03.

In the dashboard, compare the item ID, Verified CRX Uploads setting, listing preview, support link and policy URL with this worksheet. Review the permission fields and data categories against the package selected for submission. Confirm how the dashboard treats IP addresses, retained encrypted records and free-text notes. Check service operators, retention, subprocessors, IP logging and transfers against the policy. Confirm that data use is limited to the stated features, with no sale, unrelated transfer, advertising use or credit decisions. Only the publisher can certify these practices. Recheck the manifest, copy and screenshots if the package changes.

## Reviewer walkthrough

1. Use a disposable browser profile and fictional records. Open the toolbar action. Keep **Passphrase** selected and enter at least 15 characters twice. Choose **Show recovery code**, save it privately, then choose **Hide recovery code**. Check **I saved my recovery code** and select **Encrypt local vault**.
2. For a wallet demonstration, enter a public test wallet address you control with no previous entries under **Blockchain**. Select **Confirm → Continue**. This queries network providers. Only if **No account was detected** appears after successful discovery, choose **Generate new vault key → Download vault backup → Done with setup**. No funds, signing or publication are required. Stop if discovery fails.
3. On a controlled HTTPS form, use **Vault → New login**, verify the address, enter a test username and password and choose **Add credential**. Verify **This site**, **Fill** and **All sites**. On a compatible WebAuthn test page, start registration, check the origin and choose **Deny**. Then select **Lock vault** and check that the panel requires your passphrase.
4. For cloud tests, create a new vault in a fresh profile with a dedicated private [GitHub repository](../guide/keyvault-user-guide.md#connect-a-private-repository) or [S3 bucket](../guide/keyvault-user-guide.md#use-s3). Choose **Download vault backup** during setup and keep this unencrypted key separate from the records. Sync a fictional entry, then select **Sync → Restore on another device → Download checkpoint**. In another profile, [restore](../guide/keyvault-user-guide.md#restore-access) with the key, that destination’s checkpoint and independent provider access. Compare the recovered login. Never send personal vault data, keys, tokens or codes to reviewers.
