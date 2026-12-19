# Keyvault 0.7.0 release notes

Chrome and Brave release preview · [Check your installation](../../README.md#start-here) · [Browser guide](../guide/keyvault-user-guide.md) · [PDF](../../output/pdf/keyvault-user-guide.pdf)

These notes include the authentication, backup, file import, wallet, interface and session fixes merged after the superseded test build `f94237b`. See the [documentation review](../reviews/0.7.0-documentation.md#before-submission) for build status.

## Before the first unlock

**The first connected sync can upgrade a 0.5.0 GitHub repository automatically, even without an edit or after a restore.** Version 0.5.0 cannot sync or restore the upgraded history.

1. Finish syncing every browser in the old version. In **Settings**, save **Download vault backup** and **Export encrypted JSON** separately. Confirm both downloads and keep access to the provider outside the vault. Keep profiles with pending edits intact.
2. Close the panels and update every browser sharing that vault. For an [unpacked extension](../../README.md#upgrading-an-unpacked-extension), keep the original folder path, browser profile and extension ID. Keep Store installations on the Store update path. For experimental Drive profiles, use the earlier build to verify another supported copy before changing versions.
3. Unlock and check **Vault → All sites**, **Sync** and the exact destination. Resolve conflicts and verify recent changes. If an expected vault looks empty, the destination changed or a history check fails, stop and preserve the original copies. [GitHub upgrade details](../guide/keyvault-user-guide.md#upgrade-github-storage).

## What changed

- **Finding logins.** Vault opens on **This site**. Check the hostname before filling, especially on subdomains. Fill another site once or explicitly link it. Map additional fields and use **Test fields** to preview their targets.
- **Passkeys.** Review requests in the panel or a separate window. Registration and sign-in respect tenant boundaries on shared hosting. The popup rechecks site access through delivery. Changing access to **On click** blocks a pending approval and another request on the still-open tab.
- **Authenticators.** Preview QR transfers. Keyvault rejects malformed algorithm settings. Closing the login card or locking before HOTP counter reservation cancels generation. A completed reservation stands, and copying the displayed code again leaves the counter unchanged. Use one generator and sync before switching devices. Offline copies can issue the same code even though conflict resolution keeps the highest verified counter for the same factor.
- **Imports.** Review Chrome or Brave CSV conflicts before confirming. Delete the plaintext CSV afterward. Choosing an encrypted login JSON file imports immediately and skips existing matches. Keyvault rejects unsupported or incomplete structured files as a whole to prevent a partial password-only import. Older encrypted CSV-only files still work.
- **Cloud storage.** Choose GitHub or S3-compatible primary storage. Add separate S3 backups under **Sync → Additional backups**. Cloud vaults also support **Tools → Secure notes** and optional site icons. Wallet publication remains manual.
- **Backup checks.** Under **Sync → Verify backups**, a quick check can reuse previous results. **Back up now** checks numbered originals even when a grouped copy is readable. A missing or damaged original stops the update. Deep verification reads the remote history. Recovery rehearsal checks the original key and encrypted connections file against the destinations. Storage requests may cost money.

## Locking and review controls

- The five-minute lock counts time asleep. Unlock again after the deadline or if the clock moves behind your last activity. Reads started in a previous session are discarded. Closing an editor or CSV preview releases more decrypted data from memory. Secure erasure cannot be guaranteed.
- Leaving the login editor or a CSV or JSON import cancels a pending write until browser storage takes over. Check the result before retrying. Collapsing CSV export requires fresh confirmation. Import errors and diagnostic logs expose fewer details.
- Locking leaves already-filled fields, the system clipboard and browser-owned Save dialogs in place. Cancel an open Save dialog separately.
- Short panels keep **Deny** and **Use browser instead** visible during passkey review. Logout starts at the warning and keeps **Cancel** visible. Approval and logout still require confirmation.
- Passkey errors stay visible when you retry in a short panel. Check the passphrase or, if none is requested, the selected account. Login and note deletion start on **Cancel** and support Escape. Screen reader descriptions include deletion warnings and the number of unsynced changes at logout.
- Search and failed unlock return focus to their fields. **Searching login notes…** appears while an otherwise empty search is pending. If the lookup fails, other matches remain available. **No matches outside notes** means the search is incomplete.
- Fields and selected filters have stronger contrast. On narrow panels the HOTP **Next counter** field gets a separate row and the S3 example wraps below the field. Scanner help points to **Settings → Import and export → Transfer authenticators**.

## Wallet updates

- A network outage can hide an existing account. Retry discovery before creating a key. **Vault → Refresh from chain** checks enabled networks. **Refresh status** checks upload destinations.
- A manual GitHub backup can have more files than the chain has entries. Backup and restore now account for the order of confirmed entries and repeated pending snapshots. Check the recovered logins. Moving to GitHub or S3 carries saved and pending logins forward. Older mixed encrypted records remain readable.
- After an interruption, the extension keeps the saved publication and pending edits. It checks the receipt independently of the wallet site. [Check the original transaction](../guide/keyvault-user-guide.md#recover-an-interrupted-publication) before trying again. A confirmed transaction can be recovered without broadcasting it again. Later edits can still be pending.

## Keep a way back in

**Download vault backup** saves unencrypted key material. Keep it separate from the records. Save a checkpoint per destination and keep independent provider access. The encrypted connections file can carry credentials. A login export includes sign-in methods but omits standalone notes, site icons, earlier messaging records, provider settings and history. [Test recovery in a fresh profile](../guide/keyvault-user-guide.md#restore-access).

**Lock vault** keeps the profile. Confirming logout clears local data, including unsynced edits. A browser recovery code resets a forgotten passphrase only on that intact profile. If every usable profile and matching key is lost, the encrypted records cannot be recovered through Keyvault. A key alone cannot reconstruct missing records.

## Scope

OpenPGP messaging, contact management, page detection for messages, Shamir recovery, Google Drive, CLI and native helpers are outside 0.7.0. Existing encrypted messaging records in vault history remain supported for preservation during sync and recovery. Wallet-only contacts stay local and are lost on logout. The [mobile preview](../../mobile/docs/user-guide.md) is a separate app with manual transfers.

[Privacy policy](../../PRIVACY.md) · [Release status and remaining checks](chrome-0.7.0.md)
