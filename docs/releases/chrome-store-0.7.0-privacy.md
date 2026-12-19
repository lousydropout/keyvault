# Chrome Web Store materials for Keyvault 0.7.0

Draft fields for existing item `mgdcnfdccekpbegddnhalbibogjohfoo` and the [Chrome manifest](../../browser-extension/manifests/manifest.chrome.json). The synthetic captures from `a7f7194` still represent these screens after the `f9aafa5` interface changes. The manifest permissions and data disclosures are unchanged. [Recheck the integrated build and images](../reviews/0.7.0-documentation.md#before-submission) before use. No dashboard changes or certifications have been made.

## Listing

- **Name** — Keyvault Password Manager
- **Manifest summary** — Manage passwords, codes and passkeys. Sync your encrypted vault with GitHub, S3-compatible storage or a blockchain.
- **Category** — Privacy & Security
- **Listing copy** — [Long description](chrome-store-0.7.0.txt) · [Release notes](chrome-0.7.0-notes.md)
- **Support** — [Browser guide](https://github.com/lousydropout/keyvault/blob/main/docs/guide/keyvault-user-guide.md)
- **Privacy policy** — [Public policy URL](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md) · [Candidate text](../../PRIVACY.md)
- **Images** — Use [01–05 in numeric order](chrome-store-0.7.0/), the 440 × 280 small tile and the 1400 × 560 marquee. The package contains `icons/icon128.png`. [Chrome image guidance](https://developer.chrome.com/docs/webstore/images).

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

Required https://api.github.com/* access lets Keyvault authenticate a token, check a repository, optionally create one and transfer encrypted vault history. Optional https://*/* access supports user-selected S3 hosts. Separately, bundled scripts run in the top frame of permitted HTTPS sites to match the active origin, inspect sign-in fields, fill selected credentials, handle WebAuthn requests and relay encrypted publication data on the configured wallet site. Users can restrict site access. Wallet mode also queries Astar and Base providers and can exchange signed requests and encrypted edits with an optional HTTPS sync server.

### Remote code

**No.** The extension bundles its executable code. Provider and network replies are data. The wallet website runs separately. No native messaging or Google identity permission is declared. Camera and screen sharing for QR capture use browser prompts.

## Data usage

Draft selections include local handling. Review them against the actual [privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [user data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) and [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use) before submission.

| Category | Proposed selection | Purpose and limits |
| --- | --- | --- |
| Personally identifiable information | Yes | Usernames, emails, provider identities and wallet identifiers support account matching and storage access. |
| Authentication information | Yes | Passwords, local passphrases and recovery codes, vault keys, OTP secrets, passkey material, tokens and storage credentials. The selected website receives filled values or public WebAuthn responses. Storage receives encrypted records and the authorization needed by each service. |
| Financial and payment information | Yes | Optional wallet addresses, network and transaction identifiers and fees. Approved publication is public and may be permanent. |
| Web history | Yes | The active origin is used locally. Users save login addresses and additional origins. Optional icon capture may use the page path locally. No browsing log or history API. |
| Website content | Yes | Sign-in form metadata, selected field mappings, WebAuthn requests, site icons and user-selected QR images or capture frames. Screens and camera frames are decoded locally. |
| User activity | Yes | Panel input resets the default timer. Recent interaction time gates passkey popups. A user-initiated field picker tracks a selection. Optional lock detection ends remembered access. No keystroke log or analytics. |
| Location | Yes, conservatively | Services contacted over the network can receive the user’s IP address. No geolocation API, GPS or location inference feature. Confirm the dashboard definition and operator logging before filing. |
| Personal communications | No dedicated communications handling in 0.7.0 | No messaging, contact editor or message scanner. Sync preserves older encrypted key and contact records. Users can enter arbitrary notes. Revisit if the form treats preserved records or stored notes as communications. |
| Health information | No | No health feature or intentional collection of health information. Users control their own note content. |

## Publisher checks before certification

Confirm the public policy and help links show this release while signed out. Check actual service operators, retention, subprocessors, IP logging and transfers against the policy and current dashboard definitions. Confirm that data use is limited to the stated features, with no sale, unrelated transfer, advertising use or credit decisions. Only the publisher can certify these practices. Do not reuse a prior no-data declaration. Recheck the manifest, copy and screenshots if the package changes.

## Reviewer walkthrough

1. Use a disposable browser profile and fictional records. Open the toolbar action. Choose **Passphrase**, enter at least 15 characters twice, privately record the recovery code, acknowledge it and select **Encrypt local vault**.
2. For a local login demonstration, enter a public test wallet address you control with no previous entries. Select **Confirm → Continue**. This queries network providers. After successful discovery, choose **Generate new vault key → Download vault backup → Done with setup**. No funds, signing or publication are required. Stop if discovery fails.
3. On a controlled HTTPS form, use **Vault → New login**, verify the address, enter a test username and password and choose **Add credential**. Verify **This site**, **Fill**, **All sites** and **Lock vault**. On a compatible WebAuthn test page, start registration, check the origin and choose **Deny**.
4. For cloud tests, use a fresh profile and a dedicated private [GitHub repository](../guide/keyvault-user-guide.md#connect-a-private-repository) or [S3 bucket](../guide/keyvault-user-guide.md#use-s3). Save the vault key, sync a fictional entry and download a checkpoint. [Restore](../guide/keyvault-user-guide.md#restore-access) in another profile and compare the login. Never send personal vault data, keys, tokens or codes to reviewers.
