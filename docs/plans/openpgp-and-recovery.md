# OpenPGP messaging and Shamir vault recovery

**Proposed design · 18 December 2026 · For review before implementation**

Keyvault should let someone send a private message through an ordinary mail or chat app and recover a lost vault without giving Keyvault, a provider or one friend a standing copy of the vault key. Each feature should work on its own. Someone with a GitHub vault should be able to do both without connecting a wallet.

## Recommended choices

| Decision | Proposed default | Reason |
| --- | --- | --- |
| Find a recipient | Exchange a public key directly and verify its full fingerprint | No public list of email addresses, wallets, contacts or recovery relationships |
| Read a message | Paste it into Keyvault, with optional detection on specific sites | The provider gets ciphertext. Plaintext stays in the extension unless the user takes it out |
| Recover a vault | Any two of three independently held shares | One holder cannot recover alone. Losing one share is survivable |
| Store shares | One offline copy, one separately protected device, one trusted person | No single inbox, device, administrator or reset path should control two |
| Deliver online | Encrypt one share for one verified recipient who can still decrypt it after vault loss | A messaging service can transport the file without holding a usable share |
| Publish on a chain | Keep existing wallet lookup optional | A public directory is unnecessary for either feature |

The recovery threshold applies to this recovery method only. Anyone who already has the original backup file can bypass the shares. An attacker controlling an unlocked device can also read accessible secrets. Explain those limits before setup.

## What already exists

- The [contract](../../contract/contracts/Keyvault.sol) lets a wallet publish a public key. The [keypair screen](../../browser-extension/src/side_panel/generateKeypair.tsx) and [message form](../../browser-extension/src/side_panel/encryptDecrypt.tsx) support exchanging signed, encrypted messages using wallet addresses.
- The [OpenPGP helper](../../browser-extension/src/utils/openpgp.ts) generates keys with a placeholder identity and saves a compact representation. Keep a tested legacy reader. Use the library's native formats for new keys. Never assign trust from that placeholder, a short key ID or a matching email address.
- The [Shamir helper](../../browser-extension/src/utils/shamir.ts) encrypts text with a passphrase before splitting the ciphertext. It reads two legacy formats. A user who loses that passphrase still needs it. Keep legacy decoding separate from the proposed recovery format.
- The [vault key loader](../../browser-extension/src/sync/vaultKeys.ts) distinguishes a master backup from a legacy AES key. The master secret derives both record encryption and signing keys. Recovery must preserve the exact original backup type. Recovering only the derived AES key would lose signing authority for a master vault.

## 1. Messaging independent of the provider

### Keys and contacts

Add **Tools → Messages** and **Contacts** in both storage modes. Create a dedicated OpenPGP identity with a user-chosen alias. An email address is optional. Support standard public-key import and export by file, armored text or QR when small enough. Warn that user IDs in an exported public key may disclose personal information. Generate and offer a revocation certificate at creation. Require fresh verification for private-key export and offer a passphrase-protected interoperable backup.

Keep messaging keys separate from the vault root, history signer, wallet and passkeys. Protect private keys and contact records as encrypted vault data. Explicitly show which keys are synced and which backups include them. A compromised vault can expose any messaging private keys stored inside it. Do not assume the existing login-only JSON export contains messaging keys.

Save a contact's local label, full primary-key fingerprint, public certificate, verification method and date. Verify by comparing the full fingerprint in person or on an independently authenticated call. Scanning a QR from the same untrusted message does not establish identity. Check the certificate, encryption subkey binding, expiry and known revocations. Show **Unverified**, **Verified**, **Key changed**, **Expired** or **Revoked**. A changed primary key blocks sending until explicitly reverified. Keep prior keys for reading history. Offline verification can miss a newer revocation.

Keep optional lookup by chain and wallet address as an import source. Show the network and address before querying. The RPC provider can see the lookup. A successful publication proves which wallet set the value, without proving whose email account it is. Never automatically replace a pinned key. See [RFC 9580 on fingerprints and key IDs](https://www.rfc-editor.org/rfc/rfc9580.html#section-3.3).

### Sending and reading

1. Alice picks Bob's verified key, writes **inside Keyvault** and selects **Sign and encrypt**. Show the recipient fingerprint and whether Alice will also be able to decrypt a sent copy. Default to including Alice for ordinary correspondence only.
2. Use the library's [OpenPGP hybrid encryption](https://www.rfc-editor.org/rfc/rfc9580.html#section-2.1). A random symmetric session key encrypts the message. Public-key cryptography protects that session key for each recipient. A signature binds the content to the sender's key. Use integrity-protected messages, check recipient binding when supported and document the tested interoperability profile before release.
3. Alice copies the armored message into Gmail, Discord or another client. Offer an encrypted file for long messages. The extension never needs a provider token, inbox access or permission to send. Never write plaintext drafts into the site's composer, where autosave could capture them.
4. Bob opens the block in Keyvault. Confirm the requesting site and selected identity before decryption. Validate integrity and complete signature verification before rendering plain text. Show the verified fingerprint and contact. A missing or unknown signature gets an explicit **Sender unverified** warning and a separate decision to read. Invalid integrity or a bad signature fails closed. Unverified content can never authorize a recovery action.

Providers can still see routing, subject, time, size and other metadata. OpenPGP packets may reveal key identifiers. Long-term key compromise can expose archived messages. Standard OpenPGP does not give these conversations forward secrecy. A signature also cannot prove a message is fresh.

### Optional page detection

Start with paste and file import. Then add **Detect encrypted messages on this site** as an opt-in per HTTPS origin. Use packaged extension code. Do not install a general userscript runner or fetch remote code.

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

Direct exchange costs a verification step. In return, each user chooses who learns that association. If discovery becomes a frequent obstacle, evaluate voluntary publication of a minimal public certificate separately. Keep recovery participation private even for users who publish a messaging key.

## Delivery and review gates

1. **Messaging.** Test legacy-key import, standard armored key and message exchange with an independent OpenPGP client, key changes and revocation, wrong recipients, malformed and unsigned messages, and loss of a device. Verify backup coverage before advertising recoverability.
2. **Page detection.** Test hostile pages, edited blocks, multiple tabs, navigation, decompression limits, lock races, disabled sites and network isolation. Verify that neither decrypted text nor key availability crosses into the page.
3. **Recovery.** Freeze the packet specification and publish synthetic vectors plus a separately usable offline restore tool. Test every 2-of-3 and 3-of-5 combination, too few shares, duplicates, damaged and substituted sets, both backup types and clean-device restore without access to the lost vault. Check that recovered history and signing identity match and no remote writes occur.
4. **Before release.** Review cryptographic dependencies, randomness, private-key handling, clipboard and log exposure, storage permissions and recovery UX independently. Update the privacy notice and guide. Keep the features out of release builds until review and recovery drills pass.
