# Keyvault Password Manager privacy policy

Chrome extension · Updated December 18, 2026

## Which version do you use?

Check **Manage extensions → Keyvault → Details** in Chrome. The [Chrome Web Store release (0.2.0)](https://www.blockchainkeyvault.com/docs) uses wallet storage. The **0.5.0 preview** adds GitHub as a primary vault, local protection options, authenticator codes and passkeys.

### Chrome Web Store 0.2.0

The extension keeps your wallet address, vault key and pending changes in browser storage. This version does not require a local passphrase. Someone with access to the profile may be able to read your logins. The extension uses tab information to match the current site and can run its fill script on permitted pages, including HTTP pages. When you fill a login, the page can read the values.

The extension queries blockchain providers with your public address and communicates with the wallet site for publication. Published encrypted entries, addresses and transaction details are public and may be permanent. Network services receive connection information such as your IP address. The message tool looks up public keys and handles message text on your device. Removing the extension clears its local copy but leaves downloads, clipboard contents and public records in place. [Back up the key and encrypted logins](https://www.blockchainkeyvault.com/docs#files) before removing the extension.

## Chrome extension 0.5.0 preview

The following sections describe the preview build.

Keyvault helps you store, fill, sync and recover sign-in credentials. You choose where your encrypted vault goes. You can use a private GitHub repository without a wallet. Blockchain storage and a separate sync server are optional.

## What stays in your browser

Chrome gives Keyvault its own [extension storage area](https://developer.chrome.com/docs/extensions/reference/api/storage). Keyvault restricts local storage access to trusted Chrome extension contexts and encrypts saved credentials separately. While unlocked, the panel can read decrypted records. Access to the browser profile can grant access to the vault, especially with remembered unlock or no passphrase. [Read how a login moves through the extension](docs/papers/technical-paper.md#from-the-side-panel-to-a-sign-in-form).

**Local browser transfer in the Linux development build.** Choosing Send or Receive under Browser transfer requests the optional native messaging permission to connect to a separately installed local helper. Both unlocked profiles use the same vault key to derive a separate transfer key. The helper sees temporary identifiers, roles, expiry, message sizes, timing and encrypted messages. It receives neither the secret nor its label in plaintext. The transfer feature makes no network requests. Received items stay encrypted in the destination profile, outside sync and credential exports. Copying puts the secret on the system clipboard. Deleting the item or logging out removes the local record. Closing the transfer section disconnects the helper.

**OpenPGP contacts in the development build.** Keyvault encrypts contact labels, public certificates, fingerprints and trust decisions locally. GitHub, S3 and Drive vaults sync these records encrypted. Wallet contacts stay local. Your own message keypair is part of vault sync. Publishing your public key on a chain reveals the certificate and its alias. Contact searches and message processing run locally. The extension does not save a chat history. Copying text places it on the system clipboard. The service you paste it into receives what you paste.

**Secure notes and icons in cloud vaults.** Titles, note text, custom PNGs and their site associations are encrypted with the local vault and sent encrypted to the selected cloud primary and backup destinations. A thumbnail comes from a PNG you select or from Chromium’s favicon cache with optional `favicon` permission. Keyvault looks up the HTTPS site when you choose a favicon or, if you enable automatic capture, when you save a new login for the active site. A local cache lookup may include the active page path if the browser grants access. Keyvault excludes query strings and fragments from this lookup and never sends a request to a website or an icon service to retrieve icons. You can hide icons and turn off automatic capture in **Settings → Site icons**. Changes can reveal timing and approximate sizes. Prior encrypted records can remain after deletion.

**Optional page detection in the Chrome development build.** For each HTTPS origin you enable, Keyvault checks visible top-frame text locally while Vault or Page messages is open and unlocked. The initial check reports a count, scan status and temporary revision identifier to the extension. Only after you choose a message and sender and request verification does the selected ciphertext enter the panel. Decrypted text stays in the panel. Keyvault saves the enabled addresses encrypted in this browser and keeps no message history. Disable detection in Tools → Page messages.

- **Browser password import (0.6.1 source build).** Keyvault reads the CSV you select locally. The preview stays in memory. Confirming adds your selections to the encrypted vault and normal sync. Cancel, lock or leave the wizard to discard the preview. The original CSV remains in plaintext on disk until you delete it.
- **Authenticator transfer (updated source build).** You can choose a QR image or allow a camera or screen capture. Keyvault decodes images and video frames in memory without audio. It does not upload or save the images. Live capture stops after one QR, cancellation, leaving the scanner or 45 seconds. Saved account labels and authenticator secrets follow normal encrypted storage and sync. The authenticator-only export is encrypted with your vault key. A displayed setup QR exposes the reusable secret to anyone who can see it.
- **Vault data.** Keyvault processes the websites, usernames, email addresses, passwords, notes, authenticator keys, counters, passkeys and files you enter, generate or import. It encrypts saved credentials, vault keys, sync tokens and pending edits in Chrome extension storage. It decrypts them locally while the panel or a passkey approval window is unlocked. Public wallet addresses, network preferences, setup progress and counts can be stored outside that encrypted data.
- **Local protection.** By default a passphrase and recovery code protect the local encryption key. Keyvault stores wrapped copies of the key. It does not send your passphrase, recovery code or private vault backup to a storage provider. Removing passphrase protection invalidates the local recovery code.
- **Remembered access.** The browser restart and screen-lock settings keep a key in Chrome session memory. Hourly, daily, weekly and 30-day settings store a non-exportable key and unlock time in extension IndexedDB. Keyvault enforces the deadline and deletes the key on the next expiry check, which may be when the panel reopens. **No passphrase** stores a key there without an expiry. Anyone with access to this browser profile can open a remembered vault while the key is valid.
- **Site matching.** Keyvault loads scripts in the top frame of permitted HTTPS pages. The panel asks the active page for its origin (scheme, host and port) while you work with logins or use automatic passkey prompts. In the development build, clicking the Chrome toolbar icon can grant temporary access to that tab. If the fill script is missing, Keyvault checks the tab URL locally and can reinstall its bundled script in the top frame of the HTTPS page. It retains only the active origin for matching. It uses that locally to match logins and suggest a website for a new entry. It does not build a browsing history or send a list of visited pages to a server. Websites you save are part of your encrypted vault.
- **Activity.** With the default setting, keyboard and pointer events inside the panel reset a five-minute timer. Only **On screen lock or browser restart** asks for Chrome’s optional `idle` permission. Keyvault uses Chrome’s lock signal to end remembered access, ignores ordinary idle and active signals and does not log or transmit them. Keyvault does not record keystrokes or track clicks across websites. It includes no advertising or analytics service.

## What you share with a website

**Additional fields (development build).** When you request detection or pick a control, Keyvault inspects visible field metadata such as HTML identifiers, labels, placeholders and autocomplete hints. It does not import values you have typed on the page. The picker temporarily listens for pointer movement, a selection or Escape and times out after 30 seconds. Saved mappings and extra values follow normal encrypted login storage, sync and encrypted export. A new login can reuse field settings on the same HTTPS origin with empty values. Plain CSV omits these fields. Fill sends the selected extra values only to matching controls on the saved primary HTTPS origin. The page can read filled values, including masked text.

**Fill** finds sign-in fields and puts the chosen username and password into the matching HTTPS page. The site and scripts running on it can read those fields. Verify the address before filling. Keyvault does not submit the form. In the development build, a login saved for a base domain can also be filled on its HTTPS subdomains. A saved subdomain stays restricted to that host. The destination appears on the button for hostname matches. The login menu also lets you fill a different HTTPS site once or save that exact address as an additional website for the same login. A one-time fill saves no new website. An added address syncs inside the encrypted login and is included in encrypted JSON backups. Each fill requires a click. On username-only steps the extension sends only the username. Fill skips plain-text password targets, password creation fields and ambiguous password choices. A site still controls its own form and can read any information you fill.

**Passkeys.** The unlocked panel handles supported WebAuthn requests from the active HTTPS tab in Automatic mode. In Manual mode and 0.5.0, **Use passkeys on this tab** connects Keyvault to that page. Disabled leaves requests to the browser. Keyvault checks the site, account, credential IDs and challenge. After you confirm, the site receives registration data including the public key, or a signed sign-in response. The site does not receive the passkey private key. Software passkeys and authenticator secrets travel inside your encrypted vault if you sync or export it.

**Passkey approval window (0.6.1 Chrome source build).** Automatic mode includes a separate approval window by default. To disable it, turn off **Show passkey requests when the panel is closed** under **Settings → Passkeys**. On top-level HTTPS pages the extension checks its local popup setting through its service worker. Chrome supplies the sender’s origin and tab information. While the popup feature is enabled, the page’s isolated script keeps the time of the most recent trusted key, pointer or touch interaction in memory to restrict popups to recent actions. It records no typed text or pointer coordinates. The worker checks the original tab and document and routes the pending request in memory to the approval window. It does not send this activity to a server. The popup uses the same local vault protection and requires you to approve each request.

**Copy** writes the selected information to your system clipboard. Other apps and clipboard history may retain it. Downloads and clipboard contents are outside the extension’s control.

## Where data goes when you connect storage

Network services receive connection information such as your IP address, request times and transfer sizes. Their operators may keep access logs under their own retention policies. Opening external links also connects your browser to the linked site.

### S3 and Google Drive in the development build

When you connect one of these providers, Keyvault requests access to its HTTPS host. The extension declares optional HTTPS host access because users can supply their own S3 endpoint. It requests the selected host during setup or reconnection. The browser may retain granted permissions after logout.

The extension protects connection details in the local vault. It uploads encrypted history and an encrypted file list directly to the chosen provider. It checks for updates after edits and every minute while the panel is open and unlocked. Providers can see storage identifiers, object names, sizes, access patterns and timing. Earlier revisions, unused uploads and deleted records can remain in storage. Moving changes this profile’s primary destination and leaves the previous copy in place.

Under **Sync → Additional backups**, you can also opt in to sending a copy of the verified encrypted history to S3, Drive or both. This browser sends changes after primary sync and when you request a backup. Each provider sees its own uploads and metadata. Backup settings, access credentials and status stay in the protected browser profile. Removing a destination stops future backups from this profile and forgets its saved access. Existing remote copies remain.

- **S3-compatible service.** The endpoint receives a signed request with the access key ID, bucket path, time, signature and temporary session token when applicable. The secret access key is used locally for signing. Setup writes a small compatibility test object. Use a trusted host and private bucket.
- **Google Drive.** The extension uses the Drive app data scope. It sends an OAuth bearer token to Google, reads the account permission ID to check the connected account, and lists, reads and creates files in hidden app storage. A stable vault-derived name and revision numbers identify manifests. Chrome manages authorization when built with Google sign-in. A manually supplied token is protected with the local vault. See [Google’s privacy policy](https://policies.google.com/privacy).

Disconnecting removes the saved connection credentials from Keyvault. Revoke access separately with the provider. Log out to clear local vault data. To remove remote copies, manage bucket versions or Drive’s hidden app data with the provider after verifying an independent backup.

### Private GitHub repository

GitHub receives your access token over HTTPS to authenticate API requests, read your account name, check the repository and read or write vault files. Creating a repository shares its name and settings with GitHub. A separate one-time creation token, if used, is discarded after creation. Use a fine-grained sync token limited to the vault repository.

Primary GitHub sync writes a signed, encrypted revision history to your private repository. The 0.6.1 source build uses a signed index and encrypted batches. File names reveal batch numbers and grouped ranges. Earlier files and deleted credentials can remain encrypted in Git history. Keyvault checks for updates after edits and every minute while the panel is open and unlocked. GitHub and people with repository access can see the account, repository, branch, file and commit metadata, timing, sizes and encrypted data. In blockchain mode, the older GitHub backup option checks repository status and uploads encrypted entries when you choose **Push**. See [GitHub’s privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

**Repository visibility.** In the updated development build, primary sync and manual wallet backups check repository privacy before uploads. A check cannot tell whether someone previously made the repository public or will change its visibility later. Copies may survive in clones, caches and [detached public forks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/what-happens-to-forks-when-a-repository-is-deleted-or-changes-visibility). If someone copies only the encrypted records, they still need the matching key to read your credentials. Keep that key outside the repository. A person who later obtains it may read earlier records, including deleted credentials.

### Blockchain and optional server sync

- In the development build, expanding **Settings → Wallet and storage** checks network providers. Other wallet setup and sync actions can also contact them. Entering a wallet address lets Keyvault query Astar and Base network providers for public contract data. Requests can include wallet addresses, public keys, contract addresses and transaction hashes. The wallet site receives the publication details, including encrypted entries or a public message key, for wallet approval. Approved blockchain transactions are public and may be permanent. Network participants can see the address, encrypted records, public keys you publish, fees and timing.
- If you enable automatic server sync, the HTTPS server you specify receives signed requests, a vault identifier, encrypted edits and sync metadata. Its operator may use a database such as Turso. The server can see when and how much data is exchanged. No sync server is enabled by default. Turning it off stops new exchanges after any request in progress.
- The optional message tool processes message text locally and looks up the other wallet’s public key on the network. You decide where to send the result. Message keys saved in your vault are included in its encrypted history.

## Retention, access and deletion

Edit or remove logins in **Vault**. Earlier versions, including deleted entries, may remain in encrypted history, repository commits, other devices and backups. Revoke credentials on the issuing website when necessary.

With a passphrase, **Lock vault** ends remembered access and keeps the local copy. **Disconnect GitHub** removes the primary sync token from this browser. Confirming logout under **Settings → Log out** clears Keyvault’s local and session storage and remembered keys in IndexedDB for this Chrome profile, including unsynced changes. These actions leave downloaded files, other browsers and remote records in place.

Manage tokens and repositories on GitHub. Contact your sync server operator about deleting server copies. Public blockchain records cannot be removed by Keyvault. Store the unencrypted vault backup separately from encrypted records. Anyone with both can read the vault. CSV exports expose passwords in plain text.

## Limited use and contact

Keyvault uses information from Chrome APIs only to provide the features described here, in accordance with the [Chrome Web Store User Data Policy, including its Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). Keyvault does not sell personal data, use it for advertising or credit decisions, or transfer it for unrelated purposes.

For privacy questions, contact the developer at [lousydropout@gmail.com](mailto:lousydropout@gmail.com). Do not include passwords, tokens, recovery codes, private keys or vault files.
