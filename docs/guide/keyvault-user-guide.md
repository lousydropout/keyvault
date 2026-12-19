# Keyvault user guide

Chrome extension **0.5.0 preview** · [Download the ZIP](https://github.com/lousydropout/keyvault/releases/download/v0.5.0/keyvault-chrome-0.5.0.zip) · [PDF](../../output/pdf/keyvault-user-guide.pdf)

> **Using the 0.6.1 source build?** This guide also covers automatic passkey prompts and the [GitHub storage upgrade](#upgrade-github-storage). The 0.5.0 ZIP uses the earlier storage format.

> **Settings in the development build.** Browser protection appears first. Expand **Passkeys** for approval options, **Wallet and storage** for chains and GitHub backups, **Import and export** for transfers and login files, or **Vault backup** for the separate key file. Use Enter or Space to open or close a section. Expand **Log out** to review what clearing the local vault would remove. **Lock vault** keeps your data here.
>
> In wallet mode, opening **Wallet and storage** checks network status. Manual GitHub backups require a private repository that is not a fork. The manual format accepts up to 999 files. If a push would exceed this, export encrypted JSON and save the key file separately. Primary GitHub vaults use a different format.

> **Check your version.** For 0.2.0, use the [wallet guide](https://www.blockchainkeyvault.com/docs). Before upgrading, [save the key and encrypted export](https://www.blockchainkeyvault.com/docs#files) separately. Keep your original installation.

[Setup](#set-up-your-vault) · [Owner menu](#open-the-owner-menu) · [Browser transfer](#transfer-a-secret-between-browser-profiles) · [GitHub](#connect-a-private-repository) · [S3 and Drive](#use-s3-or-google-drive) · [Logins](#save-and-fill-logins) · [Codes](#add-an-authenticator) · [Passkeys](#use-a-passkey) · [Backups](#back-up-your-passwords) · [Sync](#sync-between-browsers) · [Logout](#lock-or-log-out) · [Restore](#restore-access) · [Blockchain](#publish-to-a-blockchain)

## Set up your vault

Keyvault keeps your logins in Chrome’s side panel. You can sync them through your own private GitHub repository without a wallet. Blockchain storage is a separate option.

![Choose your storage in Keyvault](images/storage.png)

### Open the side panel

For a first install, extract the ZIP. In `chrome://extensions` turn on **Developer mode**, click **Load unpacked** and select the folder with `manifest.json`. For an existing copy, follow the [upgrade steps](../../README.md#upgrading-an-unpacked-extension).

Open **Extensions → Keyvault Password Manager**. Check for **0.5.0** beside the logo.

### Protect this browser

- **Passphrase** (recommended). Choose [when to ask](#lock-or-log-out). Enter at least 15 characters twice, save your recovery code outside the profile, check the box and choose **Encrypt local vault**.
- **No passphrase**. Read the warning, check the box and choose **Continue without passphrase**. Anyone using this profile can open the vault. There’s no local recovery code.

### Choose your next step

In the development build, you can also [use a private bucket or Google Drive](#use-s3-or-google-drive). For a fresh GitHub vault, choose **Use GitHub → New vault**. If your vault is already on GitHub, choose **Use GitHub → Restore** and follow [Restore access](#restore-access). For a wallet, see [Publish to a blockchain](#publish-to-a-blockchain).

> **Upgrading from 0.2.0?** Save the key and an encrypted export first if possible. Keep the existing installation. After protecting the browser, check **Vault → All sites** (**All** in older versions). Existing logins and GitHub settings stay in place. Avoid downgrading encrypted storage.

## Open the owner menu

On Linux with Bun and Node.js 22.19 or later, open a terminal at the root of a trusted Keyvault checkout. Run `bun install --frozen-lockfile` once, then start the menu with

```sh
bun run keyvault
```

Use ↑ or ↓ or type a number, then press Enter. In a menu, Esc returns to the main menu and **q** quits. Small or plain terminals show numbered choices. Leave an input blank to cancel. At a confirmation, pressing Enter cancels and typing **y** approves.

- **Connect a browser** installs, updates or removes the local helper. Choose this first for S3 setup, backup verification or browser transfers.
- **Set up Amazon S3** lists local AWS profiles and common regions. Review the account and [connect the extension](#create-s3-storage-with-the-owner-cli).
- **Create a private GitHub repository** checks the account signed into `gh`. You can do this without installing a browser helper.
- **[Verify backups](#verify-backups-with-the-owner-cli)** compares the primary with every additional backup and can rehearse recovery from exported files.
- **Review or clean up S3 setups** shows the comparison code again or helps you remove an unused setup.
- **Transfer secrets or sync connections** lists temporary Send and Receive IDs. [Choose what to send in the source panel](#send-one-item).

Never paste passwords, tokens or AWS keys into a command. Use **Refresh connections** if you started a browser connection after opening the list. To use the original commands, run `node agent-cli/dist/keyvault-browser.cjs --help` after building.

## Connect a private repository

Create the repository before requesting a token. GitHub can only limit the token to a repository that already exists.

![Repository access and permissions for one private vault](images/token.png)

### Prepare the repository

1. Choose **Use GitHub → New vault**. To move an existing blockchain vault, export it, turn off server sync, then choose **Settings → Move vault to GitHub**.
2. Enter a name such as **keyvault**. Spaces become hyphens. Choose **Create on GitHub**. On [GitHub](https://github.com/new), select your personal account, **Private** and **Add README**, then **Create repository**. You can also use a dedicated private repo you own.
3. Return to Keyvault, confirm the name and choose **My private repo is ready**.

**Optional GitHub CLI shortcut on Linux.** With `gh` signed into your personal GitHub.com account, choose **Create a private GitHub repository** in the [owner menu](#open-the-owner-menu). Enter the same name as in the extension, check the owner and confirm. For the equivalent scripted flow, run these commands from a trusted Keyvault checkout. Replace `my-vault` with the name you entered in Keyvault.

```sh
bun run build:agent
node agent-cli/dist/keyvault-browser.cjs github setup --repo my-vault
```

The plan shows the owner. Run its printed `--apply --owner LOGIN` command to create a private repository with a README. Return to **My private repo is ready** and follow the steps below. Keyvault leaves the general GitHub CLI token with `gh`.

### Give access to one repository

1. Select **Create a token on GitHub**. On the [fine-grained token form](https://github.com/settings/personal-access-tokens/new), set a name, owner and expiration. Choose **Only select repositories** and select just the vault repo.
2. Under **Repositories → Add permissions**, search for **Contents**, check it and close the menu. Set **Contents** to **Read and write**. Leave **Metadata** at **Read-only** and **Administration** off. Check for two repository permissions and zero account permissions.
3. Select **Generate token**. Paste it into **Repository token**, select **Connect GitHub**, verify the owner and name, then **Check repository**.
4. Choose **Download vault backup**. Save the file outside GitHub, then choose **Create GitHub vault** or **Switch to GitHub**.

> **No new tab?** Choose **Copy link**, open a new tab and paste the address. Or go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.

## Use S3 or Google Drive

These options are in the development extension. The 0.5.0 ZIP does not include them. They need no wallet or Keyvault account.

1. Protect this browser, then select **Use S3 or Google Drive**. Pick the provider and **Create**. To recover an existing vault, use **Restore** instead.
2. Select **Download vault backup**. Check that you have the file and store it separately from the remote data. This file contains the private vault key. It cannot recreate missing records.
3. Follow the provider steps below. Allow the storage host when the browser asks. Once connected, open **Sync** and check for **Verified on S3** or **Verified on Google Drive**.
4. Add a test login, let it sync and choose **Sync → Restore on another device → Download checkpoint**. Save that small file independently. Test restore in a fresh browser profile before relying on the new location.

### S3-compatible storage

1. Create a private bucket, block public access and choose a dedicated path. Enable versioning if available. Keyvault cannot check the bucket policy.
2. Use dedicated credentials with `s3:GetObject` and `s3:PutObject` under `<prefix>/keyvault-v1/*`. No delete permission is needed. On AWS a missing manifest can return 403 unless the caller has [ListBucket](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html). A dedicated bucket limits the impact of allowing listing. Keyvault stops on 403.
3. Enter the HTTPS bucket URL, including the prefix. For example, use `https://my-bucket.s3.us-east-1.amazonaws.com/personal` and signing region `us-east-1`, or `https://objects.example.com/my-bucket/personal` and your provider’s region. Use the final endpoint without query parameters, redirects, spaces or encoded paths. Save the exact URL and region for restore.
4. Check the host. Enter the access key ID and secret. For temporary credentials also supply the session token. Select **Create S3 vault**.

The service must support Signature V4, strong ETags and [conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html). Before the first vault upload, Keyvault writes a small test object under `checks/` and expects HTTP 412 on conflicting writes. For a 403 on this check, verify that the key can both read and write test objects. AWS requires both permissions to evaluate `If-Match`. Keep `manifest.enc` and the entire `objects/` directory together. Deleting older batches can break restore.

### Create S3 storage with the owner CLI

The Linux development build can create an AWS S3 bucket and a dedicated IAM user, then send the new access key directly to the extension. For existing buckets, temporary credentials, other S3 providers or a restore, use the manual setup above. You can run the CLI on a trusted computer with Node.js 22.19+, Bun, a desktop Chromium browser and the AWS CLI.

1. Configure a non-root AWS profile. Use your usual AWS sign-in method. The setup identity needs permission to create the bucket, set ownership controls, block public access and enable versioning. It also needs IAM permissions to create a user, attach an inline policy, issue a key and undo those IAM changes. Keep AWS CLI history disabled. The owner CLI checks this setting before creating a key.
2. Choose where to put the copy.
   - To keep GitHub or another provider as primary, open **Sync → Additional backups → Add S3 backup** after primary sync finishes.
   - To create an S3 primary, select **Use S3 or Google Drive → S3 compatible → Create**. To move an existing primary, use **Sync → Change primary storage → Move to S3 or Google Drive**. Download and protect your vault backup before proceeding.
3. Select **Set up with AWS CLI**. In the [owner menu](#open-the-owner-menu), choose **Connect a browser**, select your browser and enter the extension ID shown in the panel. Update the helper if you already installed an older build.
4. In the terminal select **Set up Amazon S3**, then **Add an S3 backup**, **Create a new vault** or **Move an existing vault**. Choose your AWS profile and region. In the extension click **Start connection** and allow native messaging. Keep this panel open. Once you see the 32-character setup ID, return to the terminal and choose **Refresh connections** if needed. Select the matching ID. The panel shows when the five-minute session expires.

   For the scripted flow, copy the plan command instead. This example uses a named profile. Replace `SETUP_ID` with the full value from this panel.

   ```sh
   node agent-cli/dist/keyvault-browser.cjs s3 setup --region us-west-2 --profile personal --to SETUP_ID
   ```

5. Check the account, region and costs. Confirm once in the menu or run the printed `--apply --account ACCOUNT_ID` command once. Wait for **Delivery confirmed**. The extension has saved the settings under local vault protection. You can close the terminal. The five-minute limit applies to delivery only.
6. **Finish in the extension now or later.** If you leave, return to the same S3 form and click **Set up with AWS CLI**. Compare the account, bucket, region and eight-character code with the terminal or **Review or clean up S3 setups**. You don't type the code anywhere. If any details differ, stop. For an extra backup click **Save and back up**. For a new vault click **Create S3 vault**. Only choose **Move to S3** if you want to change primary storage. Allow browser access to the bucket. Check **Sync** for completion. If AWS permissions are still propagating, retry the same button. Save the bucket URL, region, vault key file and signed checkpoint separately.

**Manual fallback.** Without a browser connection, choose **Manual setup** in the S3 terminal menu. If delivery fails after creating the key, the CLI can show that same key. Check the panel for an existing draft first. Only in a private, unrecorded terminal, type `SHOW` when prompted. For manual creation this authorizes the new AWS resources. In the extension choose **Cancel CLI setup** to return to the manual fields. Copy **Bucket URL**, **Signing region**, **Access key ID** and **Secret access key**. Leave **Session token** blank. Press Enter when copied. The CLI cannot show the secret again. Terminal recordings and clipboard history may retain copies. Clear those copies and revoke any exposed key.

**What gets created.** A randomly named private bucket has public access blocked, ACLs disabled and versioning enabled. The dedicated IAM user has the same name. Its policy allows listing only this bucket and reading and writing `keyvault-v1/manifest.enc`, `keyvault-v1/objects/*` and `keyvault-v1/checks/*`. Listing lets Keyvault distinguish an empty bucket from an access error. The policy grants no delete or administrative actions. AWS can charge for requests, stored objects and retained versions.

**Access and recovery.** The new key is long-lived. The AWS CLI returns it once to the owner process. Keyvault encrypts the handoff to this panel's temporary public key and stores the access details under local vault protection. Your AWS setup credentials stay with the AWS CLI. For another browser or key rotation, issue a separate key for the same IAM user and use the manual S3 form with the original URL and region. Verify the new connection before revoking the old key. Logging out or disconnecting leaves AWS resources and keys in place.

**If setup stops.** If delivery fails and you decline manual display, the CLI attempts to remove the new access key, policy and IAM user. Automatic cleanup leaves the bucket. Check IAM and S3 after interruptions. If a pending draft was saved but the CLI revoked the key, discard that draft. After confirmed delivery or manual handoff the key stays active, even after local logout or discarding a draft.

**Remove an unused setup.** In the terminal select **Review or clean up S3 setups** or run `node agent-cli/dist/keyvault-browser.cjs s3 cleanup`. Match the bucket to your draft. Choose **Clean up an unused setup**, select the AWS profile and review the preview. Close any upload and discard the matching local draft before confirming. The CLI checks the account, key fingerprint, policy and all object versions. It refuses buckets containing vault data, unrecognized objects, delete markers, incomplete listings or multipart uploads. Confirmation removes the matching IAM key, inline policy, user, recognized test versions and empty bucket. The AWS profile must be able to inspect and delete those resources. If cleanup stops, check AWS for any remaining resources. **Forget this receipt only** removes the local comparison code and cleanup reference without changing AWS. Avoid creating a second bucket for a restore.

### Google Drive

Keyvault uses [Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata). These files do not appear in My Drive. Keep access to the same Google account and OAuth project. A different app may see an empty folder even under the same account.

**With Chrome sign-in**, choose **Create Google Drive vault** and approve access to app data. Chrome handles renewal while authorized. A maintainer can enable this path by enabling the Drive API in Google Cloud, configuring the consent screen and creating a [Chrome Extension OAuth client](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth) for the installed extension ID. From `browser-extension/`, run `KEYVAULT_GOOGLE_CLIENT_ID=<client-id> bun run build` with the placeholder replaced by the public ID. Do not bundle a client secret.

**With a temporary access token**, use your own Google Cloud project with the Drive API enabled. Configure the consent screen, add yourself as a test user if needed, create a Desktop OAuth client and download the client JSON privately. One way to request only the app data scope is the [Google Cloud CLI](https://docs.cloud.google.com/sdk/gcloud/reference/auth/application-default/login). Use a separate CLI configuration so you keep existing application credentials intact.

```sh
(
  export CLOUDSDK_CONFIG="$(mktemp -d)"
  gcloud auth application-default login --client-id-file=/path/to/client.json \
    --scopes=https://www.googleapis.com/auth/drive.appdata &&
  gcloud auth application-default print-access-token
  printf 'Temporary credential directory %s\n' "$CLOUDSDK_CONFIG"
)
```

Keep the terminal private. Paste only the access token into **Drive access token**. Protect or remove the temporary directory afterwards because it can contain refresh credentials. Do not paste a client file, refresh token or Google password. When the access token expires, repeat authorization with the same project and account.

Drive saves each revision as a new file. A [reserved file ID](https://developers.google.com/workspace/drive/api/guides/create-file#use_a_pre-generated_id_to_upload_files) prevents two writers from publishing the same next revision. Initialize on one device, then restore everywhere else. Duplicate initial revisions stop sync. Drive multipart uploads are limited here to 5 MiB per file.

### Add backups without changing primary storage

**Sync** opens with your primary storage expanded. You can see backup status even while the other sections are collapsed. Green means up to date, gray means off, blue indicates a check in progress and amber flags pending changes or a problem. Read the status text for details.

For example, keep GitHub as the place where devices exchange changes and store extra encrypted copies on S3 and Google Drive.

1. Open **Sync**, check that the primary has finished syncing, then expand **Additional backups**. **Move to S3 or Google Drive** switches the primary, so leave that button alone for this setup.
2. Choose **Add S3 backup**. Enter a separate bucket or prefix and credentials as described above. Select **Save and back up**. Repeat with **Add Google Drive backup**. You can use either or both.
3. Check each destination’s revision and time. **Up to date** means the copy matches the last verified primary history. Pending local edits and unresolved conflicts wait for successful primary sync. This browser sends new revisions while the panel is open and unlocked. Each copy includes encrypted history, including deletions.
4. For each destination, open **Manage backup → Download backup checkpoint** after syncing important changes. Keep the latest checkpoint for each location and your original vault key file outside the remote storage. The key works across these copies. A checkpoint is specific to its location.
5. Test a restore in a fresh browser profile. Choose **Use S3 or Google Drive → provider → Restore**, then supply your key file, the matching checkpoint and storage access. The restored copy becomes that profile’s primary. Pause other writers before continuing there so the histories stay together.

**If a backup fails**, the primary and other destinations continue independently. Automatic retries follow successful primary sync. **Back up now** verifies the remote batches and retries from the last confirmed primary state. For expired credentials choose **Manage backup → Update access**. If the remote history went backwards or contains different or newer changes, Keyvault stops that backup. Check the remote copy separately before choosing a fresh destination.

**Manage backup → Remove backup → Stop backing up** forgets the destination and access in this browser. Existing remote files remain. Backup settings are local to the profile. After logout or restore, connect the destinations again. Use a single browser for initial setup, especially for Drive. Backups add redundancy and share the same vault key. Protect that key separately.

### Verify backups in the extension

In the development build, unlock a GitHub, S3 or Google Drive vault and open **Sync → Verify backups**. Choose a check and click **Run**. Keep the panel open until the report appears. No terminal or browser helper is required.

The first column of numbers is your primary. Each remaining column is a backup, in the order shown under **Additional backups**. Compare the revision and item counts across each row. A zero means no items of that type. A dash means Keyvault could not verify the value. Open **Last verified by location** for the destination and the dates of previous checks.

| Check | What it verifies |
| --- | --- |
| Quick check | Reads the current indexes and checks ordered history against previously verified revisions. It reuses unchanged authenticated batches, so a missing remote object can go undetected. |
| Deep verification | Downloads and validates the remote histories with your unlocked vault key, including numbered originals even when grouped checkpoints are available. |
| Recovery rehearsal | Uses the original key file from **Settings → Vault backup** and the encrypted file from **Settings → Import and export → Export sync connections**. Both must cover the current vault and destinations. The extension rebuilds each remote history in memory using the supplied files, checks their checkpoints and compares with the current vault. Browser-managed Drive access still requires the authorized Google account. |

**All backups match** requires at least one backup, the same ordered history on each destination and no pending local revisions. The comparison covers historical edits and deletions. The inventory counts current passwords, passkeys, authenticators, secure notes, contacts and site icons. Matching counts alone cannot establish that the histories match.

**Needs attention** can mean a pending edit, an unreadable destination, an older copy, a changed history or a missing redundant file. Finish primary sync first. For a lagging copy choose **Back up now** in the report or under **Sync → Additional backups**. For a checkpoint mismatch, a different history or a backup ahead of the primary, preserve both copies and investigate before changing either. The verifier performs no repairs.

A rehearsal leaves the active vault untouched. It tests recovery of the stored data in the current browser. Test a fresh profile separately to check that you can also sign in to your storage providers after losing a device.

**Automatic checks.** With additional backups configured, Keyvault runs a quick check after successful sync and backup attempts while the panel is open and unlocked. Under **Scheduled deep verification**, choose Daily, Weekly or Every 30 days to replace a quick check with a full read at the next sync when due. Scheduling defaults to Off. A failed full read stays flagged until a full read succeeds.

Checks read from your storage providers and may incur charges. The extension saves an encrypted summary locally. Verification does not write to remote storage. Normal sync and **Back up now** can still write changes.

### Verify backups with the owner CLI

For an optional terminal report on Linux, use the same [verification modes](#verify-backups-in-the-extension) through the local browser helper.

1. Reload the updated extension. Run `bun run keyvault` from the repository root. Under **Connect a browser**, install the helper for the browser you use or choose **Update helper** once after upgrading.
2. In the terminal select **Verify backups** and choose a check from the menu.
3. Unlock Keyvault and open **Settings → Verify backups → Connect to CLI**. Allow local helper access if asked. Keep the panel open. Select the matching connection ID in the terminal. Choose **Refresh connections** if needed.
4. Check the ID and requested mode in the extension. For recovery, select both files in the extension. Click **Run quick check**, **Run deep verification** or **Run recovery rehearsal**. The connection expires after ten minutes. Closing the section, locking the vault or canceling stops the check.
5. Read the comparison in the extension or the terminal. Backup numbers follow the order in **Sync → Additional backups**. Keep the terminal private because the report includes item counts. Start a new connection for another check.

### Switch, reconnect or restore

- **Switch** from GitHub or another cloud destination via **Sync → Change primary storage → Move to S3 or Google Drive**. From a wallet, disable automatic server sync and open **Settings → Wallet and storage**. Sync first and stop editing on other devices. Moving copies this browser’s history, including earlier revisions, into a new destination. Wallet-only contacts stay local. The previous primary receives no further writes from this browser unless you explicitly configure it as a backup. Other configured backups continue. Other browsers still use the old location until you restore them from the new one. Download a fresh checkpoint for the new destination.
- **Reconnect** via **Sync → Disconnect or update access**. Disconnect, enter fresh credentials for the original location, then choose **Reconnect**. Pending edits stay in the browser. Revoke old credentials with the provider. Disconnecting cannot revoke a Google grant.
- **Restore** in a fresh profile via **Use S3 or Google Drive → provider → Restore**. Choose the original vault key file and the latest checkpoint from this location. If you skip the checkpoint, a valid older history can pass verification. Supply the same storage settings and authorize access. Verify your newest entries before clearing any working installation.

While open and unlocked, the panel syncs after edits and checks every minute. A simultaneous edit to the same record may require a choice. Retry a stale write to load the other device’s changes. Interrupted uploads can leave unused files. Providers may charge for requests and retained versions. Keep independent encrypted exports.

## Save and fill logins

Open the sign-in page and verify the address before working with a password. The panel uses the active HTTPS site to find matching logins.

![New login form with a fictional account](images/add.png)

### Save a login

1. Open **Vault → New login**. Check **Website**, including the HTTPS address and exact sign-in hostname. Enter the username.
2. For an existing account, replace the generated password with the current one. For a new account, use the same generated password on the website and in Keyvault. Expand **Generator options** to adjust length and characters.
3. Add notes or an authenticator if desired. Choose **Add credential** and check **Vault → All sites**.

### Map additional sign-in fields

In the development build, save an account ID, tenant or other field with a login. For AWS IAM, open the regional sign-in page and check that **Website** matches its HTTPS address. Enter the IAM username and password in the usual places. Open **Additional fields** in **New login** or **Edit login**.

- **Detect fields on this page** lists new additional fields. Check only the ones you need, such as **Account ID or alias**. Keyvault uses the existing username and password inputs automatically. Their targets are under **Advanced field mappings** and don't count toward the additional field badge.
- **Test fields** highlights matched controls for three seconds and shows where each value would go. Test before applying your selection or after editing a mapping. You can leave values blank for the test. It checks the visible sign-in step without entering values, testing the password or submitting the form. For **No unique match**, check the current step and adjust the mapping if needed.
- **Apply selected** adds the chosen fields and recognized username and password targets to the draft. Existing mappings stay in place. Enter your account ID or alias under **Field value**. **Discard selection** leaves the draft unchanged.
- **Pick on page** lets you choose a target visually. Use **Add field** or open **Advanced field mappings** for **Map username** or **Map password**. Then choose **Pick on page** and click the highlighted input on the website. You can also pick again to correct an existing row. Press Escape on the page to cancel.
- **Match by** lets you enter an exact HTML ID or name, label, placeholder or autocomplete token. Enter the ID itself without a leading `#`. Editing a detected identifier replaces the other matching hints.

You can save up to 16 mappings per login. For a dropdown, enter the option's HTML value, which may differ from its visible text. For a checkbox, select the desired state. **Masked text** hides the value in the vault. A page can still read anything you fill. Turn off **Include when filling** for a value you only want to copy from the expanded login.

Save the login and choose **Fill**. Keyvault fills matching visible fields in the top-level page and leaves submission to you. It skips unclear targets. If the page changes, check the results and edit the mappings or copy individual values.

Mappings apply only to the primary HTTPS hostname and port. Other subdomains, added sites and one-time fills use the usual username and password rules. When you add another login for the same origin, **Use site mapping** copies the latest mapped login's labels, types and targets. Enter the new account's values separately. Each login retains its own copy. Removing the last mapped login also removes the template.

### Fill or edit a login

The development build skips ambiguous password fields, plain-text password inputs and password creation fields. If Fill cannot identify a sign-in field, check the HTTPS site and sign-in form. Only copy a password manually if you trust that site. Clipboard history may retain the password.

The development build opens **Vault** on **This site**. When you switch tabs or reload the page, Keyvault clears the search and returns to **This site**. If Keyvault cannot identify the page, your list stays hidden. Choose **All sites** to browse the full vault, with matches first.

**Vault** groups accounts saved for the same site. A badge such as **3 logins** counts the accounts in the current results. Select the site to see the accounts. Groups with a match for the current tab open automatically. Only matching accounts show their usernames and **Fill** buttons by default.

Select an account, or the site for a single login, to see copy buttons, authenticator codes, passkey details, **Edit** and **Delete**. Select it again to hide the details.

1. Open **Vault**. **This site** shows only matches for the active HTTPS tab. Check the address and account, then click **‹ Fill** or **‹ Fill on …**. One click fills the visible sign-in step. For email-first sign-ins, continue on the site and click **Fill** again when the password appears. Keyvault never submits the form. The site can read filled values immediately.
2. To find any login, select **All sites** and search by site, username or notes. Expand the website and, if grouped, the account. Choose **Edit**, make your changes and select **Update credential**. Editing the vault does not change the password on the site.
3. Expand the website and, if grouped, the account. Select **Delete → Confirm delete** to remove a login and its saved sign-in methods. Check that you can still sign in first.

In the development build, a saved password login also appears on HTTPS subdomains of its primary website. Keyvault shows exact and explicitly linked addresses first, followed by the closest matching hosts. On `us-east-1.console.aws.amazon.com`, a login for `aws.amazon.com` appears above `amazon.com`. A login for `signin.aws.amazon.com` does not match the console because it belongs to a different branch.

Check the destination on the Fill button. Another party may operate a subdomain. Matching stops at public and private hosting boundaries such as `github.io`. A nonstandard port requires the same host and port.

> **Fill unavailable?** After reloading the extension, click its toolbar icon on the sign-in tab and open **Vault**. The development build can reconnect to an open HTTPS page without restarting sign-in. If **Can’t connect to this tab** appears, check that the browser allows Keyvault on this site and choose **Refresh page**. Browser settings pages and tabs with hidden addresses show no refresh prompt. If needed, refresh the HTTPS sign-in tab from the browser toolbar. Reloading may clear unsaved entries or restart sign-in. If the saved website is a label such as “Apple”, select **All sites**, find the login and choose **⋯ → Add this site**. Embedded sign-in forms may require manual entry.

### Use one login on another website

In the development build, open the sign-in page, choose **Vault → All sites**, find your password login and select **⋯**. Check the HTTPS address shown at the top of the menu. The page can read the information you fill immediately.

- **Fill on this site** fills the current step once. It saves no association. If the site asks for the password on a second page, check the address and repeat the action there.
- **Add this site** saves the current HTTPS address alongside the original website. It does not fill the page. Keyvault will suggest the same login when you visit that exact host and port again. For example, a login for `outlook.com` can also appear on `https://login.live.com`. One entry holds the password for both.

You can also choose **Edit login → Add this site → Update credential** to keep the original website and save the current address. **Replace website with this site** changes the primary website instead. If the primary website already covers this address, Keyvault indicates that it matches.

To remove an added address, choose **Edit login → Additional websites → Remove → Update credential**. For a passkey-only login, Keyvault offers **Add this site** on eligible HTTPS sign-in addresses within the passkey’s registered domain. Linking makes the account available for username fill on that exact address. The passkey stays bound to its original domain. If you add a password to the same login, review its additional websites because password fill will apply there too. Encrypted sync and encrypted JSON exports preserve these addresses. A plain CSV includes only the primary website.

## Add an authenticator

A login can store one authenticator setup key. Keep the website’s recovery codes elsewhere so you can still get in if you lose access to Keyvault.

![A time-based code and countdown on a sample login](images/codes.png)

### Link the site

1. In the website’s security settings, choose the authenticator app option. Keep the setup QR or manual key visible.
2. Edit the login in **Vault**, or choose **New login**. In the updated 0.6.1 source build, choose **Authenticator → Scan setup QR → Scan tab**. Share only the setup tab and keep one QR visible. You can also use **Camera**, choose a **QR image**, or paste the Base32 setup key or full `otpauth://` link into **Authenticator**. A temporary code will not work as a setup key.
3. Check the type and settings. For a code-only entry, clear the generated password. Choose **Update credential** or **Add credential**.
4. Copy the code from the login card and enter it on the website to finish enrollment.

### Move from Google Authenticator or Authy

The Chrome and Brave password CSV leaves out authenticators. The following transfer tools are available in the **updated 0.6.1 source build**. Keep your old app and independent recovery codes until you have tested each account.

1. On your phone, open [Google Authenticator](https://support.google.com/accounts/answer/1066447). Choose **Transfer accounts → Export accounts**, unlock the app and select accounts. Keep the QR codes private.
2. In Keyvault, open **Settings → Import and export → Transfer authenticators → Camera**. Allow camera access and hold one QR in view. For multiple codes, select **Camera** again for each remaining code from that export. Keyvault waits for all parts before showing a preview. **Start over** discards an incomplete batch.
3. Check each account. Choose **Save separately** for a code-only entry, select a login under **Attach to login**, or choose **Skip**. Only logins without an authenticator are available. The same secret is skipped even if the counter or label differs. Check the current HOTP counter before switching apps.
4. Click **Save**, then find the accounts under **Vault → All sites**. Test a code on each site. Changes follow the vault’s usual sync settings.

![Reviewing a sample TOTP account before attaching it to an existing login](images/authenticator-review.png)

If camera or tab capture is unavailable, choose **QR image** and select a tightly cropped PNG, JPEG, WebP or GIF up to 8 MiB. Delete the image and empty the trash afterward. Scans run locally. Each live scan ends when it reads one QR, when you cancel or leave, or after 45 seconds.

[Authy](https://help.twilio.com/articles/19753420684059) does not support exporting tokens. If you have the original setup key, use it under **Edit login → Authenticator**. Otherwise, sign in with Authy and follow each site’s steps to add or replace an authenticator. Verify the new code before removing the old entry.

### Move a code out of Keyvault

On the login card, select **Show setup QR**. Stop screen sharing, then enter your local vault passphrase. A profile without a passphrase asks for confirmation only. Choose **Reveal for 30 seconds** and scan the QR with the other app. Press **Escape** or **Hide QR** when finished. The QR also disappears when the panel loses focus. Anyone who copies it can generate codes.

Keyvault rebuilds a standard `otpauth://` QR from the saved settings and current account label. Verify that the receiving app supports the algorithm, digit count and time period or counter. Use only one app to generate HOTP codes.

### Back up just the authenticators

Choose **Settings → Import and export → Transfer authenticators → Export authenticators**. Keep the encrypted `keyvault-authenticators.json` separate from your vault key file. It contains account labels and code settings, including the secret and next HOTP counter. It excludes login passwords, notes and passkeys.

In a browser using the same vault key, choose **Settings → Import and export → Transfer authenticators → Restore authenticators**. Review the accounts and select where to save them. A local passphrase or recovery code alone cannot open this file. The backup supports up to 1,000 authenticators and 8 MiB. For a full vault, use [the encrypted login export](#what-happens-to-my-authenticator).

### Use the right kind of code

Expand the login on the Vault tab to see the authenticator controls.

**Time (TOTP)** refreshes while the login is expanded. Click the digits to copy. If the countdown is nearly over, wait for a fresh code. Check the device clock if codes fail.

**Counter (HOTP)** starts at the site’s **Next counter**, often zero. **Generate code** saves the next counter. Copying again keeps the same code. **Next code** consumes another value. Use the current code before collapsing the card. Closing it clears the displayed code and keeps the advanced counter.

> **Use HOTP on one device at a time.** Sync before switching. Two offline devices can reuse a counter. If you advance too far, follow the site’s instructions to resynchronize.

## Use a passkey

Keyvault can create and use software passkeys on compatible HTTPS pages. You can attach several to a login. The website must support WebAuthn ES256.

![Keyvault asks for approval before creating a passkey](images/passkey-automatic.png)

### Register or sign in

1. Open the site’s security or sign-in page. In the 0.6.1 Chrome source build, you can leave the panel closed with **Panel + popup**. Otherwise keep it open and unlocked. In **0.5.0** or **Manual** mode, choose **Vault → This site → Use passkeys on this tab** and wait for **Ready**. In **Automatic** mode you can stay on any dashboard screen.
2. On the website, choose the option to add a passkey or sign in with one. Verify the site, passkey domain and account shown by Keyvault.
3. To register, select a matching login or **New login**. To sign in, select the saved account.
4. Enter your local passphrase only in the Keyvault panel or its approval window if asked. Choose **Save passkey** or **Sign in**. Wait for site confirmation. If verification is required and you have no passphrase, add one in Settings or choose **Use browser instead**.

### If the site asks for your username first

In the updated source build, open **Vault → This site** and choose **Fill username** on the passkey card. This enters the saved login name and leaves the password field alone. **Fill login** is available separately when the saved password also matches the site.

Keyvault recognizes the registered passkey domain even if the saved website is a bare hostname or a label. On a different sign-in subdomain, choose **All sites**, expand the account and select **Add this site**. Check the full HTTPS address first. You can also use **⋯ → Add this site** or **Edit → Add this site → Update credential**. The site still needs to request the original passkey domain. An unrelated site needs its own passkey.

If the tab is unavailable after an extension update, open Keyvault from the toolbar on the sign-in tab, allow site access and refresh the page. Check **This site** again before editing your login.

Choose the website’s passkey button next (for example, **Authenticate** on WebAuthn.io). Check the site and account in Keyvault before approving. If the site lets you start without a username, skip the fill step. If Keyvault cannot identify a single username field, type the name yourself.

### Use a passkey with the panel closed

In the **0.6.1 Chrome source build**, **Settings → Passkeys** defaults to **Automatic** with **Panel + popup**. If you see **Panel only**, turn on **Show passkey requests when the panel is closed** to allow the popup again. Keyvault remembers your choice. After reloading the extension, refresh any sign-in tab you already had open.

Close the panel and click the website’s passkey button. A small Keyvault window opens for supported requests made within five seconds of your interaction. Check the site before unlocking. A fresh unlock counts as verification for this request. If Keyvault remembered your session, a site that requires verification still needs your passphrase. You always confirm the action separately.

Choose **Deny** or close the window to cancel. Switching tabs in the original window, navigating away or locking also cancels. **Use browser instead** hands the request to your browser. Passive prompts stay with the browser when the panel is closed. Open the panel again to sync a newly saved passkey with your other devices.

### If the browser prompt appears

Cancel a prompt that started too early, open and unlock Keyvault, then retry once the page has loaded. For 0.5.0 or Manual mode, enable Keyvault for this tab first. **Use browser instead** lets another provider handle a request. Some requests, including those for external security keys, stay with the browser.

Use **Settings → Passkeys** to change modes in the source build. **Automatic** shows supported requests from the active HTTPS tab in the unlocked panel when available. In **Manual**, leaving **This site** or choosing **Stop** disconnects. **Disabled** leaves requests to the browser and keeps saved passkeys.

For an existing device-bound passkey, add another passkey on the site.

> **Removing a sign-in method?** Register an alternative first. Revoke the old method on the website, then use **Edit login → Remove → Update credential**. Earlier encrypted revisions may remain.

## Secure notes and site icons

**Development build with GitHub, S3 or Google Drive as primary storage.** Update every device before adding notes or icons. Earlier clients may reject these new records during sync. Wallet-only vaults do not offer these features.

- **Tools → Secure notes → New note** saves a title and plain text separately from logins. Search by title and open a note to read, edit or delete it. Save before navigating away. Locking clears the form. A note can list your primary and backup destinations. Keep independent recovery instructions and keys outside this vault.

### Choose a site icon

- **Settings → Site icons → Show site icons** is on by default. Turn it off to show initials and stop automatic capture in this browser. Your encrypted icons stay in the vault. Turning display back on leaves automatic capture off.
- **Auto-save favicons for new logins** is off by default. To enable it in Chromium, allow the optional favicon permission. When you choose **New login** for the active HTTPS site, you can uncheck **Save this site’s favicon if available** before saving. Keyvault only checks the browser cache when you submit. Viewing, importing and editing logins never trigger automatic lookups. A missing icon leaves the initial in place.
- In **Edit login**, choose **Cache favicon** or **Refresh favicon** beside **Site icon**. Allow favicon access if prompted. Check the preview and choose **Update credential** to save it. **Undo** discards the icon change while keeping your other edits.
- Keyvault looks up the saved website. If you’re on a matching HTTPS subdomain, expand **Site icon** and select **Use favicon from** followed by the subdomain to use its icon instead. If the browser has no cached icon, visit the site and retry.
- In **New login** or **Edit login**, expand **Site icon** to choose a PNG up to 1 MiB and 2048 × 2048 pixels. Choose **Remove icon** to return to initials. Save the form to apply your choice or cancel to discard it.
- All logins grouped under that exact site share one icon. Automatic capture preserves an existing icon or deliberate removal. Remove the icon before deleting the last login if you want to clear the mapping. Check the address before filling, since an icon can be imitated.
- Keyvault re-encodes the image locally as a compressed PNG up to 32 × 32 pixels, preserving smaller dimensions. The image and site mapping share an encrypted numeric record. Keyvault makes no website requests for icons.

Both features use encrypted cloud history, including configured backup copies. Login CSV and login-only JSON exports omit them. Back up the vault key and wait for verified sync. A deletion hides the current entry while earlier encrypted revisions can remain at the provider.

## Use encrypted contacts

**Development build only.** Use **Tools → Message keys** to choose a public alias and generate an OpenPGP keypair. Send your public key to your contact and ask for theirs. Anyone with a public certificate can read the alias.

1. Open **Tools → Contacts → Add contact**. Enter a private label. Paste one armored public key or select its text file. Choose **Review key** and **Save contact**.
2. Compare every group of the fingerprint with your contact in person or on a call you trust. If they match, choose **Verify fingerprint**, check the confirmation and select **Trust this key**. A name alone cannot confirm identity.
3. Enter a message and select **Sign and encrypt**. Copy the encrypted block into your mail or chat app. Only the recipient can open this copy. To read a reply, open the sender’s entry, choose **Decrypt**, paste the signed encrypted block and select **Decrypt and check signature**.
4. If you stop trusting the key, select **Remove trust**. This keeps the contact and blocks sending. A signature can still match a usable key without proving the sender’s identity. Verify again before resuming. Removing trust cannot recall earlier messages or revoke someone else’s key.

**What survives logout?** GitHub, S3 and Drive sync include the encrypted address book and message keys. Wait for verified sync on each browser after changing trust. Offline devices still have the old decision. With wallet storage, contacts exist only in that browser and disappear on logout. They do not transfer when you switch to GitHub. Save public certificates separately and verify them again. The login export omits contacts and message keys.

### Read an encrypted message on a website

1. Open the HTTPS page containing a signed OpenPGP message. In the unlocked Chrome extension, open **Tools → Page messages**, check the address and select **Detect messages on this site**. Each subdomain and port needs its own opt-in.
2. Leave **Vault** or **Page messages** open. Select **Review** from Vault when the message count appears. If several blocks are visible, select one by page order.
3. Choose the expected verified sender, check the two fingerprints and select **Decrypt and verify**. The text appears only inside Keyvault. Select **Clear message** when finished. Unsigned messages and invalid signatures stay closed.
4. Use **Stop detecting on this site** or remove an entry under **Enabled sites**. The encrypted list stays in this browser. Detection skips editors, quoted sections it recognizes, hidden content and frames. If the scan misses a message, use the manual Contacts workflow.

## Back up your passwords

Keep the key and the records separately. A new browser needs the original key file even if you remember your previous passphrase and recovery code.

![Settings showing encrypted export, import and vault backup](images/settings.png)

### Save the key

Select **Settings → Download vault backup**. Save **keyvault_backup.json** or the older **encryption_key.json** in protected storage outside the vault repository. This file contains unencrypted key material. Anyone with it and the encrypted records can read the vault.

**Updated 0.6.1 source build.** Enter this browser’s local passphrase and select **Confirm download** each time you download an existing key. This includes the logout dialog, moving to GitHub and resuming wallet setup. The first download during new key creation stays available immediately. **Cancel export** stops the request.

If you chose **No passphrase**, read the warning and select **Confirm download** on a trusted device. Anyone who can open your profile can do this. The same rules apply to **Export unencrypted CSV → Download CSV**.

### Save the records

Select **Settings → Export encrypted JSON**. The dated file contains current logins, additional field values and mappings, authenticator settings, HOTP counters and passkey private keys. Plain CSV excludes additional fields and mappings. Refresh the encrypted export after important changes. GitHub sync manages its own encrypted files in the repository.

### What happens to my authenticator?

The encrypted export and synced login store the secret, algorithm, digit count and either the TOTP period or the HOTP next counter. Keyvault stores these settings separately from the login website. The original `otpauth://` link, its label and the QR image are not preserved. The plaintext password CSV omits authenticator fields. The vault key file by itself contains no login records.

A file export captures the counter at the time you export. After generating more HOTP codes, sync before switching devices. An old export can be behind the service’s counter. Use the site's recovery procedure if necessary.

### Import records

To recover an encrypted Keyvault export, open the vault with its matching key. Choose **Settings → Import encrypted JSON** and select the dated export. Check the imported and skipped counts. Existing website and username pairs are skipped. Use **Vault → All sites** to verify your records.

### Import passwords from Chrome or Brave

The **updated 0.6.1 source build** includes a three-step wizard for GitHub and wallet vaults. Older versions with **Import CSV or encrypted JSON** can save records immediately when you choose a file. Back up the vault before importing.

1. Open **Settings → Import and export → Import from Chrome or Brave**. Check the destination. Select the browser and copy its settings address into a new tab. Use [Chrome](https://support.google.com/chrome/answer/13068232?hl=en) at `chrome://password-manager/settings` or [Brave](https://support.brave.app/hc/en-us/articles/360018185951-How-do-I-use-the-built-in-password-manager) at `brave://password-manager/settings`. Under **Export passwords**, select **Download file**. Keep the file outside cloud sync.
2. Return to Keyvault and select **Choose CSV**. Review the four groups below. Search by site or username. Use the eye icon to compare masked details privately. **Cancel import** discards the preview.
3. Choose **Review changes**. Check the counts and destination. **Back to preview** lets you change your choices. **Confirm import** saves the batch locally. Connected GitHub vaults then sync encrypted edits. Wallet publication requires your approval.

![The import preview shows a password conflict with both passwords hidden](images/browser-import-preview.png)

| Group | How to review |
| --- | --- |
| New | Selected by default. Uncheck any login you want to leave out. |
| Conflicts | Skipped by default. Keep the saved login, update a matching login, or save a separate one. If two different rows share an account, choose which to import. |
| Duplicates | Already saved or repeated within the file. Keyvault skips them. |
| Skipped | Check the line number and reason, such as an invalid website or a missing password. |

An update requires a matching full URL and username. Different paths on the same site are flagged for review and can be added separately. Updating uses the file password, keeps saved notes, passkeys and authenticators, and appends any new note. If another edit changes a selected account, choose the file again to review it.

Use a UTF-8 CSV up to 4 MiB and 10,000 records with `url`, `username` and `password` columns. The username may be empty. The `name` and `note` columns are optional. HTTP logins are available for manual use. The Fill button requires a matching HTTPS site.

**Delete the plaintext CSV and empty the trash** after checking your logins in **Vault → All sites**. Keep the original browser logins until you have verified the transfer. The CSV does not transfer [passkeys](#use-a-passkey) or [authenticators](#move-from-google-authenticator-or-authy). Keep independent access to your GitHub account outside the vault.

## Sync between browsers

GitHub vaults save locally first. Keyvault syncs after edits and checks for changes every minute while the panel is open and unlocked. The repository receives an encrypted history of your vault.

![Sync shows the private repository and last verification](images/sync.png)

### Upgrade GitHub storage

**The first sync in 0.6.1 automatically upgrades an existing GitHub vault.** This happens when the panel opens with the vault unlocked and GitHub connected, including after a restore. No new edit or manual approval is needed. New vaults already use numbered files. Wallet publication and manual GitHub backups stay unchanged.

1. Before switching versions, let every browser finish syncing. Save **Settings → Download vault backup** and **Export encrypted JSON** separately. Keep any browser with unsent edits intact.
2. Update every browser that uses the repository. Older versions cannot sync or restore the upgraded vault. If another browser already upgraded it, update this browser in place to preserve local edits.
3. Open the unlocked panel and check **Sync**. Review conflicting changes if prompted. Wait for **Verified on GitHub**. If the connection drops, leave the panel open for the next check or select **Sync now** after reconnecting.
4. Let the other updated browsers sync and verify your latest logins before logging out anywhere. Your existing vault key and any valid repository token still work.

The upgrade replaces `keyvault-v1.json` on the default branch with a signed, encrypted index called `keyvault.json` and numbered files such as `keyvault-entries/1.enc`. Each sync adds the latest edits, including deletions. After five small batches, you’ll see `1.enc` through `5.enc` alongside `1-5.group.enc`. The group is a checkpoint that speeds up restore. If it disappears or fails verification, Keyvault checks the original files and rebuilds the checkpoint on sync. If an original is missing or has changed, sync stops to protect the history. Earlier encrypted versions remain in Git history. Leave the names and contents intact. For a new browser use **Use GitHub → Restore** with your original vault key.

**Coming from 0.6.0?** Update all browsers to 0.6.1. If an earlier group replaced its numbered files, the next sync restores them from the verified group. A vault that only contains numbered files needs no conversion. Version 0.6.0 cannot read a group alongside its originals.

**Using a wallet too?** GitHub sync and wallet publication are separate modes. A GitHub vault uses the same encrypted batch encoding as the wallet, but syncing it does not publish records to a blockchain. The GitHub dashboard currently has no wallet publish action.

### Check the latest copy

1. Open **Sync** and check the repository name. Choose **Sync now** and wait for **Verified on GitHub**. If you were offline, keep the panel open until pending changes finish.
2. On the second browser, follow [Restore access](#restore-access) once. On later visits, unlock the panel and select **Sync now**.
3. Check the newest login in **Vault → All sites**. When **Needs review** appears, compare the two versions. Choose **Keep this device** or **Keep GitHub version** for each conflict, then **Resolve and sync**.

**Before you resolve a conflict in the updated 0.6.1 source build**, check the warnings under each version. Choosing a login can remove a passkey or replace an authenticator. Check that you can still sign in before continuing.

For the same login, HOTP key, algorithm and digit count, either choice keeps the highest next counter in the histories Keyvault verified. Choosing an older edit cannot reset that counter. If the site resets your authenticator, follow its setup instructions and register a fresh key. Two offline browsers can still issue the same code. Generate HOTP codes on one device and sync before switching.

### Save a GitHub checkpoint

In the updated 0.6.1 source build, open **Sync** and let pending changes finish. After syncing at least one revision, expand **Restore on another device** and select **Download checkpoint**. Keep the newest `keyvault-checkpoint-….json` somewhere you trust outside the repo. Save another after important edits and before logout. This file helps detect a rollback. You still need your vault key and repository access.

### Replace a token

If a token expires or GitHub revokes it, sync pauses. Your local vault still works. Keep this profile intact until it syncs, especially if it has pending changes.

1. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new) under the original GitHub account. Choose **Only select repositories**, select the same vault repository and grant **Contents → Read and write**.
2. In Keyvault, select **Sync → Disconnect or replace token → Disconnect GitHub**. This removes the token from this profile and keeps the local vault and pending edits.
3. Paste the new **Repository token** and choose **Connect GitHub**. Check for **Verified on GitHub** and resolve any conflicts. Repeat for each browser profile that used the expired token.

If you replaced a working token, revoke it on GitHub once you’ve switched all profiles.

GitHub can see repository metadata, file sizes and update times. Keep an independent backup. A repository owner can remove or rewrite history.

> **Already using a wallet?** The GitHub backup under **Manual uploads** is one-way. Use **Move vault to GitHub** for two-way sync. This leaves old chain records and manual backups in place.

## Move sync connections to another device

Use the updated extension on both devices. The connection file carries the primary, additional backups, saved provider credentials and verified history checkpoints for GitHub, S3-compatible storage and Google Drive. It excludes the vault key, login records, browser protection settings, wallet networks and automatic server sync. **Keep the files separate.** Anyone with the connections file and the matching vault key can use the saved provider credentials.

1. On the source, open **Sync**. Finish any pending edits, check the primary and backups, and reconnect expired credentials.
2. Choose **Settings → Import and export → Sync connections → Export sync connections**. Check **Included connections** and confirm the download. Transfer `keyvault_connections.encrypted.json` privately. The login JSON, CSV and vault key downloads all omit these connections.
3. On an **existing profile** using the same cloud vault, open **Settings → Import and export → Import sync connections**. Choose the file. Review the destinations and choose **Verify and apply**.
4. On a **new profile**, complete local browser protection. Under **Choose your storage**, select **Restore from connections file**. Choose the original vault key file from **Settings → Vault backup** and the separate encrypted connections file. Select **Review connections**, check the destinations, then **Verify and restore**. The extension downloads the encrypted records from primary storage. You need network access.
5. Allow the requested hosts. If Drive uses browser-managed access, sign in to the same Google account when prompted. Check **Sync** and verify recent logins.

Keyvault checks every included destination before saving the group. Existing profiles keep unrelated backups. A switch to a different primary requires explicit approval. If access fails or the histories differ, the existing connections stay in place. Check access and finish syncing on both devices before retrying. To replace an outdated import, discard the pending connections and export again.

Credentials copied to multiple devices expire or lose access together. Refresh this file after changing tokens or destinations. For independent revocation, set up separate provider credentials on each device.

## Transfer a secret between browser profiles

**Linux development build only.** Use this to send sync connections, a token, an API key or a saved password to another Chrome, Chromium or Brave profile on the same computer. Both profiles need the same Keyvault vault key. Their local passphrases can differ. For a new browser, [restore from a connections file](#move-sync-connections-to-another-device) or [restore the vault](#restore-access) first. Use regular sync to keep full logins up to date.

### Install the local helper

In each browser, load the development extension and open **Settings → Browser transfer → Set up the CLI on Linux**. Choose **Connect a browser** in the [owner menu](#open-the-owner-menu), select your browser and paste the extension ID shown there. Each browser needs its own registration. The ID can differ between store and unpacked versions.

For scripted installation, run these commands from a trusted Keyvault checkout with Bun and Node.js 22.19 or later. Replace each example ID with the one in that browser. Use only the lines for your browsers.

```sh
bun install --frozen-lockfile
bun run build:agent
node agent-cli/dist/keyvault-browser.cjs install chrome CHROME_EXTENSION_ID
node agent-cli/dist/keyvault-browser.cjs install brave BRAVE_EXTENSION_ID
node agent-cli/dist/keyvault-browser.cjs install chromium CHROMIUM_EXTENSION_ID
```

The helper copies its executable into `~/.keyvault-browser` and registers one extension ID per browser in your user configuration. Reinstall after changing the extension ID, helper build or Node path. Use the standard desktop browser installation and default user data directory. Sandboxed packages or custom data directories may use a different host location. Keep this folder and your browser profiles outside coding-agent sandboxes.

### Send one item

1. Unlock both profiles. In **Settings → Browser transfer**, choose **Send** in the source and **Receive** in the destination. Allow the local helper when prompted. Keep both sections open. Each ID lasts three minutes.
2. Choose **Transfer secrets or sync connections** in the owner menu, match both IDs and confirm. Leave the terminal open. Alternatively, run the following commands from the repository root. If just one sender and one receiver are available, the first command prints the full second command. Otherwise replace the two IDs with the temporary values on the panels. Leave the second command running.

   ```sh
   node agent-cli/dist/keyvault-browser.cjs browsers
   node agent-cli/dist/keyvault-browser.cjs send --from SEND_ID --to RECEIVE_ID
   ```

3. Compare **Other panel** with the actual **Send ID** in the source. In the destination, choose **Accept transfer**.
4. In the source, verify the **Receive ID** and open **What to send**. Choose one of the following.
   - **All sync connections** copies the cloud primary and all configured backups. To share only one destination, select its **Primary** or **Backup** entry. Choose **Send connections**.
   - For a single secret, enter a label and token, choose a saved login to send just its password and site label, or select an earlier received item. Choose **Send secret**. Keep secrets out of terminal commands.
5. For connections, wait for delivery, then review the destinations in the receiving browser. Choose **Verify and apply** and allow the requested hosts. Check **Sync** afterward. You can also **Discard connections**. Delivery alone leaves sync settings unchanged.
6. For a secret, open **Received secrets** in the same section. Use **Copy** only when needed. This places the value on the system clipboard. Use **Delete → Confirm delete** to remove it. Duplicate labels stay separate.

**Example for Chrome and Brave.** If GitHub is primary in both browsers, send just **Backup · S3** to add the bucket while keeping Brave’s GitHub token. Sending **All sync connections** also replaces the token for the matching GitHub repository. Neither option creates a new bucket or IAM user.

Received secrets are encrypted locally. They are excluded from vault sync and credential backups. They do not change provider settings. **Logging out deletes them.** Keep another way to recover important tokens.

If the CLI is waiting for Receive, click **Receive** in the destination browser. Installing the helper alone does not open a session. The interactive list refreshes while idle. If a request stalls, check for a browser permission prompt. If no profiles appear, check the extension IDs and installation. A verification failure may indicate different vault keys. Cancel, lock or collapse the section to stop. If confirmation is lost after sending, check the destination before retrying. Start a new pair of sessions for each item.

### Remove the helper

Close both transfer sections. Choose **Connect a browser**, select the browser and confirm **Remove helper**. Alternatively, run the removal command for each installed browser, replacing `chrome` with `brave` or `chromium` as needed.

```sh
node agent-cli/dist/keyvault-browser.cjs uninstall chrome
```

Removing the helper leaves received items in the extension. Delete those separately if desired.

## Lock or log out

**Lock vault** ends remembered access and keeps your data. It’s available with a passphrase. **Log out** erases this profile’s copy and returns to setup.

![Logout confirmation with a reminder to save the vault backup](images/logout.png)

### Replace a recovery code

In the updated 0.6.1 source build, open **Settings → Browser protection → Rotate recovery code**. Save the new code separately, check **I saved my recovery code**, enter your current local passphrase and select **Save new recovery code**. Wait for confirmation before discarding the old code. Other open panels lock. Your unlock schedule stays the same.

The old code stops working with the updated local data. Rotation cannot revoke previously copied data, exported vault keys or GitHub tokens.

### Choose when to unlock

In **Settings → Browser protection**, choose **Change protection** and enter your current passphrase, or **Add passphrase**. Removing a passphrase cancels its recovery code.

The default locks after five minutes of inactivity or when you close the panel. **Hourly**, **Daily**, **Weekly** and **Monthly (30 days)** count from your last unlock. A key stays on disk across restarts. Anyone using this profile can open the vault until it locks.

**After browser restart** locks when Chrome fully exits or the extension reloads. **On screen lock or browser restart** also locks on a screensaver or screen lock. Allow Chrome’s optional idle permission for that choice.

### Clear this browser

1. Check **Sync** for pending changes. In GitHub mode, wait for **Verified on GitHub**. Note the owner and repository name. If you want to test a restore, keep another working browser intact.
2. In **Settings**, choose **Download vault backup** and **Export encrypted JSON**. Check both files. Make sure you can access GitHub independently and create a new token if needed.
3. In the development build, expand **Settings → Log out** and choose **Review logout**. In 0.5.0, select **Log out** directly. Read the warning, check the acknowledgment and choose **Log out and clear local vault**. Unsynced edits will be lost.
4. When **Protect this browser** appears, follow [Restore access](#restore-access) to return to your vault.

> **What gets cleared?** All Keyvault panels in this profile lose local keys, logins, tokens, settings and session data. Downloaded files, other profiles, GitHub files and blockchain records stay in place. Logging out does not revoke a token on GitHub.

## Restore access

If you see [Unlock Keyvault](https://github.com/lousydropout/keyvault/blob/main/docs/guide/images/unlock.png), use your local passphrase. If you forgot it, choose **Use recovery code**, enter this browser’s code, and type a new passphrase twice. In the updated 0.6.1 build, save the replacement code and confirm you saved it. Select **Reset passphrase** to restore the five-minute lock. A cleared profile needs a restore instead.

![Restore from GitHub asks for the original private vault key file](images/restore.png)

### After logout or on a new device

1. Complete **Protect this browser**. If you use a passphrase, save the new recovery code.
2. Choose **Use GitHub → Restore**. Paste a valid repository token or [create a replacement](#connect-a-private-repository). Choose **Connect GitHub**.
3. Check the account, enter the repository name alone and select **Check repository**. For a legacy backup with numbered .enc files only, select the older backup option before checking.
4. Select the original **keyvault_backup.json** or **encryption_key.json**. If another browser still opens the vault, use **Settings → Download vault backup** there.
5. In the updated 0.6.1 build, choose your latest **Checkpoint receipt**. If it fails, stop and check the repository, branch and other browser before proceeding. If you never saved one, acknowledge **Restore without a checkpoint**. A valid signature alone cannot establish that you received the latest records.
6. Choose **Restore from GitHub**. For the older numbered-file import use **Import and start sync**. The receipt check is available for signed GitHub vaults. Check recent logins under **Vault → All sites** and verify the status in **Sync**.

### If the file does not work

Keyvault reads the repository files directly. Select the original vault key backup in the file picker. The dated encrypted export is for importing records after you have the right key.

> **Keep the original browser.** If no working profile or matching key file remains, GitHub access alone cannot decrypt the vault. The old recovery code stops working when local storage is cleared.

## Publish to a blockchain

Choose this route for wallet-approved publication of encrypted records. You can use GitHub instead and skip this page.

![Manual uploads and optional automatic sync in blockchain mode](images/wallet.png)

### Set up or recover

1. Under **Blockchain**, enter your public wallet address. Choose **Confirm**, verify it and select **Continue**. Never enter a seed phrase or private wallet key.
2. For a new vault choose **Generate new vault key**, **Download vault backup** and **Done with setup**. For an existing vault choose **Import vault backup** or **Import existing backup**, even if network discovery fails. Select the original key file.
3. Check **Settings → Enabled chains**. Select **Vault → All sites** and verify recent entries.

### Publish pending edits

In **Sync → Manual uploads**, choose **Open** for the target network. Connect the same account on the [wallet site](https://dapp.blockchainkeyvault.com). When you see **Ready for updates**, keep that tab active and choose **Push** in the panel. Review the account, network and fees before approving. Base uses ETH and Astar uses ASTR. Check confirmation before retrying an interrupted transaction.

**Updated 0.6.1 source build.** Chain counts are estimates of what remains to upload. Before requesting approval, Keyvault compares the ordered encrypted entries at the finalized block and the current head. If the network has not finalized recent changes, wait and refresh. If histories disagree or a reset is detected, keep your backup and compare the original wallet and network before continuing. Matching passwords alone cannot establish identical encrypted histories.

### Edit a wallet login on two devices

Keyvault assumes you own both devices. Before switching, publish pending edits on the first device and wait for confirmation. On the second, use **Vault → Refresh from chain** before editing.

**Last write wins among accepted changes to the same login.** If a conflict blocks a write, the change may still appear locally. Check the sync warning and resolve it before assuming your other device has the change. GitHub-primary sync can ask you to choose between conflicting versions.

- The newest timestamp on the login wins, even if you upload an older edit later. Keep both device clocks accurate. For equal timestamps, the later entry on the chain wins.
- Each edit saves the whole login. Editing a note on a stale copy can replace a newer password with the old one.
- A newer deletion hides the login. A still newer edit on another device can bring it back. Other logins in the same confirmed batch keep their own changes.

You can use **Sync → Manual uploads** to back up to GitHub often and publish to the blockchain less frequently. A GitHub backup leaves edits pending for the chain. Only a separate wallet approval publishes them and incurs a network fee. Encrypted history may survive while the provider retains it. The extension has no button to restore a single earlier revision.

### Share pending edits

Optional **Sync → Automatic sync → Set up automatic sync** needs a trusted HTTPS server ending in **/sync**. Use the same vault and server on both browsers and choose **Enable sync**. Leave it off to avoid sending edits to a sync server or Turso. Never paste a database token.

> **Public records can be permanent.** Others can see encrypted records, wallet addresses and transaction timing. Server sync does not publish to a blockchain. See the [privacy policy](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md).
