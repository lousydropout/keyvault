# Proposal for GitHub as primary vault storage

**Status** — Design only. In v0.3.3, GitHub accepts manual encrypted uploads. The extension compares file counts and has no GitHub restore flow. Keep an encrypted export and its vault key separately.

## User experience

1. Choose **GitHub** as the primary store. Create a local vault without a wallet, or import an existing vault backup.
2. Select **Connect GitHub**. Choose an existing dedicated private repository or explicitly approve creation of a new one. Show the account, repository and permissions before the first upload. Never fall back to a public repository.
3. Show **Saved locally**, **Uploading**, **Verified on GitHub** or **Needs review** for each pending edit. Keep local changes when offline or when access expires. An optional blockchain destination should track its own confirmations.
4. To restore, sign in to GitHub on another device and supply the independent vault backup. Verify the vault identity and encrypted history before importing. Keep GitHub account recovery methods outside the vault.

## Integrity without branch rules

- Restrict ongoing access to the selected repository. Keep any elevated permission for [repository creation](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user) separate from normal sync. Verify repository identity and privacy before writing. Never commit tokens, private vault keys, plaintext account names or site URLs.
- Reuse Keyvault’s signed encrypted revisions and parent links. Store each revision once by ID. Publish a signed manifest binding the vault identity to those revisions and the previous manifest. Advance the branch only by fast-forward. When another writer wins, fetch and reconcile before retrying.
- Verify the resulting history by reading it back. Keep the last verified manifest hash in encrypted storage on each device. Treat missing history, a diverging branch or invalid signatures as a reason to pause. Keep both versions when two devices edit the same item.
- No GitHub ruleset is required. A repository administrator can still remove history. A fresh device can verify signatures but needs a recent trusted checkpoint from a backup or another device to detect a rollback past that checkpoint. Keep independent backups.

Before enabling this option, test a full restore without a wallet, concurrent edits, offline retries, revoked access, a repository made public, and valid older history presented to a returning device. Handle existing numbered GitHub files through an explicit import with a preview. Leave the original files untouched.
