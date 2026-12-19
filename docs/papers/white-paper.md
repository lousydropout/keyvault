# Keyvault white paper

**Who controls a portable password vault?** · Chrome storage design · 0.5.0 to 0.6.1 · December 2026

[Read online](https://www.blockchainkeyvault.com/papers/white-paper) · [PDF](../../output/pdf/keyvault-white-paper.pdf) · [Interactive demo](https://www.blockchainkeyvault.com/how-it-works) · [Mathematics](mathematics.md) · [Technical paper](technical-paper.md) · [User guide](../guide/keyvault-user-guide.md)

## Abstract

Who can read a login? Who can return a copy after a laptop is lost? Keyvault encrypts records in the extension. The user keeps the decryption key and chooses a private GitHub repository or wallet publication to Astar or Base.

The most sensitive step happens [inside the browser](#who-can-read-a-saved-password). An unlocked panel can read the vault. A website can read the password the user fills. Recovery also rests with the user. Test a restore while the original browser still works.

## Design goals

1. **Work through an outage.** Once set up, a local vault should still let the user find a login and save a change while the remote service is unavailable.
2. **Make storage replaceable.** Users should be able to keep an independent encrypted export and move a wallet vault to a private repository.
3. **Explain which change wins.** GitHub-primary sync can pause for review. Manual wallet sync selects a whole login from the accepted history. Only the website can confirm which password works.
4. **Keep authorization specific.** Selecting a login, approving a passkey, writing a repository file and publishing a wallet transaction are separate decisions.

## One login, two storage choices

Imagine Sam changes a password on a laptop before a trip. The new password works immediately from that browser. Whether it will work from a second computer depends on the next step.

| Decision | Private GitHub repository | Wallet publication |
|---|---|---|
| Who accepts writes? | GitHub checks repository access. Keyvault also verifies the signed history. | The account authorizes a transaction. The contract stores strings under the sender. |
| When is the change available? | After successful sync, another unlocked panel can fetch the change. | After publication and confirmation, another browser can read the chain. An optional server can share pending edits earlier. |
| What can observers learn? | The provider can see account and repository information, sizes and timing. | Anyone can inspect the sender, network, fees, timing and published ciphertext. Versioned records also expose linkage. |
| What can go wrong? | Access can expire. History can be removed or rolled back. | Transactions can fail or cost more than expected. Historical data may stay public indefinitely. |

In GitHub mode, Sam checks **Verified on GitHub** before leaving. In wallet mode, Sam checks the transaction and the extension’s pending count. A local save or a successful transfer to the optional server alone cannot establish that the change is on-chain.

## Who can read a saved password?

Suppose Sam saves a password for `https://studio.example`. The answer changes as the password moves through the browser.

### When Sam saves it

Sam types into the extension’s side panel. The form needs the actual password while Sam edits it. When Sam saves, Keyvault encrypts the record before writing it to [Chrome extension storage](https://developer.chrome.com/docs/extensions/reference/api/storage). A separate local key protects the saved copy, including the vault key used for remote records. A page reading its own `localStorage` cannot see that data. Chrome gives each extension its own storage area. Keyvault also restricts access from its own scripts running on websites.

### When Sam unlocks

The development build briefly decrypts batches to build the login list. It keeps sites and usernames visible and encrypts the passwords and notes in memory between uses. The panel can still open a login to fill it. Search, sync and imports may also expose plaintext in memory. An attacker who controls the unlocked extension could read many logins, authenticator seeds and software passkeys together. A stolen vault key plus matching records creates a separate risk, even if this browser is locked.

### When Sam chooses Fill

Keyvault checks the active tab and the HTTPS address when Sam clicks Fill. In the development build, a password saved for `login.example.com` also appears on `eu.login.example.com`, ahead of a more general login for `example.com`. Sam checks the destination on the button because another party may operate a subdomain. Keyvault binds each click to the exact destination, including its port. It sends only the username for an email-first step and releases the password on a password step. The site can read those values immediately. A compromised script on the correct site can do the same. Copying a password exposes it to the system clipboard and potentially its history.

### How to limit the damage

Use a strong passphrase with the five-minute inactivity lock on a shared computer. Lock before walking away. Without a passphrase, anyone using that browser profile can open the vault. Longer remembered unlocks also extend exposure. Keep a separate sign-in factor for high-value accounts. If an unlocked device is compromised, use a trusted device to revoke sessions and replace affected secrets. Changing the local passphrase cannot retrieve passwords already copied.

## The idea behind the first vault

How can two devices work offline without overwriting each other’s vault? The [August 2024 design](https://github.com/lousydropout/keyvault/blob/249636b8966295a1c222fc73aee84947e8359d15/README.md) proposed an append-only log. Each device can add an encrypted record. A browser that has the key can read the sequence and reconstruct the current logins. The storage service only has to keep the records in order.

### Three changes to one login

1. **Create.** Sam saves a login. In the original proposal, the encrypted record contained the site, username, password and a previous index of `-1`, meaning this was the first version.
2. **Edit.** Sam changes the password. A new record points back to the previous version. A device still holding the first version can catch up by reading the addition.
3. **Delete.** A final record marks the login deleted. A reader that sees it removes the login from the current view. Earlier ciphertext remains in history.

Today’s records use item identities and revisions. If two devices edit the same login offline, keeping both revisions makes the disagreement visible. The log alone cannot decide which password works.

### Why the same idea fits two stores

A contract can append encrypted strings under a wallet address. GitHub can keep numbered files such as `1.enc` and `2.enc` in successive commits. Each file can hold several changes. A group such as `1-5.group.enc` copies five encrypted entries together so a new browser can fetch them in one read. It preserves the originals. The extension checks a signed index before accepting the history.

### What stays private

The extension puts the login fields inside authenticated encryption before upload. GitHub filenames contain sequence numbers. The contract receives encrypted payloads. Neither provider needs the site, username, password or vault secret to store an update. Fresh random initialization vectors (IVs) make repeated encryptions of the same login look different. An exact copy in a group is still recognizable.

Observers can count files or transactions, compare lengths and correlate timing. Chain addresses and some revision links are public. A private repository limits who can download its contents. Encryption remains necessary if someone obtains a copy.

## What changes when Sam saves a login?

Suppose the laptop loses its connection just after a website accepts Sam’s new password. Three systems can now disagree. The website knows which password works. The browser has a record of what Sam saved. The remote vault has the last version that reached storage. None can infer the state of the other two from a clock reading.

### At the website

The website decides whether to accept the change. A password manager cannot prove the change succeeded just because the user saved a form. If the website rejected the proposed password, even a perfect replica of the newest vault revision would contain a value that fails. Sam should check the new login while a recovery path is still available.

### In the browser

Keyvault preserves changes as revisions. The extension protects the local copy with a browser-specific key. Sam can choose a passphrase or rely on access to the browser profile. Remembering an unlock reduces repeated prompts and lengthens the time another person with that device might use the vault. A shared computer and a personal laptop warrant different choices.

### At the storage provider

Once connectivity returns, Sam’s laptop can send encrypted changes. The GitHub path adds encrypted batches and updates the signed index in one commit. The wallet path can publish a batch of encrypted entries. The optional synchronization service can relay pending revisions between browsers before a wallet approves them. Each path has its own evidence of completion.

Sam owns both devices. With GitHub as primary, a conflict can block a write until Sam chooses a version. The [worked merge](technical-paper.md#concurrent-edits-and-lost-replies) shows how the earlier password can be the right one.

With manual wallet sync, last write wins among accepted revisions of each login. A blocked write stays outside shared history. The newest device timestamp wins, with later chain entries breaking ties. If Sam changes a password on the laptop and later edits a note on an outdated desktop copy, that whole copy can win, old password included. A later edit can also undo a deletion. Other logins in the batch resolve independently.

Sam can back up to GitHub several times before approving a single wallet transaction. Those backups leave edits pending for publication. Retained encrypted history may contain earlier versions, but the extension has no single-revision restore control.

## Recovery is a separate product feature

The browser passphrase protects a particular local copy. Its recovery code can reset access while that profile still has its protected data. A new profile needs the original vault key file and a source of encrypted records. A GitHub token authorizes an API request. It cannot reconstruct a lost encryption key.

For example, Sam can set a different passphrase in a second profile, authorize the same repository and select the original vault key file. Keyvault verifies the file from GitHub and reconstructs the logins. Sam checks the changed password before clearing anything. If GitHub is unavailable, a separately stored encrypted export provides another copy as of its export date.

### Who controls access?

GitHub can deny a download or revoke a token. It does not have the vault secret from hosting the encrypted history. Conversely, a person who already has the ciphertext and master backup can decrypt the data offline, even after the owner revokes GitHub access. The backup secret also derives the signing key. A separate repository credential is still needed to put new signed data in the private repository.

**A key file is a secret.** Anyone with the file and matching records can decrypt them. Keep it outside the repository, separate from the export, and keep another way to access GitHub. Keyvault has no administrator reset that can replace a lost vault secret.

### Loss of one component

| What is available | What still works | What is missing |
|---|---|---|
| Local recovery code alone | Reset on the original protected profile if its data survives | A replacement device needs records and the portable key. |
| GitHub token alone | Read or replace files within its grants | It cannot decrypt or sign a new valid history. |
| Portable key alone | Derive vault keys and identity | The login records must come from somewhere else. |
| Portable key and dated encrypted export | Recover the exported records offline | Edits made after the export are absent. |
| Portable key and repository access | Authenticate and open the supplied history | A fresh profile cannot independently prove freshness. |

## The cost of a storage decision

A private repository makes the provider responsible for account access, file availability and repository history. The user can grant a token access to a single pre-existing repository and withdraw that permission later. There is no need to fund a wallet. Chrome 0.5.0 rewrote the entire encrypted history on each change. The 0.6.1 source build adds new batches, updates the index and occasionally groups entries. The 6 MiB reader limit applies per file. History still grows.

A blockchain changes who can observe and maintain the records. A wallet holder pays to write, and observers can copy transaction data without asking the holder. Batching can reduce the number of approvals. For 45 ready entries, the contract limit of 20 requires at least three batches. The fee depends on the network and the submitted bytes. Three transactions do not imply three equal fees.

### How much work could disappear?

Sam exports every Sunday at 18:00. The laptop fails on Friday at 18:00. The most recent verified repository sync was Thursday at 18:00. If the repository remains available and current, the gap is one day. If the only usable copy is Sunday’s export, it is five days. The loss is the set of changes during that gap. A single lost email-account password can matter more than dozens of older entries.

### Choose a failure you can live with

Sam can tolerate a temporary GitHub outage but cannot accept permanent publication of encrypted work credentials. A private repository plus independent exports fits that requirement. A user who values public availability and already maintains a funded wallet may accept the cost and permanence of a public chain. Neither option removes the need to retain the key.

A migration changes where future updates go. It cannot recall old ciphertext. A decision to publish should account for who might copy the data today and gain access to a matching key years later.

## Trust and limits

- **Browser and device.** The design assumes trustworthy extension code, a trustworthy browser and a device the user controls. Malware in an unlocked profile may read secrets. Longer unlock periods extend that exposure. With no passphrase, anyone able to use the profile can open the vault.
- **Remote history.** A provider can withhold a newer signed history. An existing browser remembers a checkpoint. A clean restore can check a separately saved receipt up to the time it was made. Keep dated exports and compare recent changes.
- **Shared authority.** Browsers with the same backup secret can sign for the same vault. A signature cannot identify which browser made a change. Revoking a token or changing a local passphrase cannot invalidate a copied vault key.
- **Sign-in factors.** Storing a password and its OTP seed together simplifies sign-in and concentrates risk. Keep separate factors for accounts that require independent protection. Software passkeys can travel with the encrypted export. Sites requiring hardware attestation may reject them.
- **Deletion.** A deleted login may remain in previous revisions, provider backups, public transactions and exported files. If a secret leaks, replace it at the issuing service.

### What an observer could establish

A repository operator might see a large update shortly after a user signs in to GitHub. A chain observer might see two updates sharing a parent and a later revision joining them. Neither observation identifies the password. Repeated observations can still reveal activity patterns. Encryption protects the contents of a record while leaving the storage system enough information to handle it.

A more serious case arises if a second browser with a valid key writes a misleading change. Its signature verifies. That fact proves that someone with signing authority signed that history. It does not decide whether the user intended the change or whether the website accepted it. Per-device attribution would require a different design, such as separately authorized signing keys and a way for readers to learn which devices have been revoked.

## A recovery rehearsal

Use a second browser profile while the original is still working. Keep the original available until the comparison is complete. This rehearsal tests whether the parts of a backup work together.

1. **Make a recognizable change.** Save a disposable login with a unique label. Record the label and time somewhere outside the vault. No real password is needed.
2. **Wait for remote evidence.** In GitHub mode, wait for verified sync. In wallet mode, check the intended network and completed publication. Record which copy should contain the test entry.
3. **Prepare independent access.** Locate the portable key and an encrypted export. Confirm that the provider’s own login and second factor remain available if the original browser disappears. A GitHub recovery method stored only in that same repository creates a circular dependency.
4. **Restore into an empty profile.** Set local protection and choose the restore flow for the existing vault. Use the matching key and records. Look for the disposable login and a recent known revision. If either is missing, pause before writing anything back.
5. **Test the fallback.** Restore the dated export separately and compare its most recent entry with the export time. A missing later change is expected. A missing earlier change deserves investigation.

### If the rehearsal fails

Keep the working profile intact. Establish whether the problem is provider access, a mismatched key or a stale copy. A rejected token affects retrieval. A signature failure concerns the supplied snapshot and its binding. A successful restore with missing recent entries points to a different question about completeness. Creating a new vault at the same location can make diagnosis harder.

## Scope and evidence

This paper compares the [Chrome 0.5.0 release](https://github.com/lousydropout/keyvault/tree/v0.5.0/browser-extension) with the [0.6.1 storage design](../plans/github-storage.md). The mobile and agent previews have separate security boundaries. Mobile transfers use files. The agent host grants limited provider reads and has no general login retrieval interface.

The [technical paper](technical-paper.md#verification) lists reproducible checks and their limits. These documents describe the design and implementation. They do not constitute an independent audit. See the [privacy policy](../../PRIVACY.md) for permission and data handling details.


### Respond to the authority that was lost

**Repository token.** Revoke it at GitHub, review repository activity and compare a known good copy before reconnecting. A token with write access can delete or replace a file. With the original key still private, an attacker may replay a signed older file but cannot produce a fresh valid signature for arbitrary edits.

**Portable key and records.** Assume that the contents can be read offline. Secure the email and provider accounts used for recovery first. Replace exposed passwords at their issuers, re-enroll affected OTP seeds and remove compromised passkey registrations. Keep replacements in a vault with fresh key material. Changing only the browser prompt interval has no effect on the copied data.

**Unlocked computer.** Treat the local copies and any accessible authorization tokens as exposed until the scope is understood. Secure the device and revoke affected sessions from a trusted one. The ability to act as an unlocked user can be as consequential as downloading an export.

### Open design questions

Independent witnesses for the newest checkpoint could improve rollback detection after total device loss. A witness would add availability requirements and could learn update timing. Separate device signing keys could improve attribution, but recovery would then have to include a trustworthy list of authorized devices. Neither mechanism can make a previously copied password secret again. These are possible extensions to the design described here.
