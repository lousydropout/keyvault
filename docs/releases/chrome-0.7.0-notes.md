# Keyvault 0.7.0 release notes

Chrome and Brave release preview · [Check your installation](../../README.md#start-here) · [Browser guide](../guide/keyvault-user-guide.md) · [PDF](../../output/pdf/keyvault-user-guide.pdf)

Earlier test packages may lack the latest [keyboard and layout fixes](../reviews/0.7.0-docs-final.md). Check the [Store listing](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo) for the available version. The [0.5.0 guide](https://github.com/lousydropout/keyvault/blob/v0.5.0/docs/guide/keyvault-user-guide.md) covers the previous release.

## Before opening the updated panel

**The first connected sync can upgrade a 0.5.0 GitHub repository automatically, even without an edit or after a restore.** Version 0.5.0 cannot sync or restore the upgraded history.

1. Finish syncing every browser in the old version. In **Settings**, save **Download vault backup** and **Export encrypted JSON** separately. Confirm both downloads and keep access to the provider outside the vault. Keep profiles with pending edits intact.
2. Close the panels. Keep each [Store installation](../../README.md#updating-a-web-store-installation) in its original profile and let Chrome update it automatically. Review any permission prompt. Check **Details** for version 0.7.0 and Store ID `mgdcnfdccekpbegddnhalbibogjohfoo`. For an [unpacked extension](../../README.md#upgrading-an-unpacked-extension), reuse its original folder, profile and ID. For experimental Drive profiles, verify another supported copy in the earlier build first.
3. Wait for all browsers sharing that vault to update. If migration already happened, stop editing in 0.5.0 and preserve any pending edits in their original profiles. A remembered unlock can start sync as soon as the panel opens. Check **Vault → All sites**, **Sync** and the exact destination. Resolve conflicts and verify recent changes. If an expected vault looks empty, the destination changed or a history check fails, stop and preserve the original copies. [GitHub upgrade details](../guide/keyvault-user-guide.md#upgrade-github-storage).

## What changed

- **Finding logins.** Vault opens on **This site**. Check the hostname before filling, especially on subdomains. Fill another site once or explicitly link it. Map additional fields and use **Test fields** to preview their targets.
- **Passkeys.** Review requests in the panel or a separate window. Registration and sign-in respect tenant boundaries on shared hosting. The popup rechecks site access through delivery. Changing access to **On click** blocks a pending approval and another request on the still-open tab.
- **Authenticators.** Preview QR transfers. Keyvault rejects malformed algorithm settings. Closing the login card or locking before HOTP counter reservation cancels generation. A completed reservation stands, and copying the displayed code again leaves the counter unchanged. Use one generator and sync before switching devices. Offline copies can issue the same code. Cloud conflict resolution keeps the highest verified counter for the same factor. A mobile file import flags a changed counter and keeps the existing entry. Check the counter before relying on a transferred login.
- **Imports.** Review Chrome or Brave CSV conflicts before confirming. Delete the plaintext CSV afterward. Choosing an encrypted login JSON file imports immediately and skips existing matches. Keyvault rejects unsupported or incomplete structured files as a whole to prevent a partial password-only import. Older encrypted CSV-only files still work.
- **Cloud storage.** Choose GitHub or S3-compatible primary storage. Add separate S3 backups under **Sync → Additional backups**. Cloud vaults also support **Tools → Secure notes** and optional site icons. Wallet publication remains manual.
- **Local storage.** After a successful GitHub or S3 sync, Keyvault keeps the latest version of each login, note and site icon in this browser, along with deletion markers and unsynced changes. Older encrypted versions remain in remote history. Hiding icons keeps their images. To free space, remove an icon in **Edit login** and sync. Some changes and backups require downloading earlier batches again.
- **Backup checks.** If you have multiple S3 backups, match the numbers in **Additional backups** to the verification report. Check the URL each time because removing a backup can change the numbering. Under **Sync → Verify backups**, a quick check can reuse previous results. **Back up now** checks numbered originals even when a grouped copy is readable. A missing or damaged original stops the update. Deep verification reads the remote history. Recovery rehearsal checks the original key and encrypted connections file against the destinations. Storage requests may cost money.

## Locking and review controls

- The five-minute lock counts time asleep. Unlock again after the deadline or if the clock moves behind your last activity. Reads started in a previous session are discarded. Closing an editor or CSV preview releases more decrypted data from memory. Secure erasure cannot be guaranteed.
- Leaving the login editor or a CSV or JSON import cancels a pending write until browser storage takes over. Check the result before retrying. Collapsing CSV export requires fresh confirmation. Import errors and diagnostic logs expose fewer details.
- Locking leaves already-filled fields, the system clipboard and browser-owned Save dialogs in place. Cancel an open Save dialog separately.
- When you edit **Browser protection** again, the previous success notice clears. If you deny screen-lock access, the earlier setting stays in effect and **Cancel** remains available.
- Screen reader descriptions explain what a CSV, vault key, sync connections file or setup QR code can reveal. After an incorrect passphrase, the field clears and regains focus for another attempt.
- Keyboard focus stays on **Fill** while the current step runs. The result tells you whether to continue on the site or check the filled fields. When removing a backup, focus starts on **Cancel**. Escape returns to **Remove backup**.
- Short panels keep **Deny** and **Use browser instead** visible during passkey review. **Generate code** and **Next code** have more space above **Show setup QR** on HOTP logins. Logout starts at the warning and keeps **Cancel** visible. Approval and logout still require confirmation.
- Passkey errors stay visible when you retry in a short panel. Check the passphrase or, if none is requested, the selected account. Login and note deletion start on **Cancel** and support Escape. In very narrow panels, **Cancel** appears above **Confirm delete**. Screen reader descriptions include deletion warnings and the number of unsynced changes at logout.
- Search and failed unlock return focus to their fields. **Searching login notes…** appears while an otherwise empty search is pending. If the lookup fails, other matches remain available. **No matches outside notes** means the search is incomplete.
- At high zoom, authenticator errors scroll into view. Denying camera access returns focus to **Camera**. Narrow panels stack the password generator options and keep **Deny** on one line even before you unlock a passkey request.
- Fields and selected filters have stronger contrast. On narrow panels the HOTP **Next counter** field gets a separate row and the S3 example wraps below the field. Scanner help points to **Settings → Import and export → Transfer authenticators**.

## Wallet updates

- During wallet setup, **Back** from key import returns focus to the import button. Under **Sync → Manual uploads**, screen reader labels identify the destination for **Open** and **Push**.
- A network outage can hide an existing account. Retry discovery before creating a key. **Vault → Refresh from chain** checks enabled networks. **Refresh status** checks upload destinations.
- A manual GitHub backup can have more files than the chain has entries. Backup and restore now account for the order of confirmed entries and repeated pending snapshots. Check the recovered logins. Moving to GitHub or S3 carries saved and pending logins forward. Older mixed encrypted records remain readable.
- The wallet site shows a short explanation after a rejected request. After an interruption, the extension keeps the saved publication and pending edits. It checks the receipt independently of the wallet site. [Check the original transaction](../guide/keyvault-user-guide.md#recover-an-interrupted-publication) before trying again. A confirmed transaction can be recovered without broadcasting it again. Later edits can still be pending.

## Keep a way back in

**Download vault backup** saves unencrypted key material. Keep it separate from the records. Save a checkpoint per destination and keep independent provider access. The encrypted connections file can carry credentials. A login export includes sign-in methods but omits standalone notes, site icons, earlier messaging records, provider settings and history. [Test recovery in a fresh profile](../guide/keyvault-user-guide.md#restore-access).

**Lock vault** keeps the profile. Confirming logout clears local data, including unsynced edits. A browser recovery code resets a forgotten passphrase only on that intact profile. If every usable profile and matching key is lost, the encrypted records cannot be recovered through Keyvault. A key alone cannot reconstruct missing records.

## Scope

OpenPGP messaging, contact management, page detection for messages, Shamir recovery, Google Drive, CLI and native helpers are outside 0.7.0. Existing encrypted messaging records in vault history remain supported for preservation during sync and recovery. Wallet-only contacts stay local and are lost on logout. The [mobile preview](../../mobile/docs/user-guide.md) is a separate app with manual transfers.

[Privacy policy](../../PRIVACY.md) · [Release status and remaining checks](chrome-0.7.0.md)
