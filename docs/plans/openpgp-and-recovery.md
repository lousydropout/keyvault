# OpenPGP messaging and Shamir vault recovery

**Design and implementation status · 18 December 2026 · Development build**

The [manual contact workflow](../guide/keyvault-user-guide.md#use-encrypted-contacts) is available for testing. The development build also includes opt-in page detection for signed messages. Further OpenPGP work, including discovery, and Shamir vault recovery are deferred until after 0.7.0. The full matrix below applies to their future release. Existing features still need regression checks. Track release gates in the [0.7.0 checklist](../releases/chrome-0.7.0.md).

Keyvault should let someone send a private message through an ordinary mail or chat app and recover a lost vault without giving Keyvault, a provider or one friend a standing copy of the vault key. Each feature should work on its own. Someone with a GitHub vault should be able to do both without connecting a wallet.

## Recommended choices

| Decision | Proposed default | Reason |
| --- | --- | --- |
| Find a recipient | Search locally and import directly by default. Online lookup is off | A directory can see the identifier used for a lookup. Enable it only for a deliberate search |
| Save a contact | Encrypt it inside the user's existing private GitHub vault, or keep it local | A recipient needs no access to the sender's repository |
| Read a message | Paste it into Keyvault, with optional detection on specific sites | The provider gets ciphertext. Plaintext stays in the extension unless the user takes it out |
| Recover a vault | Any two of three independently held shares | One holder cannot recover alone. Losing one share is survivable |
| Store shares | One offline copy, one separately protected device, one trusted person | No single inbox, device, administrator or reset path should control two |
| Deliver online | Encrypt one share for one verified recipient who can still decrypt it after vault loss | A messaging service can transport the file without holding a usable share |
| Publish on a chain | Keep existing wallet lookup optional | A public directory is unnecessary for either feature |

The recovery threshold applies to this recovery method only. Anyone who already has the original backup file can bypass the shares. An attacker controlling an unlocked device can also read accessible secrets. Explain those limits before setup.

## What already exists

- The [contract](../../contract/contracts/Keyvault.sol) lets a wallet publish a public key. The [keypair screen](../../browser-extension/src/side_panel/generateKeypair.tsx) and [message form](../../browser-extension/src/side_panel/encryptDecrypt.tsx) support exchanging signed, encrypted messages using wallet addresses.
- The [contact model](../../browser-extension/src/utils/contacts.ts) uses type 3 revisions, a full primary fingerprint, a private label and an encrypted certificate and trust state. **Remove trust** retains the certificate, blocks new encryption and allows matching signatures with a warning. A disputed contact kept during sync requires fresh verification. Deleting a contact hides it from the current list. Historic ciphertext may survive both actions.
- The [OpenPGP helper](../../browser-extension/src/utils/openpgp.ts) reads compact legacy keys and creates armored keys with a chosen alias. A short key ID, alias or email address cannot establish trust.
- The [Shamir helper](../../browser-extension/src/utils/shamir.ts) encrypts text with a passphrase before splitting the ciphertext. It reads two legacy formats. A user who loses that passphrase still needs it. Keep legacy decoding separate from the proposed recovery format.
- The [vault key loader](../../browser-extension/src/sync/vaultKeys.ts) distinguishes a master backup from a legacy AES key. The master secret derives both record encryption and signing keys. Recovery must preserve the exact original backup type. Recovering only the derived AES key would lose signing authority for a master vault.

## 1. Messaging independent of the provider

### Keys and contacts

Add **Tools → Messages** and **Contacts** in both storage modes. Create a dedicated OpenPGP identity with a user-chosen alias. An email address is optional. Support standard public-key import and export by file, armored text or QR when small enough. Warn that user IDs in an exported public key may disclose personal information. Generate and offer a revocation certificate at creation. Require fresh verification for private-key export and offer a passphrase-protected interoperable backup.

Keep messaging keys separate from the vault root, history signer, wallet and passkeys. Protect private keys and contact records as encrypted vault data. Explicitly show which keys are synced and which backups include them. A compromised vault can expose any messaging private keys stored inside it. Do not assume the existing login-only JSON export contains messaging keys.

Save a contact's local label, full primary-key fingerprint, public certificate, verification method and date. Verify by comparing the full fingerprint in person or on an independently authenticated call. Scanning a QR from the same untrusted message does not establish identity. Check the certificate, encryption subkey binding, expiry and known revocations. Show **Unverified**, **Verified**, **Key changed**, **Expired** or **Revoked**. A changed primary key blocks sending until explicitly reverified. Keep prior keys for reading history. Offline verification can miss a newer revocation.

### What leaves the extension

**Encrypt the entire contact, including the public key.** Bob may publish his key, but Alice's decision to save it is private. Only the unlocked extension needs to read the phonebook in normal use. GitHub provides storage and transport. It never receives the decryption key.

| Action | Inside Alice's extension | Outside Alice's extension |
| --- | --- | --- |
| Add Bob from a QR or file | Validate the certificate, verify the fingerprint with Bob, save an encrypted contact | No directory request. Normal vault sync carries an encrypted edit |
| Search for Bob or compose a message | Search a local index held in memory and use the saved certificate | No search, recipient lookup or message sent to GitHub. Ordinary background vault sync can still run |
| Restore on another computer | Authenticate the downloaded history and decrypt contacts using the restored vault key | GitHub serves encrypted vault files. It never resolves a contact |
| Explicitly look up a **new** contact online | Show the identifier and chosen service before sending | That service learns the individual query. If Alice selects GitHub, GitHub learns the handle she searched for |

No plaintext phonebook, searchable email hashes, per-contact filenames, external search index or synced lookup history. Keep any local persistent index encrypted, and discard the in-memory index on lock. Exclude contacts from diagnostics, plaintext password CSV and decrypted web page content. Anyone who obtains the vault key and ciphertext could also read the contacts. Repository encryption cannot hide commit timing, sizes or repository membership.

### Optional public-key discovery

Alice wants to write to Bob. She enters his email or GitHub handle in **Contacts → Add contact**. Keyvault searches locally as she types. If Bob is new, she can import a key he gave her. Alternatively, she can select **Look up online** for this one search. She compares the fingerprint with Bob on a known call, then saves it. The next time she writes to Bob, Keyvault can encrypt offline. Bob can read the message with a compatible OpenPGP client, even if he has never used Keyvault or GitHub.

| Source Alice chooses | What it provides | Limits |
| --- | --- | --- |
| File, paste or QR | A certificate copied directly from Bob | Works offline. Verify the source and fingerprint |
| [Web Key Directory (WKD)](https://gnupg.org/faq/wkd.html) | A certificate for an email address served over HTTPS by its domain | The domain must support WKD and can observe the lookup. A domain administrator can supply a different key |
| [keys.openpgp.org](https://keys.openpgp.org/about/api/) | Exact email lookup after the owner opts in, or lookup by full fingerprint | The service sees the query. A fingerprint lookup can return a certificate with identity information withheld |
| [GitHub GPG keys](https://docs.github.com/en/rest/users/gpg-keys) | Public key candidates associated with a GitHub handle | A commit-signing key may have no usable encryption subkey. The REST `public_key` field alone is unsuitable for import |
| Wallet address and chain | The public key that wallet published to the contract | The RPC provider sees the lookup. Wallet control alone cannot establish email ownership |

**Lookup rules**

- In the online lookup dialog, offer WKD first for email, with a separate button for keys.openpgp.org. Never silently forward a failed lookup elsewhere. Do not send partial queries, upload contacts, crawl a user's inbox or refresh the whole address book in the background.
- For GitHub, use the public [list keys endpoint](https://docs.github.com/en/rest/users/gpg-keys#list-gpg-keys-for-a-user) without the vault token. Accept only a complete parseable OpenPGP public certificate. If the listing lacks one, support importing a public `.asc` file Bob explicitly shares. A user can publish a dedicated messaging certificate separately from their signing keys. Never make the vault repository public.
- Use separate unauthenticated requests for discovery. Omit cookies and vault credentials. Request the minimum origin access needed for each source. If permission is denied, leave direct import available. Reject untrusted redirects, oversized responses, private-key packets and invalid certificates. Do not follow URLs embedded in certificates.
- Show each usable candidate, its source, claimed identities, expiry and full fingerprint. Never pick the first key automatically. Verify requested fingerprint matches and validate the encryption subkey. A provider's verification badge is separate from **Verified by you**. See [RFC 9580 on fingerprints and key IDs](https://www.rfc-editor.org/rfc/rfc9580.html#section-3.3).
- **Check for updates** queries only the chosen source. Preserve the pinned primary fingerprint. Accept validated updates to that certificate, including verified revocations. Quarantine a different primary key until the user verifies it. A missing result or network outage does not revoke a saved key. Display the last successful check and warn that offline status can be stale.

**Making your own key discoverable** is a separate opt-in. Show the exact public certificate, including all user IDs, before the user exports or publishes it. Start with manual publication instructions for WKD, keys.openpgp.org or a public GitHub file. Never upload contacts, private keys or recovery information. A user can receive messages through direct exchange without publishing anything.

### Private GitHub sync

Use **one personal address book per vault**. Alice and Bob each control their own contacts. A common private repository with every user as a collaborator would expose membership, complicate removal and give its administrators control over everyone's directory. A shared team directory would need a separate trust model.

- In GitHub mode, store contact edits as ordinary encrypted records in the existing [numbered batches](../../browser-extension/src/github/batches.ts) and [authenticated history](../../browser-extension/src/github/history.ts). Reuse the existing repository-scoped token. No second repository or additional GitHub scope is needed for this design. Keep identifiers, fingerprints and verification details out of filenames, commit messages and public indexes. GitHub can still observe repository ownership, update times and sizes.
- Define a versioned contact payload with a stable local ID, label, optional identifiers, public certificate, pinned fingerprint, verification state and method, source, last check, prior fingerprints and deletion marker. Preserve generic legacy contacts as unverified. Never infer verification from an address match. Keep recovery destinations and share packets out of this payload.
- Implement contact loading, editing, deletion and restoration explicitly in [GitHub storage](../../browser-extension/src/github/storage.ts). A concurrent key replacement, deletion or trust downgrade requires review. Keep sending blocked for disputed keys. Never select a trusted fingerprint by newest timestamp alone. A restore should check the saved checkpoint when available and warn when it cannot establish freshness. An old snapshot could predate a known revocation.
- In wallet mode, keep the address book encrypted locally by default and offer a separate encrypted export for transfer. Do not publish the phonebook on-chain. Explain the local-only choice before logout. A separate portable contact backup must support independent restore and preserve trust only when its provenance is authenticated.

GitHub is required for GitHub sync alone. An outage should leave the last verified local contacts usable. The phonebook must never be required to recover the vault that contains it.

### Sending and reading

1. Alice picks Bob's verified key, writes **inside Keyvault** and selects **Sign and encrypt**. Show the recipient fingerprint and whether Alice will also be able to decrypt a sent copy. Default to including Alice for ordinary correspondence only.
2. Use the library's [OpenPGP hybrid encryption](https://www.rfc-editor.org/rfc/rfc9580.html#section-2.1). A random symmetric session key encrypts the message. Public-key cryptography protects that session key for each recipient. A signature binds the content to the sender's key. Use integrity-protected messages, check recipient binding when supported and document the tested interoperability profile before release.
3. Alice copies the armored message into Gmail, Discord or another client. Offer an encrypted file for long messages. The extension never needs a provider token, inbox access or permission to send. Never write plaintext drafts into the site's composer, where autosave could capture them.
4. Bob opens the block in Keyvault. Confirm the requesting site and selected identity before decryption. Validate integrity and complete signature verification before rendering plain text. Show the verified fingerprint and contact. A missing or unknown signature gets an explicit **Sender unverified** warning and a separate decision to read. Invalid integrity or a bad signature fails closed. Unverified content can never authorize a recovery action.

Providers can still see routing, subject, time, size and other metadata. OpenPGP packets may reveal key identifiers. Long-term key compromise can expose archived messages. Standard OpenPGP does not give these conversations forward secrecy. A signature also cannot prove a message is fresh.

### Optional page detection

**Implemented in the development build.** Tools → Page messages enables detection per exact HTTPS origin. Only verified senders are supported for detected messages. The manual contact workflow remains available for historical signatures. Scan only while Vault or Page messages is open and unlocked. The isolated script returns a count and opaque document revision. After explicit approval, the panel checks that revision, retrieves one block and verifies it in a disposable extension worker. Closing the view or changing the selection cancels the operation. Use packaged extension code. Do not install a general userscript runner or fetch remote code.

- Inspect visible plain text in the opted-in top frame for complete `BEGIN PGP MESSAGE` armor. Ignore hidden content, inputs, editors, quoted drafts where identifiable and other frames. Bound scanning frequency, bytes, candidate count, decompressed output and processing time. Treat everything from the page as hostile.
- Report a count to the extension. Put a quiet badge on the extension and a **Review** action in the panel. No automatic decryption, repeated popups, remote lookups or persistent message history. Never indicate to the page whether a matching private key exists.
- On user action recheck tab, frame, document, origin, selected block and vault session. Cancel on navigation, selection changes, lock or expiry. Parse and decrypt only in an extension-owned context. Render inert text without HTML, links, image loads or a callback to the page. Do not return plaintext to the content script.
- Clear drafts and results on close or lock. Keep keys, shares, message bodies and clipboard contents out of logs, analytics and crash reports. Warn before explicit plaintext copy. Clipboard managers may retain it.

## 2. Recovering a vault

### What should survive a lost computer?

A recovery set restores the vault **key backup**. The user also needs the encrypted records and an independent way to reach them. A local browser recovery code only resets protection while that profile still exists.

| If the user loses… | They need… |
| --- | --- |
| A browser with a GitHub vault | Enough shares and independent GitHub access to reconnect the private repository, or a compatible encrypted export |
| A wallet-mode browser | Enough shares and access to the encrypted history or export. Wallet operations still require the wallet |
| The repository or remote history | An independently saved encrypted export and the recovered key. A checkpoint can detect some rollbacks but cannot recreate deleted records |
| A personal messaging key | Its independent backup or a vault copy containing it. Never require this missing key to recover the same vault |

Never include a GitHub token, wallet seed, browser unlock code or local passphrase in a recovery set. Keep independent sign-in methods for any accounts needed for recovery. Test the plan assuming the user's phone **and** laptop are unavailable.

### Choosing holders

Offer **My own locations**, **Trusted people** and **Mix both**. Use the same format for all three. Count distinct shares, not files or account names. Copying one share to two locations improves its availability without granting another vote.

| Example | Assessment |
| --- | --- |
| Printed share in a safe, separately secured off-site device, one trusted friend | Suggested 2-of-3. The owner can recover alone with both personal shares or use the friend if one is lost |
| Printed share, offline removable drive elsewhere, a file encrypted to an independently recoverable personal key in Gmail | Self-managed 2-of-3. Test access from a clean device. No friend is required |
| Three friends who know each other | Any two can cooperate without the owner. Use only if that is acceptable |
| Gmail, Discord and Slack all reset by Gmail | A single mailbox compromise could reach the threshold if those files are readable. A work administrator or shared device may also control multiple copies |
| Five genuinely independent holders | Offer 3-of-5 for people comfortable maintaining five locations. Any three can recover, and two can be lost |

Ask which device, email, phone number, administrator, SSO provider and decryption key unlock each location. Flag any common route to a quorum and any dependency stored only in Keyvault. Show a **What if I lose this?** check. Use local labels and user answers. No account scraping or provider integration is necessary. If independence cannot be verified, say so.

For Gmail, Discord or Slack, export an individually encrypted file for manual delivery. Each recipient needs an independent private key outside the vault being recovered. Someone without OpenPGP can receive a printed share in person. Never add the sender as a second recipient of a recovery packet. Otherwise a single sent folder and sender key could expose a quorum. Avoid raw shares in chats, email drafts or cloud-synced photos. Use SMS for a reminder or contact request only. Phone number transfers, SIM changes and device loss make it a weak recovery dependency, as discussed in [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html#pstnOOB).

**If you want to avoid public-key encryption for recovery**, distribute all shares offline by paper QR or removable media. For a mixed plan, keep fewer than the threshold online. For example, put one share in a home safe, one with a trusted person on paper and one encrypted in a personal mailbox. Even disclosure of every archived online packet would yield only one share. This also avoids making three separate messaging keys a prerequisite for self-recovery.

### Proposed recovery format

The design uses [Shamir's threshold scheme](https://courses.csail.mit.edu/6.857/2018/files/L09-shamir.pdf) to split a fresh recovery key. The extra encryption layer lets the same recovery flow carry either backup format without changing vault encryption, GitHub history or contract records.

1. Require a fresh local passphrase check. In passphrase-free mode, explain that confirmation cannot independently verify identity. Validate the original backup with the existing loader before making shares.
2. Generate a fresh 32-byte recovery key and a random 128-bit set ID with the platform CSPRNG. Encode a versioned header containing the format, set ID, threshold, total and algorithm identifiers. Bind the header as authenticated associated data. Encrypt the validated backup once with [AES-256-GCM](https://csrc.nist.gov/pubs/sp/800/38/d/final), a fresh 96-bit nonce and a 128-bit tag. Never reuse a recovery key across sets.
3. Split the recovery key using a reviewed implementation with cryptographically random coefficients and distinct nonzero indices. For a byte-based scheme, use separate random coefficients for every byte. Specify the field, encoding and test vectors before implementation. Avoid custom field arithmetic. No extra memorized passphrase is required for the basic threshold path.
4. Each packet carries the same header, nonce, encrypted backup and tag, plus exactly one index and share. Add a transcription checksum. Put this entire packet inside any recipient-specific encryption. Carrying the encrypted backup with every share avoids a separate file that could go missing. Unwrapped packets can be correlated by set ID. Omit names, destination lists, email addresses, repository paths and wallet addresses.
5. Offer an independent reference card containing the set ID, threshold, expected vault signing-key fingerprint and restore instructions. It contains no share. A checksum catches typos. Authenticated decryption detects a bad reconstruction. Neither proves that a complete substituted set belongs to the user. Compare against the independent fingerprint, trusted checkpoint or known history before accepting a recovered identity.

For a threshold of two, one valid share alone gives no information about the random recovery key under the assumptions of Shamir sharing. The packet also contains encrypted data whose confidentiality depends on AES-GCM. Two usable shares recover the backup without any further consent. The design does not prevent collusion, coercion, withholding, or a compromised setup or recovery device.

### Setup, rehearsal and restore

1. In **Settings → Recovery → Create shares**, choose the threshold and destinations. Show exactly which combinations can recover. Generate one packet at a time for display or delivery from an in-memory set. Never persist a complete set, offer a bulk ZIP or sync the owner's shares back into their vault. Warn about printers, download folders and screenshots.
2. Ask each holder to confirm receipt and demonstrate that they can open their packet. Rehearse a recovery with the required number of independently retrieved shares in a temporary session. Verify the recovered identity without changing the active vault. Record only the rehearsal date and optional local reminders. Never require all friends to return their shares by email.
3. On a new device, choose **Restore with shares** before connecting storage. For a remote return, create a one-use receiving key locally. The friend verifies the requester's identity and the new fingerprint independently, for example in person or on a known callback number. Bind the request to a fresh challenge and expiration. Encrypt the returned share to that key only. Never release a share automatically in response to a message, link or wallet signature.
4. Collect shares locally. Reject unknown versions, oversized input, duplicate indices, inconsistent thresholds, mixed sets and mismatched encrypted payloads. Count each index once. On authentication failure ask for another trusted copy. Ordinary Shamir sharing cannot identify a dishonest holder. Do not guess which person supplied a bad share.
5. Reconstruct in memory, authenticate the backup, validate it with the original key loader and compare identity against independent evidence. If there is no independent reference, warn that ownership is unverified. Never overwrite an existing vault. Preview a read-only restore, check any saved checkpoint and let the user confirm before saving under fresh local protection. Avoid writes to remote history during this process.
6. Discard temporary keys, packets and plaintext on cancel, timeout, lock or completion. Clear mutable buffers where possible. JavaScript cannot guarantee complete memory erasure. After a real recovery, review which parties and devices saw shares and create a fresh set.

### Replacement and revocation

Issuing a fresh set for the same backup prevents mixing old and new shares. **An old quorum can still recover that backup.** Replacing the recovery key, rotating a local recovery code or deleting a message cannot revoke copies already held. A lost or compromised quorum requires a new vault root, migration of current records, and rotation of exposed account secrets. Historical ciphertext may remain available in Git history or on a chain. Until full vault migration exists, give explicit manual guidance and never label a set as cryptographically revoked.

## 3. Why avoid a public phonebook?

An on-chain entry linking a wallet, public key and handle creates a durable association. Hashing predictable email addresses or phone numbers still allows guesses. Publishing guardian lists or recovery requests reveals whom to target. A registry also cannot verify that the person who controls a wallet owns a claimed mailbox. Public keys are intended to be shared. The sensitive data here is the association between people, accounts and their recovery arrangements.

Existing directories let Bob advertise his own key without publishing who has saved it. Separate that voluntary publication from Alice's private decision to trust him. Keep recovery participation private even for users who publish a messaging key.

## 4. End-to-end tests required before release

Run `bun run test:contacts` at the repository root for the implemented messaging subset. This builds the extension and runs disposable Chromium profiles with a GitHub API fixture, a loopback Hardhat deployment, then both, followed by S3 and Google Drive fixtures and a GitHub primary with both backup destinations. The harness publishes test public keys directly through local RPC. It exercises extension reads and signed messages without a real wallet approval. Live cloud checks, discovery, revocation and recovery drills remain separate.

Run separate browser suites against the same candidate extension in disposable profiles. Use synthetic identities, messages and vaults. Drive contact verification, messaging, recovery and restore through the extension UI. Use the provider APIs and contract reads as independent checks of what was written. These are planned acceptance tests.

| Suite | User journey | Evidence required |
| --- | --- | --- |
| GitHub only | Alice and Bob each use a private GitHub vault. Exchange public keys, verify fingerprints, sync, reopen on a second device and exchange signed messages. Recover Alice in a clean profile from two shares and a fresh repository token. | Restored contacts retain the verified fingerprints. Bob can verify a new reply from Alice. Inspect actual Git blobs and commit metadata for leaked contact data. No wallet or chain requests. |
| Hardhat only | Deploy [Keyvault.sol](../../contract/contracts/Keyvault.sol) to an isolated Hardhat node. Use two local wallets. Publish Bob's public key with approval, look it up as Alice and verify it. Exchange messages, publish encrypted vault changes and recover from shares and chain history. | Verify receipts, the public key and encrypted entries directly on the node. No GitHub requests. Private contacts stay local and need their independent encrypted backup on a fresh device. The public key publication must reveal no private phonebook or recovery relationships. |
| GitHub and Hardhat together | Alice uses GitHub and Bob uses Hardhat. Exchange messages in both directions, close both profiles, restore each from its own storage and repeat. Also test a single user moving a wallet vault to GitHub. | Both parties retain their signing identities. Neither needs the other's repository, token, vault key or wallet. Verify continuity across migration, privacy boundaries, failure handling and retries below. |
| S3-compatible storage only | Use a private test prefix and narrowly scoped credentials. Sync verified contacts and message keys, then restore in a clean profile with a fresh access key. | Confirm signatures after restore, encrypted objects, correct conditional writes and no requests to GitHub, Drive or a chain. Reject stale ETags and missing parts. |
| Google Drive only | Use a dedicated account and the app data folder. Sync, revoke access, reconnect, restore and verify a signed reply. | Confirm the selected account, private app data scope and encrypted files. Reject a different account, duplicate heads and expired access without overwriting history. |
| Cloud backups and moves | Back up a GitHub primary to S3 and Drive. Restore each independently. Move an S3 primary to Drive and restore the moved vault. | Compare revisions, login factors and contact fingerprints. A failed copy must not block primary sync or the healthy backup. Confirm no source writes after a move. |

### Combined scenarios

1. **Cross-provider conversation.** Alice saves Bob's verified certificate in her encrypted GitHub phonebook. Bob keeps Alice's contact locally. Route only armored ciphertext through a test webmail page. Detect the block, approve decryption, verify the sender and reply. Confirm the page cannot read either plaintext. Exercise direct exchange first, then an explicit on-chain lookup. Check that the lookup never sends GitHub credentials to the RPC endpoint.
2. **Cross-provider recovery.** Bob holds one of Alice's shares. After Alice loses her original profile, return that share to a freshly verified receiving key. Combine it with her offline share and restore from GitHub. Repeat with roles reversed for a wallet restore. Deny recovery with one share, a duplicate or a share belonging to the other vault. Assert zero remote writes during recovery.
3. **One vault across providers.** Create wallet history including a login, HOTP counter and messaging identity. Exercise the one-way GitHub backup and the separate **Move vault to GitHub** flow. Compare decrypted revisions, current counters and fingerprints after a clean restore. Require explicit inclusion of local contacts when moving them into encrypted GitHub sync. Check that the original chain remains unchanged after migration. Keep a later GitHub edit off-chain. Continuous bidirectional replication is outside the current storage model.
4. **Object storage interoperability.** Repeat messaging and recovery with S3 and Drive as each cloud endpoint, paired with GitHub, each other and Hardhat. Run clean-profile recovery with the source offline and compare identities after restore. Reject substituted or incomplete shares on every provider.
5. **Failures and key changes.** Take each provider offline separately, expire the test token, reject a wallet transaction and interrupt a write after submission. Confirm users can still message with cached verified keys, retries do not duplicate revisions and no operation silently switches providers. Replace Bob's published key and verify Alice's saved fingerprint stays pinned until she rechecks it. Reject a tampered record and a rollback behind a trusted checkpoint.

### Test environments and evidence

- **Routine runs.** Extend the [GitHub browser fixture](../../frontend/test/e2e/github-vault.mjs) for deterministic API responses and failure injection. The [publication harness](../../frontend/test/e2e/publication.mjs) currently compiles with Hardhat and runs on Anvil. Add an actual `hardhat node` run for both chain suites. Require a process started by the test, loopback RPC, chain ID 31337 and a fresh deployment. Block public RPCs and mainnet transactions.
- **Release checks.** Repeat the GitHub-only and combined happy paths against disposable private repositories on GitHub with narrowly scoped test tokens. Never use a personal vault or production credentials. Repeat cloud checks with an isolated S3 prefix or disposable bucket and a dedicated Drive test account. Keep these live checks separate from fixture runs. Missing credentials or a skipped live run leaves the release check outstanding.
- **Report.** Record the extension build digest, browser, provider mode, node implementation, pass/fail/skip status and sanitized assertions for each suite. Check Git history, transaction inputs, local storage, logs and the test page for synthetic secret markers. Exclude credentials, recovery packets, plaintext and private keys from traces and screenshots. Remove temporary profiles and test artifacts after the run.

## Delivery and review gates

1. **Messaging and contacts.** Start with direct import and private sync, then add directory adapters. Test legacy-key import, independent OpenPGP clients, signing-only keys, multiple candidates, key changes and revocation, wrong recipients, malformed and unsigned messages, and loss of a device. Verify offline use, contact restore and concurrent key conflicts. Add a synthetic contact with unique marker values. Inspect outbound requests, Git paths, commit metadata, file contents and local storage for leaked markers. Confirm a second unlocked profile restores the contact and its verification state. With normal sync paused, assert zero network requests during local import, search and encryption. Assert that discovery never sends the vault token, an unrelated contact or a request to a fallback provider without approval.
2. **Page detection.** Test hostile pages, edited blocks, multiple tabs, navigation, decompression limits, lock races, disabled sites and network isolation. Verify that neither decrypted text nor key availability crosses into the page.
3. **Recovery.** Freeze the packet specification and publish synthetic vectors plus a separately usable offline restore tool. Test every 2-of-3 and 3-of-5 combination, too few shares, duplicates, damaged and substituted sets, both backup types and clean-device restore without access to the lost vault. Check that recovered history and signing identity match and no remote writes occur.
4. **End-to-end verification.** Pass the GitHub, Hardhat, S3, Drive and combined suites above, including isolated live cloud checks. Rerun affected scenarios after security fixes.
5. **Before release.** Review cryptographic dependencies, randomness, private-key handling, clipboard and log exposure, storage permissions and recovery UX independently. Update the privacy notice and guide. Keep the features out of release builds until review and recovery drills pass.
