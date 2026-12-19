# Keyvault 0.7.0 preview

This is a release candidate for Chrome and Brave. [Check the installed version](../../README.md#start-here) before following these steps.

## Before opening the updated extension

1. Finish syncing each browser. Save the vault key and a fresh encrypted login export separately. Keep the original installation and a working way to access your storage account.
2. **The first connected GitHub sync upgrades existing 0.5.0 vaults automatically.** It can start as soon as you unlock the panel. Update every browser sharing that repository. Version 0.5.0 cannot read the upgraded history.
3. For an unpacked install, [reload the existing extension in place](../../README.md#upgrading-an-unpacked-extension). Check its ID, your latest logins in **Vault → All sites** and the destination in **Sync**. Stop if the profile appears empty or the repository is unexpected.

## What changed

- **Sign-in.** Vault opens on the current site. Check the destination before filling. Save additional fields such as a tenant ID, test their mappings and choose whether to link another site. Compatible passkey requests can open an approval window while the panel is closed.
- **Imports.** Preview Chrome or Brave CSV entries and resolve conflicts before saving. Delete plaintext files after checking the import. Authenticator transfer has its own review screen.
- **Storage.** Use GitHub or S3-compatible storage as primary and add separate S3 backups. Quick checks compare history. Deep verification reads the remote files. Provider charges can apply. Wallet publication still requires approval.
- **Recovery.** Save a checkpoint per destination. A separate encrypted connections file can carry provider credentials. Keep it apart from the vault key. Test recovery in a fresh profile before retiring the original.
- **Notes and messaging.** Cloud vaults can sync secure notes, site icons and encrypted contacts. Verify a contact’s fingerprint independently before sending. The login export omits these records and message keys.

## Limits to remember

Generate HOTP codes on one device and sync before switching. Offline devices can issue the same code. A recovery code alone cannot rebuild a cleared browser. Experimental Drive connections are unavailable in this build.

Read the [illustrated guide](../guide/keyvault-user-guide.md), [privacy policy](../../PRIVACY.md) and [test evidence and outstanding checks](chrome-0.7.0.md).
