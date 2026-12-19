# Keyvault user guide

Chrome and Brave **0.7.0 release preview** · [PDF](../../output/pdf/keyvault-user-guide.pdf) · [Release notes](../releases/chrome-0.7.0-notes.md) · [Privacy](../../PRIVACY.md)

> **Release preview.** Using 0.5.0? Follow the [0.5.0 guide](https://github.com/lousydropout/keyvault/blob/v0.5.0/docs/guide/keyvault-user-guide.md).
>
> **Read before upgrading.** Finish syncing every browser, save the original vault key and export the logins separately. Update all browsers sharing a 0.5.0 GitHub vault before opening the new panel. The first connected sync can [upgrade the repository](#upgrade-github-storage) automatically. Version 0.5.0 cannot read it afterward.

[Setup](#set-up-your-vault) · [GitHub](#connect-a-private-repository) · [S3](#use-s3) · [Logins](#save-and-fill-logins) · [Codes](#add-an-authenticator) · [Passkeys](#use-a-passkey) · [Backups](#back-up-your-passwords) · [Sync](#sync-between-browsers) · [Logout](#lock-or-log-out) · [Restore](#restore-access) · [Blockchain](#publish-to-a-blockchain)

## Find the right starting point

- **New browser, existing vault?** Keep the working device signed in. Set up local protection here, then [restore access](#restore-access). If you have the key and an encrypted connections file, [restore the connections together](#move-sync-connections-to-another-device).
- **Already using Keyvault?** [Check your copies](#verify-backups-in-the-extension) before clearing a device. [Add a backup](#add-backups-without-changing-primary-storage) to keep the current primary.
- **Changing password managers?** Create or restore the destination first. Then [preview browser passwords](#import-passwords-from-chrome-or-brave) and [transfer authenticators](#move-from-google-authenticator-or-authy) separately.

### What you need to recover

| What happened | What you need |
| --- | --- |
| Forgot the local passphrase | This profile’s intact data and its current recovery code. Select **Use recovery code** at unlock. |
| Lost the browser or logged out | Original vault key, accessible encrypted records and provider access. Bring the latest signed checkpoint for that location. |
| Primary unavailable | Use the original key, a separate S3 backup, its access credentials and its checkpoint. A connections file alone cannot replace missing records. |
| Only a login export remains | Import into a vault using the matching key. The file omits standalone notes, icons, provider settings and history. |
| Replacing a phone | A [mobile backup](../../mobile/docs/user-guide.md#back-up-and-restore-your-vault) and that file’s full mobile recovery code. |

> **A key file contains no logins.** If every copy of the records is gone, a key cannot recreate them. If every matching key and usable profile is gone, nobody at Keyvault can decrypt the records for you. Save independent ways to recover your storage account and individual websites. Try a restore before you need it.

## Set up your vault

Open the side panel to work with logins. Choose a private GitHub repository, an S3-compatible bucket or a public blockchain for your encrypted records. The examples in this guide use fictional accounts.

![Choose your storage in Keyvault](images/storage.png)

### Open the side panel

Check **Details** in `chrome://extensions` or `brave://extensions` before opening **Extensions → Keyvault Password Manager**. If the ID changes or the vault looks empty, stop. Check the original browser profile and installation. Each ID has separate storage.

**Web Store.** Check the [listing](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo) for the available version. Chrome [updates automatically](https://developer.chrome.com/docs/extensions/develop/concepts/extensions-update-lifecycle). In **Details**, look after `?id=` in the address bar. The Store ID is `mgdcnfdccekpbegddnhalbibogjohfoo`. Keep the installed copy and review any new permission prompt. Avoid uninstalling or loading a ZIP over a Store copy.

**Unpacked.** For a first install, extract a trusted ZIP to a permanent folder. Turn on **Developer mode**, choose **Load unpacked** and select the folder with `manifest.json`. For updates, [reuse the original folder](../../README.md#upgrading-an-unpacked-extension).

### Protect this browser

![Passphrase setup with the recovery code hidden](images/protect.png)

- **Passphrase** (recommended). Choose [when to ask](#lock-or-log-out). Enter at least 15 characters twice, save your recovery code outside the profile, check the box and choose **Encrypt local vault**. If setup stays open, check that both entries match, meet the minimum length and that you acknowledged saving the code.
- **No passphrase**. Read the warning, check the box and choose **Continue without passphrase**. Anyone using this profile can open the vault. There’s no local recovery code.

### Choose your next step

For a bucket, choose [Use S3](#use-s3). For a fresh GitHub vault, choose **Use GitHub → New vault**. If your vault is already on GitHub, choose **Use GitHub → Restore** and follow [Restore access](#restore-access). For a wallet, see [Publish to a blockchain](#publish-to-a-blockchain).

**Find a command.** Open **Vault** to browse and **Sync** to check changes. **Tools** offers **New login** and, with GitHub or S3, **Secure notes**. In **Settings**, browser protection appears first. Expand the section you need with a click, Enter or Space. **Wallet and storage** only appears in wallet mode. Opening it checks network status.

If a previous version asks you to protect existing data, preserve the original installation. After setup, compare **Vault → All sites**, the storage account and any pending changes. Stop if an expected vault is missing.

## Connect a private repository

Create the repository before requesting a token. GitHub can only limit the token to a repository that already exists. Avoid forks and archived repositories.

![Repository access and permissions for one private vault](images/token.png)

### Prepare the repository

1. Choose **Use GitHub → New vault**. To move an existing blockchain vault, export it, turn off server sync, then choose **Settings → Wallet and storage → Move vault to GitHub**.
2. Enter a name such as **keyvault**. Spaces become hyphens. Choose **Create on GitHub**. On [GitHub](https://github.com/new), select your personal account, **Private** and **Add README**, then **Create repository**. You can also use a dedicated private repo you own.
3. Return to Keyvault, confirm the name and choose **My private repo is ready**.

**Already have a short-lived repository creation token?** Enter the name, expand **Advanced · Create via API** and choose **Use a creation token**. Enter the **One-time setup token**, choose **Connect GitHub** and check **Connected as** and the repository name before selecting **Create private repository**. When Keyvault confirms creation, revoke the setup token on GitHub. Continue below with a new token limited to the created repository.

### Give access to one repository

1. Select **Create a token on GitHub**. On the [fine-grained token form](https://github.com/settings/personal-access-tokens/new), set a name, owner and expiration. Choose **Only select repositories** and select just the vault repo.
2. In the repository permissions, use **Add permissions** to select **Contents**. Set **Contents** to **Read and write**. Leave **Metadata** read-only and **Administration** off. Check for two repository permissions and zero account permissions.
3. Select **Generate token**. Paste it into **Repository token**, select **Connect GitHub**, verify the owner and name, then **Check repository**.
4. Choose **Download vault backup**. Save the file outside GitHub, then choose **Create GitHub vault** or **Switch to GitHub**.

Before creating or switching vaults, check the owner and repository. Choose **Cancel** if either is wrong. After setup, open **Sync** and check for **Verified on GitHub**. Canceling setup leaves any repository you already created on GitHub. If the repository already holds your vault, use [Restore](#restore-access) with the original key.

The release package uses repository tokens. Keep GitHub sign-in and recovery methods available outside Keyvault.

> **No new tab?** Choose **Copy link**, open a new tab and paste the address. Or go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.

## Use S3

S3-compatible storage is available in 0.7.0. You can use it without a wallet or Keyvault account.

1. Protect this browser, then select **Use S3**. Choose **Create**. To recover an existing vault, use **Restore** instead.
2. Select **Download vault backup**. Check that you have the file and store it separately from the remote data. This file contains the private vault key. It cannot recreate missing records.
3. Follow the provider steps below. Allow the storage host when the browser asks. Once connected, open **Sync** and check for **Verified on S3**.
4. Add a test login, let it sync and choose **Sync → Restore on another device → Download checkpoint**. Save that small file independently. Test restore in a fresh browser profile before relying on the new location.

### S3-compatible storage

1. Create a private bucket, block public access and choose a dedicated path. Enable versioning if available. Keyvault cannot check the bucket policy.
2. Use dedicated credentials with `s3:GetObject` and `s3:PutObject` under `<prefix>/keyvault-v1/*`. No delete permission is needed. On AWS a missing manifest can return 403 unless the caller has [ListBucket](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html). A dedicated bucket limits the impact of allowing listing. Keyvault stops on 403.
3. Enter the HTTPS bucket URL, including the prefix. For example, use `https://my-bucket.s3.us-east-1.amazonaws.com/personal` and signing region `us-east-1`, or `https://objects.example.com/my-bucket/personal` and your provider’s region. Use the final endpoint without query parameters, redirects, spaces or encoded paths. Save the exact URL and region for restore.
4. Check the host. Enter the access key ID and secret. For temporary credentials also supply the session token. Select **Create S3 vault**.

The service must support Signature V4, strong ETags and [conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html). Before the first vault upload, Keyvault writes a small test object under `checks/` and expects HTTP 412 on conflicting writes. For a 403 on this check, verify that the key can both read and write test objects. AWS requires both permissions to evaluate `If-Match`. Keep `manifest.enc` and the entire `objects/` directory together. Deleting older batches can break restore.

**Moving from a Drive preview?** Before upgrading, use the earlier build to sync and verify another copy, save your key and export the vault. Drive sync and restore are unavailable in 0.7.0. Removing a backup connection leaves remote files in place. Keep your original profile until a second profile can restore.

### Add backups without changing primary storage

**Sync** opens with your primary storage expanded. You can see backup status even while the other sections are collapsed. Green means up to date, gray means off, blue indicates a check in progress and amber flags pending changes or a problem. Read the status text for details.

For example, keep GitHub as the place where devices exchange changes and store extra encrypted copies on separate S3 destinations.

![S3 Backup 1 and S3 Backup 2 both show revision 1 and Up to date](images/backups.png)

1. Open **Sync**, check that the primary has finished syncing, then expand **Additional backups**. **Move to S3** switches the primary, so leave that button alone for this setup.
2. Choose **Add S3 backup**. Enter a separate bucket or prefix and credentials as described above. Select **Save and back up**. For another backup, repeat with a different bucket or prefix.
3. With multiple copies, match **S3 Backup 1**, **S3 Backup 2** and so on to their URLs. Check the revision and time. **Up to date** means the copy matches the last verified primary history, including deletions. Keep the panel open and unlocked. Pending edits and conflicts must sync to the primary first.
4. For each destination, open **Manage backup → Download backup checkpoint** after syncing important changes. Keep the latest checkpoint for each location and your original vault key file outside the remote storage. The key works across these copies. A checkpoint is specific to its location.
5. Test a restore in a fresh browser profile. Choose **Use S3 → Restore**, then supply your key file, the matching checkpoint and storage access. The restored copy becomes that profile’s primary. Pause other writers before continuing there so the histories stay together.

**If a backup fails**, the primary and other destinations continue independently. Automatic retries follow successful primary sync. **Back up now** checks the numbered originals even if a group is readable. A missing or damaged original stops the update. Preserve all copies and recover the original before retrying. Automatic backups can reuse previously verified data. For expired credentials choose **Manage backup → Update access**, enter the replacement credentials and select **Verify and save**. Check for **Up to date** on that destination. If the remote history went backwards or contains different or newer changes, Keyvault stops that backup. Check the remote copy separately before choosing a fresh destination.

Under **Manage backup → Remove backup**, focus starts on **Cancel**. Press Escape to return to **Remove backup** without changing anything. **Stop backing up** forgets the connection in this profile. Remote files remain. Recheck the URL before your next action because the remaining copies can be renumbered. After a single-provider restore, reconnect backups or [import the connections file](#move-sync-connections-to-another-device). Use a single browser for initial setup. Backups add redundancy and share the same vault key. Protect that key separately.

### Verify backups in the extension

Unlock a GitHub or S3 vault and open **Sync → Verify backups**. Use **Check type** to choose a check. Select **Run quick check** or **Run deep verification** and keep the panel open until the report appears.

For **Recovery rehearsal**, select the original **Vault key file** and the matching **Encrypted sync connections** file, then choose **Run recovery rehearsal**. Changing check type clears the selected files. If a file is missing or rejected, confirm both came from the same vault and select them again. Keep your working profile intact.

Under **Scheduled deep verification**, choose **Daily**, **Weekly** or **Every 30 days**. When a deep check is due, it runs after sync while the panel is open and unlocked. Storage reads may cost money. **Off** stops future scheduled deep checks. An automatic check already in progress finishes, and quick checks continue after sync. During a manual check, wait for the report before changing the schedule.

![Deep backup check with two synthetic S3 destinations](images/verification.png)

### Read the verification report

The check selector controls the next run. The report shows the last completed check. The first column of numbers is your primary. Each remaining column is a backup, in the order shown under **Additional backups**. Compare the revision and item counts across each row. A zero means no items of that type. A dash means Keyvault could not verify the value. Open **Last verified by location** for the destination and the dates of previous checks.

| Check | What it verifies |
| --- | --- |
| Quick check | Reads the current indexes and checks ordered history against previously verified revisions. It reuses unchanged authenticated batches, so a missing remote object can go undetected. |
| Deep verification | Downloads and validates the remote histories with your unlocked vault key, including numbered originals even when grouped checkpoints are available. |
| Recovery rehearsal | Uses the original key file from **Settings → Vault backup** and the encrypted file from **Settings → Import and export → Export sync connections**. Both must cover the current vault and destinations. The extension rebuilds each remote history in memory using the supplied files, checks their checkpoints and compares with the current vault. |

**All backups match** requires at least one backup, the same ordered history on each destination and no pending local revisions. The comparison covers historical edits and deletions. The report counts passwords, passkeys, authenticators, secure notes and site icons. **Contacts** counts preserved records from earlier versions. There is no contact editor in 0.7.0. Matching counts alone cannot establish that the histories match.

**Needs attention** can mean a pending edit, an unreadable destination, an older copy, a changed history or a missing redundant file. Finish primary sync first. For a lagging copy choose **Back up now** in the report or under **Sync → Additional backups**. For a checkpoint mismatch, a different history or a backup ahead of the primary, preserve both copies and investigate before changing either. For an unreadable destination, check connectivity and provider access before retrying. The verifier performs no repairs.

A rehearsal leaves the active vault untouched. It tests recovery of the stored data in the current browser. Test a fresh profile separately to check that you can also sign in to your storage providers after losing a device.

With additional backups enabled, quick checks follow successful sync and backup attempts. Scheduling defaults to **Off**. A failed full read stays flagged until a full read succeeds, even after a successful quick check.

Checks read from your storage providers and may incur charges. The extension saves an encrypted summary locally. Verification does not write to remote storage. Normal sync and **Back up now** can still write changes.

### Switch, reconnect or restore

- **Switch** from GitHub or another cloud destination via **Sync → Change primary storage → Move to S3**. From a wallet, disable automatic server sync and open **Settings → Wallet and storage**. Sync first and stop editing on other devices. Moving copies this browser’s history, including earlier revisions, into a new destination. Wallet-only contacts stay local. The previous primary receives no further writes from this browser unless you explicitly configure it as a backup. Other configured backups continue. Other browsers still use the old location until you restore them from the new one. Download a fresh checkpoint for the new destination.
- **Reconnect** via **Sync → Disconnect or update access**. Choose **Disconnect S3**, enter fresh credentials for the original location, then choose **Reconnect S3**. Wait for **Verified on S3**. Pending edits stay in the browser. Revoke old credentials with the provider.
- **Restore** in a fresh profile via **Use S3 → Restore**. Choose the original vault key file and the latest checkpoint from this location. Use **Signed checkpoint (optional)**. If you have no receipt, you must explicitly choose **Restore without a checkpoint**. A valid older history can pass verification. Supply the same bucket URL, prefix and signing region. Select **Restore from S3** and allow access to that host. If the browser denies access, review its site permissions and retry. If the checkpoint fails or an object is missing or damaged, stop. Check the exact location, access and history. Preserve all copies and try a verified independent backup. Never bypass a mismatch to make the error go away. Verify your newest entries before clearing any working installation.

Disconnecting a storage account can leave browser site access in place. To restrict it in Chrome or Brave, open **Extensions → Keyvault → Details → Site access** and select **On click**. This affects other websites too. You may need to grant access again for sync or Fill.

While open and unlocked, the panel syncs after edits and checks every minute. A simultaneous edit to the same record may require a choice. Retry a stale write to load the other device’s changes. Interrupted uploads can leave unused files. Providers may charge for requests and retained versions. Keep independent encrypted exports.

## Save and fill logins

Open the sign-in page and verify the address before working with a password. The panel uses the active HTTPS site to find matching logins.

![New login form with a fictional account](images/add.png)

### Save a login

1. Open **Vault → New login**. Check **Website**, including the HTTPS address and exact sign-in hostname. Enter the username.
2. For an existing account, replace the generated password with the current one. For a new account, use the same generated password on the website and in Keyvault. Expand **Generator options** to adjust length and characters.
3. Add notes or an authenticator if desired. Choose **Add credential** and check **Vault → All sites**. If the button stays disabled, check the website, username and password. Choose **Cancel** to discard the draft. If you already changed the password on the website, make sure you have the new value before canceling.

**Generate** changes the masked password in the form. It leaves your clipboard alone. Use **Copy password** to copy the current value. If you generate again, the clipboard still holds the previous copy. Check that you use the same password on the site and in the saved login.

### Map additional sign-in fields

Save an account ID, tenant or other field with a login. For AWS IAM, open the regional sign-in page and check that **Website** matches its HTTPS address. Enter the IAM username and password in the usual places. Open **Additional fields** in **New login** or **Edit login**.

- **Detect fields on this page** lists new additional fields. Check only the ones you need, such as **Account ID or alias**. Keyvault uses the existing username and password inputs automatically. Their targets are under **Advanced field mappings** and don't count toward the additional field badge.
- **Test fields** highlights matched controls for three seconds and shows where each value would go. Test before applying your selection or after editing a mapping. You can leave values blank for the test. It checks the visible sign-in step without entering values, testing the password or submitting the form. For **No unique match**, check the current step and adjust the mapping if needed.
- **Apply selected** adds the chosen fields and recognized username and password targets to the draft. Existing mappings stay in place. Enter your account ID or alias under **Field value**. **Discard selection** leaves the draft unchanged.
- **Pick on page** lets you choose a target visually. Use **Add field** or open **Advanced field mappings** for **Map username** or **Map password**. Then choose **Pick on page** and click the highlighted input on the website. You can also pick again to correct an existing row. Press Escape on the page to cancel.
- **Match by** lets you enter an exact HTML ID or name, label, placeholder or autocomplete token. Enter the ID itself without a leading `#`. Editing a detected identifier replaces the other matching hints.

You can save up to 16 mappings per login. For a dropdown, enter the option's HTML value, which may differ from its visible text. For a checkbox, select the desired state. **Masked text** hides the value in the vault. A page can still read anything you fill. Turn off **Include when filling** for a value you only want to copy from the expanded login.

Save the login and choose **Fill**. Keyvault fills matching visible fields in the top-level page and leaves submission to you. It skips unclear targets. If the page changes, check the results and edit the mappings or copy individual values.

Mappings apply only to the primary HTTPS hostname and port. If you change the website, check the host beside **Move fields to** before moving any values. Other subdomains, added sites and one-time fills use the usual username and password rules. When you add another login for the same origin, **Use site mapping** copies the latest mapped login's labels, types and targets. Enter the new account's values separately. Run **Test fields** again before saving. If the site has changed, use **Pick on page** to correct the draft. If two fields still match, leave the mapping out and enter that value manually. Each login retains its own copy. Removing the last mapped login also removes the template.

### Fill or edit a login

![Two matching accounts for a fictional HTTPS site](images/vault.png)

Keyvault skips ambiguous password fields, plain-text password inputs and password creation fields. If Fill cannot identify a sign-in field, check the HTTPS site and sign-in form. Only copy a password manually if you trust that site. Locking Keyvault leaves filled fields on the page and copied values on the system clipboard. Clear the clipboard and any clipboard history after pasting a password or recovery code.

Keyvault opens **Vault** on **This site**. When you switch tabs or reload the page, Keyvault clears the search and returns to **This site**. If Keyvault cannot identify the page, your list stays hidden. Choose **All sites** to browse the full vault, with matches first. Choose **Search all sites** when offered to broaden the search or **Clear search** to reset it. Both return focus to the search field.

Wait for **Searching login notes…** to finish. If you see **Could not search login notes. Results may be incomplete.**, try the site or username. **No matches outside notes** means a login could still match the text in a note. Check the login before adding a duplicate.

**Vault** groups accounts saved for the same site. A badge such as **3 logins** counts the accounts in the current results. Select the site to see the accounts. Groups with a match for the current tab open automatically. Only matching accounts show their usernames and **Fill** buttons by default.

Select an account, or the site for a single login, to see copy buttons, authenticator codes, passkey details, **Edit** and **Delete**. Select it again to hide the details.

1. Open **Vault**. **This site** shows only matches for the active HTTPS tab. Check the address and account, then choose **Fill** or **Fill on** followed by the hostname. With the keyboard, press Enter. Focus stays on the button while Keyvault fills the current step. If you see **Username filled**, continue on the site, recheck the address and choose **Fill** again at the password step. Keyvault never submits the form. The site can read filled values immediately.
2. To find any login, select **All sites** and search by site, username or notes. Expand the website and, if grouped, the account. Choose **Edit**, make your changes and select **Update credential**. Choose **Cancel** to leave the saved login unchanged. If another panel changed the login, reopen the latest version and review it before editing again. Editing the vault does not change the password on the site.
3. Expand the website and, if grouped, the account. Select **Delete → Confirm delete** to remove a login and its saved sign-in methods. Check which authenticators or passkeys are attached and make sure you can still sign in. Focus starts on **Cancel**. Press Escape to keep the login and return to **Delete**. After deletion, check **Sync** before switching devices.

### Check the destination before filling

A saved password login also appears on HTTPS subdomains of its primary website. Keyvault shows exact and explicitly linked addresses first, followed by the closest matching hosts. On `us-east-1.console.aws.amazon.com`, a login for `aws.amazon.com` appears above `amazon.com`. A login for `signin.aws.amazon.com` does not match the console because it belongs to a different branch.

Check the destination on the Fill button. Another party may operate a subdomain. Matching stops at public and private hosting boundaries such as `github.io`. A nonstandard port requires the same host and port.

> **Fill unavailable?** After reloading the extension, click its toolbar icon on the sign-in tab and open **Vault**. Keyvault can reconnect to an open HTTPS page without restarting sign-in. If **Can’t connect to this tab** appears, check that the browser allows Keyvault on this site and choose **Refresh page**. Browser settings pages and tabs with hidden addresses show no refresh prompt. If needed, refresh the HTTPS sign-in tab from the browser toolbar. Reloading may clear unsaved entries or restart sign-in. If the saved website is a label such as “Apple”, select **All sites**, find the login and choose **⋯ → Add this site**. Embedded sign-in forms may require manual entry.

### Use one login on another website

Open the sign-in page, choose **Vault → All sites**, find your password login and select **⋯**. Check the HTTPS address shown at the top of the menu. If it is unexpected, dismiss the menu before choosing an action. The page can read the information you fill immediately.

- **Fill on this site** fills the current step once. It saves no association. If the site asks for the password on a second page, check the address and repeat the action there.
- **Add this site** saves the current HTTPS address alongside the original website. It does not fill the page. Keyvault will suggest the same login when you visit that exact host and port again. For example, a login for `outlook.com` can also appear on `https://login.live.com`. One entry holds the password for both.

You can also choose **Edit → Add this site → Update credential** to keep the original website and save the current address. **Replace website with this site** changes the primary website instead. If the primary website already covers this address, Keyvault indicates that it matches.

To remove an added address, choose **Edit → Additional websites → Remove → Update credential**. For a passkey-only login, Keyvault offers **Add this site** on eligible HTTPS sign-in addresses within the passkey’s registered domain. Linking makes the account available for username fill on that exact address. The passkey stays bound to its original domain. If you add a password to the same login, review its additional websites because password fill will apply there too. Encrypted sync and encrypted JSON exports preserve these addresses. A plain CSV includes only the primary website.

## Add an authenticator

A login can store one authenticator setup key. Anyone who can open a vault with both the password and authenticator can use both factors. Keep the website’s recovery codes elsewhere so you can still get in if you lose access to Keyvault.

![A time-based code and countdown on a sample login](images/codes.png)

### Link the site

1. In the website’s security settings, choose the authenticator app option. Keep the setup QR or manual key visible.
2. Edit the login in **Vault**, or choose **New login**. Choose **Authenticator → Scan setup QR → Scan tab**. Share only the setup tab and keep one QR visible. You can also use **Camera**, choose a **QR image**, or paste the Base32 setup key or full `otpauth://` link into **Authenticator**. A temporary code will not work as a setup key.
3. Check the type and settings. For a code-only entry, clear the generated password. Choose **Update credential** or **Add credential**.
4. Copy the code from the login card and enter it on the website to finish enrollment.

If the browser denies capture, choose **QR image** or enter the setup key manually. **Cancel scan** stops an active capture. **Close scanner** returns to the form. If Keyvault rejects the setup, check that you used a single website setup QR. Invalid algorithm settings are rejected. Ask the site for a fresh setup key if needed. Multi-account transfers use the separate steps below.

### Replace or remove an authenticator

Open **Edit login** and find **Setup key saved** under **Authenticator**. Enter the replacement key or link, or scan the new setup QR. For a manual key, select **Time (TOTP)** or **Counter (HOTP)**. For HOTP, enter the site’s **Next counter**. On narrow panels the field moves to a separate row. Check all digits before saving. Clear the replacement input to keep the saved key. If Keyvault warns that the counter is older, check the most recent device before proceeding.

To remove the saved authenticator, choose **Remove** beside **Setup key saved**. Choose **Undo** to keep it. Select **Update credential** to save or **Cancel** to discard the draft. Changing the vault entry leaves enrollment on the website unchanged. Keep another sign-in method until the website accepts a code from the replacement.

### Move from Google Authenticator or Authy

The Chrome and Brave password CSV leaves out authenticators. Keep your old app and independent recovery codes until you have tested each account.

1. On your phone, open [Google Authenticator](https://support.google.com/accounts/answer/1066447). On Android, choose **Transfer codes → Export codes**. Some versions use **Transfer accounts → Export accounts**, as shown in Keyvault’s instructions. Unlock the device, select accounts and tap **Next**. Keep the QR codes private.
2. In Keyvault, open **Settings → Import and export → Transfer authenticators → Camera**. Allow camera access and hold one QR in view. For multiple codes, select **Camera** again for each remaining code from that export. Keyvault waits for all parts before showing a preview. If parts are missing or come from different exports, choose **Start over** and scan all parts from one export.
3. Check each account. Choose **Save separately** for a code-only entry, select a login under **Attach to login**, or choose **Skip**. Only logins without an authenticator are available. The same secret is skipped even if the counter or label differs. Check the current HOTP counter before switching apps.
4. Check the count on the save button, for example **Save 1 authenticator**. Select it, choose **Done**, then find the accounts under **Vault → All sites**. Test a code on each site. Changes follow the vault’s usual sync settings.

![Reviewing two sample TOTP accounts with Save separately and Skip selected](images/authenticator-review.png)

If camera or tab capture is unavailable, choose **QR image** and select a tightly cropped PNG, JPEG, WebP or GIF up to 8 MiB. Delete the image and empty the trash afterward. Scans run locally. Each live scan ends when it reads one QR, when you cancel or leave, or after 45 seconds.

[Authy](https://help.twilio.com/articles/19753420684059) does not support exporting tokens. If you have the original setup key, use it under **Edit → Authenticator**. Otherwise, sign in with Authy and follow each site’s steps to add or replace an authenticator. Verify the new code before removing the old entry.

### Move a code out of Keyvault

On the login card, select **Show setup QR**. Stop screen sharing, then enter your local vault passphrase. A profile without a passphrase asks for confirmation only. Choose **Reveal for 30 seconds** and scan the QR with the other app. Press **Escape** or **Hide QR** when finished. The QR also disappears when the panel loses focus. Anyone who copies it can generate codes.

Keyvault rebuilds a standard `otpauth://` QR from the saved settings and current account label. Verify that the receiving app supports the algorithm, digit count and time period or counter. Use only one app to generate HOTP codes.

### Back up just the authenticators

Choose **Settings → Import and export → Transfer authenticators → Export authenticators**. Keep the encrypted `keyvault-authenticators.json` separate from your vault key file. It contains account labels and code settings, including the secret and next HOTP counter. It excludes login passwords, notes and passkeys.

In a browser using the same vault key, choose **Settings → Import and export → Transfer authenticators → Restore authenticators**. Review the accounts and select where to save them. A local passphrase or recovery code alone cannot open this file. The backup supports up to 1,000 authenticators and 8 MiB. To include passwords and passkeys, use [the encrypted login export](#what-happens-to-my-authenticator).

### Use the right kind of code

Expand the login on the Vault tab to see the authenticator controls.

**Time (TOTP)** refreshes while the login is expanded. Click the digits to copy. If the countdown is nearly over, wait for a fresh code. Check the device clock if codes fail.

**Counter (HOTP)** starts at the site’s **Next counter**, often zero. **Generate code** saves the next counter before displaying a code. If Keyvault cannot advance it, check for changes in other panels, sync and reopen the login before trying again. Copying the displayed code again leaves the counter unchanged. **Next code** consumes another value. Closing the card or locking before Keyvault reserves the counter cancels that attempt. Once reserved, the counter stays advanced even if you close the card or lock before using the code.

> **Use HOTP on one device at a time.** Sync before switching. Two offline devices can reuse a counter. If you advance too far, follow the site’s instructions to resynchronize.

## Use a passkey

Keyvault can create and use software passkeys on compatible HTTPS pages. You can attach several to a login. The website must support WebAuthn ES256. On shared hosting, Keyvault checks the tenant’s domain for registration and sign-in. It rejects requests for a parent domain shared across tenants.

![Keyvault asks for approval before creating a passkey](images/passkey-automatic.png)

### Register or sign in

1. Open the site’s security or sign-in page. You can leave the panel closed with **Panel + popup**. Otherwise keep it open and unlocked. In **Manual** mode, choose **Vault → This site → Use passkeys on this tab** and wait for **Ready**. In **Automatic** mode you can stay on any dashboard screen.
2. On the website, choose the option to add a passkey or sign in with one. Verify the site, passkey domain and account shown by Keyvault.
3. To register, select a matching login or **New login**. To sign in, select the saved account.
4. Enter your local passphrase only in the Keyvault panel or its approval window if asked. Choose **Save passkey** or **Sign in**. Wait for site confirmation. If verification is required and you have no passphrase, add one in Settings or choose **Use browser instead**.

If a request fails, check the site and account again. For a passphrase error, re-enter it in the cleared field. If no passphrase is requested, check the selected account before retrying.

### If the site asks for your username first

Open **Vault → This site** and choose **Fill username** on the passkey card. This enters the saved login name and leaves the password field alone. **Fill login** is available separately when the saved password also matches the site.

Keyvault recognizes the registered passkey domain even if the saved website is a bare hostname or a label. On a different sign-in subdomain, choose **All sites**, expand the account and select **Add this site**. Check the full HTTPS address first. You can also use **⋯ → Add this site** or **Edit → Add this site → Update credential**. The site still needs to request the original passkey domain. An unrelated site needs its own passkey.

If the tab is unavailable after an extension update, open Keyvault from the toolbar on the sign-in tab, allow site access and refresh the page. Check **This site** again before editing your login.

Choose the website’s passkey button next (for example, **Authenticate** on WebAuthn.io). Check the site and account in Keyvault before approving. If the site lets you start without a username, skip the fill step. If Keyvault cannot identify a single username field, type the name yourself.

### Use a passkey with the panel closed

**Settings → Passkeys** defaults to **Automatic** with **Panel + popup**. If you see **Panel only**, turn on **Show passkey requests when the panel is closed** to allow the popup again. Keyvault remembers your choice. After reloading the extension, refresh any sign-in tab you already had open.

Close the panel and click the website’s passkey button. A small Keyvault window opens for supported requests made within five seconds of your interaction. Check the site before unlocking. A fresh unlock counts as verification for this request. If Keyvault remembered your session, a site that requires verification still needs your passphrase. You always confirm the action separately.

On a short panel, scroll through the request details. **Deny** and **Use browser instead** remain visible. Choose **Deny** or close the window to cancel. Switching tabs in the original window, navigating away or locking also cancels. Keyvault rechecks site access through approval and delivery. Changing access to **On click** blocks the pending request and another request on the still-open tab. To retry, verify the site, allow access and refresh the page. **Use browser instead** hands the request to your browser. Passive prompts stay with the browser when the panel is closed. Open the panel again to sync a newly saved passkey with your other devices.

### If the browser prompt appears

Cancel a prompt that started too early, open and unlock Keyvault, then retry once the page has loaded. For Manual mode, enable Keyvault for this tab first. **Use browser instead** lets another provider handle a request. Some requests, including those for external security keys, stay with the browser.

Use **Settings → Passkeys** to change modes. **Automatic** shows supported requests from the active HTTPS tab in the unlocked panel when available. In **Manual**, open **Vault → This site → Use passkeys on this tab** before starting the request on the website. Switching tabs, leaving **This site** or choosing **Stop** disconnects. **Disabled** leaves requests to the browser and keeps saved passkeys.

After [restoring your vault](#restore-access) in a new browser, check the passkey account and domain on the expanded login. Start sign-in on the original site and verify that it accepts the restored passkey before removing your old copy. If the website asks for a passkey after your password, finish the password step first, then approve the separate request.

For an existing device-bound passkey, add another passkey on the site.

> **Removing a sign-in method?** Register an alternative first. Revoke the old method on the website, then open **Edit login** and choose **Remove** beside the corresponding passkey. Choose **Undo** to keep it or **Update credential** to save. If it was the only sign-in method, add a password or authenticator before saving, or cancel and delete the whole login if you no longer need it. Earlier encrypted revisions may remain.

## Secure notes and site icons

**Requires GitHub or S3 as primary storage.** Update every device before adding notes or icons. Earlier clients may reject these new records during sync. Wallet-only vaults do not offer these features.

- **Tools → Secure notes → New note** saves a title and plain text separately from logins. Enter **Title** and **Note**, then choose **Save note**. Use **Search note titles** to reopen it. Choose **Save note** after editing or **All notes** to leave without saving. To remove a note, choose **Delete note → Confirm delete**. Focus starts on **Cancel**. Press Escape to return to editing. Locking clears the form. A note can list your primary and backup destinations. Keep independent recovery instructions and keys outside this vault.

### Choose a site icon

- **Settings → Site icons → Show site icons** is on by default. Turn it off to show initials and stop automatic capture in this browser. Your encrypted icons stay in the vault. Turning display back on leaves automatic capture off.
- **Auto-save favicons for new logins** is off by default. To enable it in Chromium, allow the optional favicon permission. When you choose **New login** for the active HTTPS site, you can uncheck **Save this site’s favicon if available** before saving. Keyvault only checks the browser cache when you submit. Viewing, importing and editing logins never trigger automatic lookups. A missing icon leaves the initial in place.
- In **Edit login**, choose **Cache favicon** or **Refresh favicon** beside **Site icon**. Allow favicon access if prompted. Check the preview and choose **Update credential** to save it. **Undo** discards the icon change while keeping your other edits.
- Keyvault looks up the saved website. If you’re on a matching HTTPS subdomain, expand **Site icon** and select **Use favicon from** followed by the subdomain to use its icon instead. If the browser has no cached icon, visit the site and retry.
- In **New login** or **Edit login**, expand **Site icon** to choose a PNG up to 1 MiB and 2048 × 2048 pixels. Choose **Remove icon** to return to initials. Save the form to apply your choice or cancel to discard it.
- All logins grouped under that exact site share one icon. Automatic capture preserves an existing icon or deliberate removal. Remove the icon before deleting the last login if you want to clear the mapping. Check the address before filling, since an icon can be imitated.
- Keyvault re-encodes the image locally as a compressed PNG up to 32 × 32 pixels, preserving smaller dimensions. The image and site mapping share an encrypted numeric record. Keyvault makes no website requests for icons.

Both features use encrypted cloud history, including configured backup copies. Login CSV and login-only JSON exports omit them. Back up the vault key and wait for verified sync. A deletion hides the current entry while earlier encrypted revisions can remain at the provider.

## Earlier messaging records

Version 0.7.0 has no OpenPGP messaging, contact management, message-key publication or page detection for messages. Existing encrypted key and contact records in synced history remain supported for preservation during sync, backup and recovery. A login export omits contacts and message keys. Wallet-only contacts stay local. Keep your original profile if you still need those contacts. Logging out clears them. Shamir recovery, Google Drive, the CLI and native helpers are also outside this release.

## Back up your passwords

Keep the key and the records separately. A new browser needs the original key file even if you remember your previous passphrase and recovery code.

![Settings with Import and export and Vault backup collapsed](images/settings.png)

### Save the key

Expand **Settings → Vault backup**. Choose **Download vault backup**. Check that the download completed. Save **keyvault_backup.json** or the older **encryption_key.json** in protected storage outside the vault repository. This file contains unencrypted key material. Anyone with it and the encrypted records can read the vault. A current master backup also permits signing sync updates. Changing your local passphrase or recovery code cannot revoke a copied key.

For an existing key, enter this browser’s **Local vault passphrase** and select **Confirm download**. This includes logout, moving to GitHub and resuming wallet setup. If the passphrase is wrong, re-enter it in the cleared field. New keys can be downloaded immediately. Choose **Cancel export** before confirming. If the browser’s Save dialog is already open, cancel it there. Locking Keyvault leaves it open.

If you chose **No passphrase**, read the warning and select **Confirm download** on a trusted device. Anyone who can open your profile can do this. The same rules apply to **Export unencrypted CSV → Download CSV**.

### Save the records

Expand **Settings → Import and export**. Choose **Export encrypted JSON**. The dated file contains current logins, login notes, linked sites, additional field values and mappings, authenticator settings, HOTP counters and passkey private keys. It omits revision history, standalone notes, site icons, earlier messaging records and sync connections. Keep a separate verified copy of the cloud history for those records and export the connections separately. Plain CSV excludes additional fields and mappings. Refresh the encrypted export after important changes. GitHub sync manages its own encrypted files in the repository.

### What happens to my authenticator?

The encrypted export and synced login store the secret, algorithm, digit count and either the TOTP period or the HOTP next counter. Keyvault stores these settings separately from the login website. The original `otpauth://` link, its label and the QR image are not preserved. The plaintext password CSV omits authenticator fields. The vault key file by itself contains no login records.

A file export captures the counter at the time you export. After generating more HOTP codes, sync before switching devices. An old export can be behind the service’s counter. Use the site's recovery procedure if necessary.

### Import records

To recover an encrypted Keyvault export, open the vault with its matching key. Open **Settings**, expand **Import and export**, then choose **Import encrypted JSON** and select the dated export. Selecting the file starts the import immediately. Cancel the file picker if unsure. Check the imported and skipped counts. Keyvault skips an existing match on URL, username and additional field mappings and values, even if the password or authenticator changed. Compare skipped entries with the source before discarding it. Use **Vault → All sites** to verify your records.

**Invalid login backup** can mean an unsupported or incomplete structured export. Keyvault rejects the file as a whole to avoid importing passwords while silently losing other fields or sign-in methods. Older encrypted CSV-only exports still work. Check the vault and file type. Keep the source intact and export again with a compatible version. Never rename a rejected JSON file to CSV.

**Interrupted save or import?** Leaving a login editor or CSV or JSON import cancels an unfinished write until it reaches browser storage. After that point it may complete. Reopen **Vault → All sites** and check before retrying.

### Exchange logins with the mobile preview

Use **Settings → Backups & transfers** on the phone. Use test accounts only. The file picker locks the mobile vault. Authenticate when prompted to continue. These transfers are snapshots. Keep the vault key separate from the encrypted records and remove temporary copies after checking the destination.

- **Browser to phone.** In the extension, use **Settings → Import and export → Export encrypted JSON** and separately **Settings → Vault backup → Download vault backup**. On the phone choose **Import from extension**, select the encrypted login file first and its matching key second. Review the accounts before importing.
- **Phone to browser.** Choose **Export for extension** and select the destination browser’s vault key. Save the encrypted JSON. In that browser use **Settings → Import and export → Import encrypted JSON**. Check the counts and open a transferred login. Existing accounts can be skipped. Compare changed passwords manually.

Check linked sites, field mappings and the latest HOTP counter before relying on the copy. The mobile preview preserves authenticator and passkey data for use in the extension. For app-only logins, multiline fields, favorites and Android links, keep a separate [mobile backup](../../mobile/README.md#backups-and-transfers).

### Export passwords for another manager

In **Settings → Import and export**, expand **Export unencrypted CSV**. Choose **Download CSV**, then **Confirm download** only on a trusted device. Collapsing the CSV section discards the confirmation. Reopen it and confirm again, including the passphrase when required. If a Save dialog opens, cancel it directly. Locking Keyvault cannot recall the CSV. Anyone who can read the CSV can read the passwords and notes. Import it directly into the destination password manager. Avoid opening it in a spreadsheet, which may interpret saved text as formulas. Verify a login and remove the plaintext copies. Keep an encrypted backup separately for sign-in methods and data the CSV omits.

### Import passwords from Chrome or Brave

The browser CSV import has three steps in GitHub, S3 and wallet vaults. Back up the vault before importing.

1. Open **Settings → Import and export → Import from Chrome or Brave**. Check the destination. Select the browser and copy its settings address into a new tab. Use [Chrome](https://support.google.com/chrome/answer/13068232?hl=en) at `chrome://password-manager/settings` or [Brave](https://support.brave.app/hc/en-us/articles/360018185951-How-do-I-use-the-built-in-password-manager) at `brave://password-manager/settings`. Under **Export passwords**, select **Download file**. Keep the file outside cloud sync.
2. Return to Keyvault and select **Choose CSV**. Review the four groups below. Search by site or username. Use the eye icon to compare masked details privately. **Cancel import** discards the preview. If you leave before saving, check the vault before trying again.
3. Choose **Review changes**. Check the counts and destination. **Back to preview** lets you change your choices. **Confirm import** saves the batch locally. Connected GitHub and S3 vaults then sync encrypted edits. Wallet publication requires your approval.

If **Your vault changed** appears, select the CSV again and review the latest matches before confirming. Check the saved accounts and **Sync** before removing the original logins.

![The import preview shows a password conflict with both passwords hidden](images/browser-import-preview.png)

### Review import groups

| Group | How to review |
| --- | --- |
| New | Selected by default. Uncheck any login you want to leave out. |
| Conflicts | Skipped by default. Keep the saved login, update a matching login, or save a separate one. If two different rows share an account, choose which to import. |
| Duplicates | Already saved or repeated within the file. Keyvault skips them. |
| Skipped | Check the line number and reason, such as an invalid website or a missing password. |

An update requires a matching full URL and username. Different paths on the same site are flagged for review and can be added separately. Updating uses the file password, keeps saved notes, passkeys and authenticators, and appends any new note. If another panel changes a selected account while you review, Keyvault stops the entire import, including unrelated new logins. Choose the file again and review the updated conflicts before confirming.

Use a UTF-8 CSV up to 4 MiB and 10,000 records with `url`, `username` and `password` columns. The username may be empty. The `name` and `note` columns are optional. HTTP logins are available for manual use. The Fill button requires a matching HTTPS site.

**Delete the plaintext CSV and empty the trash** after checking your logins in **Vault → All sites**. Keep the original browser logins until you have verified the transfer. The CSV does not transfer [passkeys](#use-a-passkey) or [authenticators](#move-from-google-authenticator-or-authy). Keep independent access to your GitHub account outside the vault.

## Sync between browsers

GitHub and S3 vaults save locally first. Keyvault syncs after edits and checks for changes every minute while the panel is open and unlocked. Your provider receives encrypted history. In S3 mode, look for **Verified on S3** and **Keep S3 version** in place of the GitHub labels below.

![Sync shows the private repository and last verification](images/sync.png)

### Upgrade GitHub storage

**The first sync in 0.7.0 automatically upgrades an existing 0.5.0 GitHub vault.** This happens when the panel opens with the vault unlocked and GitHub connected, including after a restore. No new edit or manual approval is needed. New vaults already use numbered files. This migration does not apply to manual wallet backups.

1. Before switching versions, let every browser finish syncing. In the old version, open **Settings** and save **Download vault backup** and **Export encrypted JSON** separately. Check the downloads. Keep any browser with unsent edits intact.
2. Keep panels closed until every [Store or unpacked copy](#open-the-side-panel) updates in place. A remembered unlock can start sync immediately. Already upgraded elsewhere? Stop editing in 0.5.0 and keep each profile intact until updated. Version 0.5.0 cannot sync or restore the upgraded vault.
3. Open the unlocked panel and check **Sync**. Review conflicting changes if prompted. Wait for **Verified on GitHub**. If the connection drops, leave the panel open for the next check or select **Sync now** after reconnecting.
4. Let the other updated browsers sync and verify your latest logins before logging out anywhere. Your existing vault key and any valid repository token still work.

The upgrade replaces `keyvault-v1.json` on the default branch with a signed, encrypted index called `keyvault.json` and numbered files such as `keyvault-entries/1.enc`. Each sync adds the latest edits, including deletions. After five small batches, you’ll see `1.enc` through `5.enc` alongside `1-5.group.enc`. The group is a checkpoint that speeds up restore. If it disappears or fails verification, Keyvault checks the original files and rebuilds the checkpoint on sync. Run deep verification to check originals. A grouped file can hide damage during an ordinary read. Earlier encrypted versions remain in Git history. Leave the names and contents intact. For a new browser use **Use GitHub → Restore** with your original vault key.

**Coming from 0.6.0?** Update all browsers to 0.7.0. If an earlier group replaced its numbered files, the next sync restores them from the verified group. A vault that only contains numbered files needs no conversion. Version 0.6.0 cannot read a group alongside its originals.

**Using a wallet too?** GitHub sync and wallet publication are separate modes. A GitHub vault uses the same encrypted batch encoding as the wallet, but syncing it does not publish records to a blockchain. The GitHub dashboard currently has no wallet publish action.

### Check the latest copy

1. Open **Sync** and check the repository name. Choose **Sync now** and wait for **Verified on GitHub**. If you were offline, reconnect and keep the panel open until pending changes finish. While a sync runs, **Sync now** is disabled. If the response was interrupted, retry with **Sync now** before re-entering edits.
2. On the second browser, follow [Restore access](#restore-access) once. On later visits, unlock the panel and select **Sync now**.
3. Check the newest login in **Vault → All sites**. When **Needs review** appears, compare the two versions. Choose **Keep this device** or **Keep GitHub version** for each conflict, then **Resolve and sync**.

Edits to different logins can sync together. For a deletion conflict, keeping the deleted version removes the login. Keeping the edit brings it back. Verify that choice and any unrelated edits on both browsers after syncing each one.

If a previously verified repository is empty, has changed identity or fails a history check, stop. Keep the local copy and last trusted checkpoint. Verify the owner, repository and branch and recover missing files from a trusted copy before retrying. Avoid initializing a fresh vault over that history.

**Before you resolve a conflict**, check the warnings under each version. Choosing a login can remove a passkey or replace an authenticator. Check that you can still sign in before continuing.

For the same login, HOTP key, algorithm and digit count, either choice keeps the highest next counter in the histories Keyvault verified. Choosing an older edit cannot reset that counter. If the site resets your authenticator, follow its setup instructions and register a fresh key. Two offline browsers can still issue the same code. Generate HOTP codes on one device and sync before switching.

### Save a GitHub checkpoint

Open **Sync** and let pending changes finish. After syncing at least one revision, expand **Restore on another device** and select **Download checkpoint**. Keep the newest `keyvault-checkpoint-….json` somewhere you trust outside the repo. Save another after important edits and before logout. This file checks history through the saved revision. It cannot detect the loss of later edits. You still need your vault key and repository access.

### Replace a token

If a token expires or GitHub revokes it, sync pauses. Your local vault still works. Keep this profile intact until it syncs, especially if it has pending changes.

1. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new) under the original GitHub account. Choose **Only select repositories**, select the same vault repository and grant **Contents → Read and write**.
2. In Keyvault, select **Sync → Disconnect or replace token → Disconnect GitHub**. This removes the token from this profile and keeps the local vault and pending edits.
3. Paste the new **Repository token** and choose **Connect GitHub**. Check for **Verified on GitHub** and resolve any conflicts. Repeat for each browser profile that used the expired token.

If you replaced a working token, revoke it on GitHub once you’ve switched all profiles.

GitHub can see repository metadata, file sizes and update times. Keep an independent backup. A repository owner can remove or rewrite history.

> **Already using a wallet?** The GitHub backup under **Manual uploads** is one-way. Use **Move vault to GitHub** for two-way sync. This leaves old chain records and manual backups in place.

## Move sync connections to another device

Use the updated extension on both devices. The connection file carries the primary, additional backups, saved provider credentials and verified history checkpoints for GitHub and S3-compatible storage. It excludes the vault key, login records, browser protection settings, wallet networks and automatic server sync. **Keep the files separate.** Anyone with the connections file and the matching vault key can use the saved provider credentials.

1. On the source, open **Sync**. Finish any pending edits, check the primary and backups, and reconnect expired credentials.
2. Choose **Settings → Import and export**. Under **Sync connections**, check **Included connections**. Choose **Export sync connections**, enter your passphrase if prompted and select **Confirm download**. Transfer `keyvault_connections.encrypted.json` privately. The login JSON, CSV and vault key downloads all omit these connections.
3. On an **existing profile** using the same cloud vault, open **Settings → Import and export → Import sync connections**. Choose the file. Review the destinations and choose **Verify and apply**. If the list is wrong, select **Discard connections** to keep the existing settings.
4. On a **new profile**, complete local browser protection. Under **Choose your storage**, select **Restore from connections file**. Choose the original vault key file from **Settings → Vault backup** and the separate encrypted connections file. Select **Review connections**, check the destinations, then choose **Verify and restore**. Choose **Cancel** instead if the primary or backups are unexpected. The extension downloads the encrypted records from primary storage. You need network access.
5. Allow the requested hosts. Check **Sync** and verify recent logins.

Keyvault checks every included destination before saving the group. Existing profiles keep unrelated backups. A switch to a different primary requires explicit approval. If access fails or the histories differ, the existing connections stay in place. Check access and finish syncing on both devices before retrying. To replace an outdated import, discard the pending connections and export again.

If the primary is unavailable, [restore one S3 backup directly](#switch-reconnect-or-restore) using its location, credentials, checkpoint and the original key. A connections import checks the whole group.

Credentials copied to multiple devices expire or lose access together. Refresh this file after changing tokens or destinations. For independent revocation, set up separate provider credentials on each device.

## Lock or log out

**Lock vault** ends remembered access and keeps your data. It’s available with a passphrase. **Log out** erases this profile’s copy and returns to setup.

### Replace a recovery code

Open **Settings → Browser protection → Rotate recovery code**. Save the new code separately, check **I saved my recovery code**, enter your current local passphrase and select **Save new recovery code**. Wait for confirmation before discarding the old code. Other open panels lock. Your unlock schedule stays the same.

The old code stops working with the updated local data. Rotation cannot revoke previously copied data, exported vault keys or GitHub tokens.

### Choose when to unlock

In **Settings → Browser protection**, choose **Change protection**, set a new interval under **Ask for passphrase** and enter your current passphrase. To replace the passphrase itself, [reset it with your recovery code](#restore-access). If this profile opens automatically, choose **Add passphrase**, select the interval, enter a passphrase twice and save the recovery code. To remove protection, select **No passphrase**, acknowledge the warning, enter the current passphrase and choose **Remove passphrase**. This cancels the local recovery code and leaves the profile able to open the vault automatically.

Choose **Save protection** for a new passphrase or interval. Check for **Browser protection updated.** Starting another edit clears this notice. Verify the saved interval under **Browser protection**. Choose **Cancel** before saving to keep the previous settings.

The default locks after five minutes of inactivity or when you close the panel. Time asleep counts. Unlock again if the deadline passed or the clock moved behind your last activity. Check the clock before using time-based codes. **Hourly**, **Daily**, **Weekly** and **Monthly (30 days)** count from your last unlock. A key stays on disk across restarts. Anyone using this profile can open the vault until it locks.

**After browser restart** locks when Chrome fully exits or the extension reloads. **On screen lock or browser restart** also locks when Chrome reports a locked screen or screensaver. Allow Chrome’s optional idle permission for that choice. If you decline, the existing setting stays in place. Save again to grant access or choose another interval. If you revoke this permission while screen-lock protection is active, open panels lock and the next unlock returns to the five-minute default. Ordinary computer inactivity alone does not trigger this option.

### Clear this browser

![Logout confirmation with a reminder to save the vault backup](images/logout.png)

1. Check **Sync** for pending changes. In GitHub mode, wait for **Verified on GitHub**. Note the owner and repository name. For S3, check **Verified on S3**, the bucket URL and region. Verify backups and save current checkpoints. For wallets, account for every pending edit. Keep a working browser intact until you have tested recovery.
2. Use **Settings → Vault backup → Download vault backup** and **Settings → Import and export → Export encrypted JSON**. Check both files. Make sure you can access your provider independently. A browser recovery code cannot undo logout.
3. Expand **Settings → Log out** and choose **Review logout**. Read the warning from the top. If it lists pending changes, choose **Cancel** and finish syncing first. Press Escape to return to **Review logout**. When ready, check the acknowledgment and choose **Log out and clear local vault**. Unsynced edits will be lost.
4. When **Protect this browser** appears, follow [Restore access](#restore-access) to return to your vault.

> **What gets cleared?** All panels in this profile lose local keys, logins, tokens, settings and session data, including contacts, message keys and received secrets from earlier versions. Downloaded files, clipboard contents, other profiles, provider files and blockchain records stay in place. Logging out does not revoke a token on GitHub.

## Restore access

![Unlock or reset this browser’s passphrase](images/unlock.png)

If you see **Unlock Keyvault**, enter your local passphrase and choose **Unlock**. If it fails, the vault stays locked and focus returns to the passphrase field. Check the profile and retry before considering a reset. If you forgot it, choose **Use recovery code**, enter this browser’s code, and type a new passphrase twice. Save the replacement code and confirm you saved it. Select **Reset passphrase** to restore the five-minute lock. The previous code stops working. A cleared profile needs a restore instead.

### After logout or on a new device

Start in a new browser profile. For [S3 or an independent S3 backup](#switch-reconnect-or-restore), choose **Use S3 → Restore**. For the [connections file](#move-sync-connections-to-another-device), choose **Restore from connections file**. For [wallet history](#set-up-or-recover), use the original public address and vault key. For GitHub, follow the steps below.

### Restore from a private repository

![Restore from GitHub asks for the original private vault key file](images/restore.png)

1. Complete **Protect this browser**. If you use a passphrase, save the new recovery code.
2. Choose **Use GitHub → Restore**. Paste a valid repository token or [create a replacement](#connect-a-private-repository). Choose **Connect GitHub**.
3. Check the account, enter the repository name alone and select **Check repository**. For a legacy backup with numbered .enc files only, select **Import an older backup with numbered .enc files** before checking. Compare the final file number with a trusted copy. A missing last file cannot be detected from the sequence alone.
4. Select the original **keyvault_backup.json** or **encryption_key.json**. If another browser still opens the vault, use **Settings → Vault backup → Download vault backup** there.
5. Choose your latest **Checkpoint receipt**. If it fails, stop and check the repository, branch and other browser before proceeding. If you never saved one, acknowledge **Restore without a checkpoint**. A valid signature alone cannot establish that you received the latest records.
6. Choose **Restore from GitHub**. For the older numbered-file import use **Import and start sync**. The receipt check is available for signed GitHub vaults. Check recent logins under **Vault → All sites** and verify the status in **Sync**.

### If the file does not work

Check the original vault and destination before retrying. A provider token opens storage, a checkpoint checks history and the vault key decrypts records. The dated login export belongs under **Settings → Import and export → Import encrypted JSON** in a vault already using that key. Selecting it as a vault key or generating a new key will fail to recover those logins.

If you still have an unlocked, usable profile, save the key and latest encrypted export there first. If you have neither passphrase nor code for a locked profile, keep it intact. Use a separate profile and independent recovery materials. Local-only changes without another copy may be lost. If remote access fails, restore an independent S3 backup directly or recover provider access. Compare recent logins, codes, passkeys, notes and icons before switching devices.

> **Keep the original browser.** If no working profile or matching key file remains, GitHub access alone cannot decrypt the vault. The old recovery code stops working when local storage is cleared.

## Publish to a blockchain

Choose this route for wallet-approved publication of encrypted records. You can use GitHub instead and skip this page.

![Manual uploads and optional automatic sync in blockchain mode](images/wallet.png)

### Set up or recover

1. Under **Blockchain**, enter your public wallet address. Choose **Confirm**, verify it and select **Continue**. Never enter a seed phrase or private wallet key.
2. Wait for Keyvault to check the networks. If any are unavailable, choose **Retry** before deciding the wallet is empty. If **Enable Chains** appears, select the networks you use and choose **Continue**.
3. For an existing vault choose **Import vault backup** or **Import existing backup** and use the original key file. **Back** returns focus to the import button. A replacement key cannot open old entries. For a new vault choose **Generate new vault key**, **Download vault backup** and **Done with setup**.
4. Open **Settings → Wallet and storage → Enabled chains**. Turn on the network you want to use. **Vault → Refresh from chain** checks the enabled networks and reads from the one reporting the most entries. To check a particular network, leave only that one enabled. Check **All sites** for your latest logins. If the history fails to load, keep the original key and profile, verify the network and retry after the latest entries have finalized.

Older encrypted bundles can still contain logins alongside keys, shares and contact records. Keyvault can read these bundles with your original key. Messaging controls are unavailable in this version.

### Configure a manual GitHub backup

1. In **Settings → Wallet and storage → GitHub repositories**, choose **Add repository**. Use a dedicated private repository that is not a fork. Enter the full **Repository URL** and a **Personal access token** limited to that repository. Follow the [permission steps](#give-access-to-one-repository). Choose **Save repository**.
2. In **Sync → Manual uploads → GitHub backups**, choose **Push** for the destination. Repeated pushes can save the same pending revisions more than once. After a blockchain publication, refresh the vault and check for another **Push** to copy newly confirmed entries. The file count can be higher than the chain count.
3. Check the copy with **Use GitHub → Restore** in a separate profile and compare the logins. If a push would exceed the 999-file restore limit, keep the old copy. Use a fresh private repository only if the full history fits.

To disconnect, choose **Remove** next to the repository and confirm. Existing files stay on GitHub. To change primary storage, refresh the vault, check the saved and pending logins, then turn off automatic server sync. Choose **Settings → Wallet and storage → Move vault to GitHub** or **Move to S3**. Both moves include pending logins. The old blockchain records remain in place. This profile stops publishing to the wallet. Verify the new destination before switching other devices.

**How to check the copy.** A backup taken before publication can contain several pending edits that later share one chain entry. An older snapshot can also repeat a change. A higher file count does not show that the latest confirmed entry was copied. Check the latest edit, a deletion and a login from another device after restore. Keep the original key and login export available.

### Publish pending edits

1. Open **Sync → Manual uploads → Blockchain**. Choose **Open** for the target network. Connect the same account on the [wallet site](https://dapp.blockchainkeyvault.com).
2. When the site shows **Ready for updates**, keep that tab active and choose **Push** in the panel. Review the account, network and fees in your wallet. Base uses ETH and Astar uses ASTR. Reject an unexpected request.
3. After confirmation, choose **Vault → Refresh from chain** and check the pending changes in **Sync**. **Refresh status** checks upload destinations. It does not download confirmed edits into the vault. Edits you made after starting the upload can still be pending.

Before requesting approval, Keyvault compares the ordered encrypted entries at the finalized block and the current head. If the network has not finalized recent changes, wait and refresh. If the history changed or was reset, keep your backup and check the original wallet and network before continuing. Matching counts or passwords alone cannot establish identical encrypted histories.

#### Recover an interrupted publication

- If you rejected the request before broadcast, check the account and network, then use **Retry or check confirmation** on the site. If another device has published, refresh the vault and review the pending edits before proceeding.
- If the reply was lost, check your wallet’s transaction history. In **Sync → Saved publication**, choose **Check confirmation** if a hash is saved. Otherwise choose **Open website**, reconnect the original account and network, and choose **Resume** in the panel.
- If the site asks for **Transaction hash from your wallet**, enter the original transaction hash and choose **Verify transaction**. If the outcome is unclear, the transaction is pending, or the panel reports a mismatch, stop before approving another request. Keep the saved publication and pending edits until the original transaction can be verified.

### Edit a wallet login on two devices

Keyvault assumes you own both devices. Before switching, publish pending edits on the first device and wait for confirmation. On the second, use **Vault → Refresh from chain** before editing.

**Last write wins among accepted changes to the same login.** If a conflict blocks a write, the change may still appear locally. Check the sync warning and resolve it before assuming your other device has the change. GitHub-primary sync can ask you to choose between conflicting versions.

- The newest timestamp on the login wins, even if you upload an older edit later. Keep both device clocks accurate. For equal timestamps, the later entry on the chain wins.
- Each edit saves the whole login. Editing a note on a stale copy can replace a newer password with the old one.
- A newer deletion hides the login. A still newer edit on another device can bring it back. Other logins in the same confirmed batch keep their own changes.

You can use **Sync → Manual uploads → GitHub backups** to back up often and publish to the blockchain less frequently. A GitHub backup leaves edits pending for the chain. Only a separate wallet approval publishes them and incurs a network fee. Encrypted history may survive while the provider retains it. The extension has no button to restore a single earlier revision.

### Share pending edits

Optional **Sync → Automatic sync → Set up automatic sync** needs a trusted HTTPS server ending in **/sync**. Enter the approved **Sync server URL**. Use the same wallet, vault key and server on both browsers and choose **Enable sync**. After the first transfer this profile must reuse that URL. Leave it off to avoid sending edits to a sync server or Turso. Never paste a database token.

On each browser choose **Sync now** and check the latest edits. If the service is offline, keep both profiles intact and retry when it returns. If the service identity or history changes unexpectedly, verify the server with its operator before proceeding. For conflicts, use **Reveal details** in private and **Keep this version** for the intended record. Choose **Turn off** on each browser to stop future checks. Previously sent copies stay on the server.

> **Public records can be permanent.** Others can see encrypted records, wallet addresses and transaction timing. Server sync does not publish to a blockchain. See the [privacy policy](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md).
