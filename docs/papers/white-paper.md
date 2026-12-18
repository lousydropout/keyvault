# Keyvault white paper

**Who controls a portable password vault?** · Chrome 0.5.0 · December 2026

[Read online](https://www.blockchainkeyvault.com/papers/white-paper) · [PDF](../../output/pdf/keyvault-white-paper.pdf) · [Interactive demo](https://www.blockchainkeyvault.com/how-it-works) · [Mathematics](mathematics.md) · [Technical paper](technical-paper.md) · [User guide](../guide/keyvault-user-guide.md)

## Abstract

A password manager has to answer two different questions. Who can read a saved login? Who can give you a copy when your laptop is gone? Keyvault separates those decisions. The extension encrypts records locally. The user keeps the decryption key and chooses where the encrypted records live. A private GitHub repository supports ordinary two-way sync. A wallet can instead publish encrypted updates to Astar or Base.

This arrangement makes recovery possible without a Keyvault account. It also puts the burden of keeping a usable key and a recent copy on the user. The most important test is whether a second browser can recover a recent login while the first browser still works.

## Design goals

1. **Work through an outage.** Once set up, a local vault should still let the user find a login and save a change while the remote service is unavailable.
2. **Make storage replaceable.** Users should be able to keep an independent encrypted export and move a wallet vault to a private repository.
3. **Make a conflict visible.** Two offline browsers may edit the same account. A clock alone cannot tell which password the website accepted.
4. **Keep authorization specific.** Selecting a login, approving a passkey, writing a repository file and publishing a wallet transaction are separate decisions.

## One login, two storage choices

Imagine Sam changes a password on a laptop before a trip. The new password works immediately from that browser. Whether it will work from a second computer depends on the next step.

| Decision | Private GitHub repository | Wallet publication |
|---|---|---|
| Who accepts writes? | GitHub checks repository access. Keyvault also verifies the signed snapshot. | The account authorizes a transaction. The contract stores strings under the sender. |
| When is the change available? | After successful sync, another unlocked panel can fetch the change. | After publication and confirmation, another browser can read the chain. An optional server can share pending edits earlier. |
| What can observers learn? | The provider can see account and repository information, sizes and timing. | Anyone can inspect the sender, network, fees, timing and published ciphertext. Versioned records also expose linkage. |
| What can go wrong? | Access can expire. History can be removed or rolled back. | Transactions can fail or cost more than expected. Historical data may stay public indefinitely. |

In GitHub mode, Sam checks **Verified on GitHub** before leaving. In wallet mode, Sam checks the transaction and the extension’s pending count. A local save or a successful transfer to the optional server alone cannot establish that the change is on-chain.

## Recovery is a separate product feature

The browser passphrase protects a particular local copy. Its recovery code can reset access while that profile still has its protected data. A new profile needs the original vault key file and a source of encrypted records. A GitHub token authorizes an API request. It cannot reconstruct a lost encryption key.

For example, Sam can set a different passphrase in a second profile, authorize the same repository and select the original vault key file. Keyvault verifies the file from GitHub and reconstructs the logins. Sam checks the changed password before clearing anything. If GitHub is unavailable, a separately stored encrypted export provides another copy as of its export date.

### Who controls access?

GitHub can deny a download or revoke a token. It does not have the vault secret from hosting the signed snapshot. Conversely, a person who already has the ciphertext and master backup can decrypt the data offline, even after the owner revokes GitHub access. The backup secret also derives the signing key. A separate repository credential is still needed to put new signed data in the private repository.

**A key file is a secret.** Anyone with the file and matching records can decrypt them. Keep it outside the repository, separate from the export, and keep another way to access GitHub. Keyvault has no administrator reset that can replace a lost vault secret.

## Trust and limits

- **Browser and device.** The design assumes trustworthy extension code, a trustworthy browser and a device the user controls. Malware in an unlocked profile may read secrets. Longer unlock periods extend that exposure. With no passphrase, anyone able to use the profile can open the vault.
- **Remote history.** A signature authenticates a particular snapshot. A provider can still withhold a newer snapshot. An existing browser remembers a checkpoint. A clean restore has no independent memory of the latest state. Keep dated exports and compare recent changes.
- **Shared authority.** Browsers with the same backup secret can sign for the same vault. A signature cannot identify which browser made a change. Revoking a token or changing a local passphrase cannot invalidate a copied vault key.
- **Sign-in factors.** Storing a password and its OTP seed together simplifies sign-in and concentrates risk. Keep separate factors for accounts that require independent protection. Software passkeys can travel with the encrypted export. Sites requiring hardware attestation may reject them.
- **Deletion.** A deleted login may remain in previous revisions, provider backups, public transactions and exported files. If a secret leaks, replace it at the issuing service.

## Scope and evidence

This paper describes the [Chrome 0.5.0 source](https://github.com/lousydropout/keyvault/tree/v0.5.0/browser-extension). The mobile and agent previews have separate security boundaries. Mobile transfers use files. The agent host grants limited provider reads and has no general login retrieval interface.

The [technical paper](technical-paper.md#verification) lists reproducible checks and their limits. These documents describe the design and implementation. They do not constitute an independent audit. See the [privacy policy](../../PRIVACY.md) for permission and data handling details.
