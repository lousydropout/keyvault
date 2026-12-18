# Keyvault user guide

Chrome extension **0.5.0 preview** · [Download the ZIP](https://github.com/lousydropout/keyvault/releases/download/v0.5.0/keyvault-chrome-0.5.0.zip) · [PDF](../../output/pdf/keyvault-user-guide.pdf)

> **Check your version.** For 0.2.0, use the [wallet guide](https://www.blockchainkeyvault.com/docs). Before upgrading, [save the key and encrypted export](https://www.blockchainkeyvault.com/docs#files) separately. Keep your original installation.

[Setup](#set-up-your-vault) · [GitHub](#connect-a-private-repository) · [Logins](#save-and-fill-logins) · [Codes](#add-an-authenticator) · [Passkeys](#use-a-passkey) · [Backups](#back-up-your-passwords) · [Sync](#sync-between-browsers) · [Logout](#lock-or-log-out) · [Restore](#restore-access) · [Blockchain](#publish-to-a-blockchain)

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

For a fresh vault, choose **Use GitHub → New vault**. If your vault is already on GitHub, choose **Use GitHub → Restore** and follow [Restore access](#restore-access). For a wallet, see [Publish to a blockchain](#publish-to-a-blockchain).

> **Upgrading from 0.2.0?** Save the key and an encrypted export first if possible. Keep the existing installation. After protecting the browser, check **Vault → All**. Existing logins and GitHub settings stay in place. Avoid downgrading encrypted storage.

## Connect a private repository

Create the repository before requesting a token. GitHub can only limit the token to a repository that already exists.

![Repository access and permissions for one private vault](images/token.png)

### Prepare the repository

1. Choose **Use GitHub → New vault**. To move an existing blockchain vault, export it, turn off server sync, then choose **Settings → Move vault to GitHub**.
2. Enter a name such as **keyvault**. Spaces become hyphens. Choose **Create on GitHub**. On [GitHub](https://github.com/new), select your personal account, **Private** and **Add README**, then **Create repository**. You can also use a dedicated private repo you own.
3. Return to Keyvault, confirm the name and choose **My private repo is ready**.

### Give access to one repository

1. Select **Create a token on GitHub**. On the [fine-grained token form](https://github.com/settings/personal-access-tokens/new), set a name, owner and expiration. Choose **Only select repositories** and select just the vault repo.
2. Under **Repositories → Add permissions**, search for **Contents**, check it and close the menu. Set **Contents** to **Read and write**. Leave **Metadata** at **Read-only** and **Administration** off. Check for two repository permissions and zero account permissions.
3. Select **Generate token**. Paste it into **Repository token**, select **Connect GitHub**, verify the owner and name, then **Check repository**.
4. Choose **Download vault backup**. Save the file outside GitHub, then choose **Create GitHub vault** or **Switch to GitHub**.

> **No new tab?** Choose **Copy link**, open a new tab and paste the address. Or go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.

## Save and fill logins

Open the sign-in page and verify the address before working with a password. The panel uses the active HTTPS site to find matching logins.

![New login form with a fictional account](images/add.png)

### Save a login

1. Open **Vault → New login**. Check **Website**, including the HTTPS address and exact sign-in hostname. Enter the username.
2. For an existing account, replace the generated password with the current one. For a new account, use the same generated password on the website and in Keyvault. Expand **Generator options** to adjust length and characters.
3. Add notes or an authenticator if desired. Choose **Add credential** and check **Vault → All**.

### Fill or edit a login

1. Choose **This site**, check the account and select **Fill**. Verify the fields before submitting the website’s form. The page can read whatever you fill.
2. To find any login, select **All** and search by site, username or notes. Use the pencil to edit and select **Update credential**. Editing the vault does not change the password on the site.
3. Use the trash icon and **Confirm delete** to remove a login and its saved sign-in methods. Check that you can still sign in first.

> **Fill unavailable?** Check the scheme, hostname and port. A login for example.com will not fill on login.example.com. Update older hostname-only entries with their verified HTTPS address. Refresh the tab after an extension upgrade.

## Add an authenticator

A login can store one authenticator setup key. Keep the website’s recovery codes elsewhere so you can still get in if you lose access to Keyvault.

![A time-based code and countdown on a sample login](images/codes.png)

### Link the site

1. In the website’s security settings, choose the authenticator app option. If you see a QR code, look for a manual setup key.
2. Edit the login in **Vault**, or choose **New login**. Paste the Base32 setup key or full **otpauth://** link into **Authenticator**. A temporary code will not work as a setup key.
3. Check the type and settings. For a code-only entry, clear the generated password. Choose **Update credential** or **Add credential**.
4. Copy the code from the login card and enter it on the website to finish enrollment.

### Use the right kind of code

**Time (TOTP)** refreshes automatically. Click the digits to copy. If the countdown is nearly over, wait for a fresh code. Check the device clock if codes fail.

**Counter (HOTP)** starts at the site’s **Next counter**, often zero. **Generate code** saves the next counter. Copying again keeps the same code. **Next code** consumes another value.

> **Use HOTP on one device at a time.** Sync before switching. Two offline devices can reuse a counter. If you advance too far, follow the site’s instructions to resynchronize.

## Use a passkey

Keyvault can create and use software passkeys on compatible HTTPS pages. You can attach several to a login. The website must support WebAuthn ES256.

![Keyvault requests confirmation for a sample passkey](images/passkey.png)

### Register or sign in

1. Open the site’s security or sign-in page. Unlock Keyvault and choose **Vault → This site → Use passkeys on this tab**. Wait for **Ready**.
2. On the website, choose the option to add a passkey or sign in with one. Verify the site, passkey domain and account shown in the panel.
3. To register, select a matching login or **New login**. To sign in, select the saved account.
4. Enter your passphrase only in the panel if asked. Choose **Save passkey** or **Sign in**. Wait for site confirmation. If verification is required and you have no passphrase, add one in Settings or choose **Use browser instead**.

### If the browser prompt appears

Cancel a prompt that started too early, enable Keyvault for this tab and retry. **Use browser instead** lets another provider handle a request. Some requests, including those for external security keys, stay with the browser.

**Stop**, changing tabs, leaving **This site**, navigation or locking ends the connection. For an existing device-bound passkey, add another passkey on the site.

> **Removing a sign-in method?** Register an alternative first. Revoke the old method on the website, then use **Edit login → Remove → Update credential**. Earlier encrypted revisions may remain.

## Back up your passwords

Keep the key and the records separately. A new browser needs the original key file even if you remember your previous passphrase and recovery code.

![Settings showing encrypted export, import and vault backup](images/settings.png)

### Save the key

Select **Settings → Download vault backup**. Save **keyvault_backup.json** or the older **encryption_key.json** in protected storage outside the vault repository. This file contains unencrypted key material. Anyone with it and the encrypted records can read the vault.

### Save the records

Select **Settings → Export encrypted JSON**. The dated file contains current logins, authenticator settings, HOTP counters and passkey private keys. Refresh it after important changes. GitHub sync uses a separate signed file called **keyvault-v1.json**.

### Import records

1. Open the vault with its matching key and choose **Settings → Import CSV or encrypted JSON**.
2. Select a dated encrypted export or a password CSV. Review the imported and skipped counts. Existing website and username pairs are skipped.
3. Verify recent logins in **Vault → All**. Test recovery in a separate profile before retiring the original browser.

> **CSV exposes your passwords.** It omits passkeys and authenticator secrets. Keep temporary CSV files private and remove them when finished. Keep independent access to your GitHub account outside this vault.

## Sync between browsers

GitHub vaults save locally first. Keyvault syncs after edits and checks for changes every minute while the panel is open and unlocked. The repository receives an encrypted history of your vault.

![Sync shows the private repository and last verification](images/sync.png)

### Check the latest copy

1. Open **Sync** and check the repository name. Choose **Sync now** and wait for **Verified on GitHub**. If you were offline, keep the panel open until pending changes finish.
2. On the second browser, follow [Restore access](#restore-access) once. On later visits, unlock the panel and select **Sync now**.
3. Check the newest login in **Vault → All**. When **Needs review** appears, compare the two versions. Choose **Keep this device** or **Keep GitHub version** for each conflict, then **Resolve and sync**.

### Replace a token

In **Sync → Disconnect or replace token**, choose **Disconnect GitHub**. Connect a valid token for the same account and repository. Disconnecting keeps the local vault. Revoke the old token separately on GitHub.

GitHub can see repository metadata, file sizes and update times. Keep an independent backup. A repository owner can remove or rewrite history.

> **Already using a wallet?** The GitHub backup under **Manual uploads** is one-way. Use **Move vault to GitHub** for two-way sync. This leaves old chain records and manual backups in place.

## Lock or log out

**Lock vault** ends remembered access and keeps your data. It’s available with a passphrase. **Log out** erases this profile’s copy and returns to setup.

![Logout confirmation with a reminder to save the vault backup](images/logout.png)

### Choose when to unlock

In **Settings → Browser protection**, choose **Change protection** and enter your current passphrase, or **Add passphrase**. Removing a passphrase cancels its recovery code.

The default locks after five minutes of inactivity or when you close the panel. **Hourly**, **Daily**, **Weekly** and **Monthly (30 days)** count from your last unlock. A key stays on disk across restarts. Anyone using this profile can open the vault until it locks.

**After browser restart** locks when Chrome fully exits or the extension reloads. **On screen lock or browser restart** also locks on a screensaver or screen lock. Allow Chrome’s optional idle permission for that choice.

### Clear this browser

1. Check **Sync** for pending changes. In GitHub mode, wait for **Verified on GitHub**. Note the owner and repository name. If you want to test a restore, keep another working browser intact.
2. In **Settings**, choose **Download vault backup** and **Export encrypted JSON**. Check both files. Make sure you can access GitHub independently and create a new token if needed.
3. Choose **Log out**, review the warning, check the acknowledgment and choose **Log out and clear local vault**. Unsynced edits will be lost.
4. When **Protect this browser** appears, follow [Restore access](#restore-access) to return to your vault.

> **What gets cleared?** All Keyvault panels in this profile lose local keys, logins, tokens, settings and session data. Downloaded files, other profiles, GitHub files and blockchain records stay in place. Logging out does not revoke a token on GitHub.

## Restore access

If you see [Unlock Keyvault](https://github.com/lousydropout/keyvault/blob/main/docs/guide/images/unlock.png), use your local passphrase. If you forgot it, choose **Use recovery code**, enter this browser’s code, type a new passphrase twice and select **Reset passphrase**. This restores the five-minute lock. A cleared profile needs a restore instead.

![Restore from GitHub asks for the original private vault key file](images/restore.png)

### After logout or on a new device

1. Complete **Protect this browser**. If you use a passphrase, save the new recovery code.
2. Choose **Use GitHub → Restore**. Paste a valid repository token or [create a replacement](#connect-a-private-repository). Choose **Connect GitHub**.
3. Check the account, enter the repository name alone and select **Check repository**. For a legacy backup with numbered .enc files only, select the older backup option before checking.
4. Select the original **keyvault_backup.json** or **encryption_key.json**. If another browser still opens the vault, use **Settings → Download vault backup** there.
5. Choose **Restore from GitHub**. For numbered files use **Import and start sync**. Check recent logins under **Vault → All** and verify the status in **Sync**.

### If the file does not work

Keyvault reads **keyvault-v1.json** from GitHub itself. The dated encrypted export is for importing records after you have the right key. Neither file replaces your key.

> **Keep the original browser.** If no working profile or matching key file remains, GitHub access alone cannot decrypt the vault. The old recovery code stops working when local storage is cleared.

## Publish to a blockchain

Choose this route for wallet-approved publication of encrypted records. You can use GitHub instead and skip this page.

![Manual uploads and optional automatic sync in blockchain mode](images/wallet.png)

### Set up or recover

1. Under **Blockchain**, enter your public wallet address. Choose **Confirm**, verify it and select **Continue**. Never enter a seed phrase or private wallet key.
2. For a new vault choose **Generate new vault key**, **Download vault backup** and **Done with setup**. For an existing vault choose **Import vault backup** or **Import existing backup**, even if network discovery fails. Select the original key file.
3. Check **Settings → Enabled chains**. Select **Vault → All** and verify recent entries.

### Publish pending edits

In **Sync → Manual uploads**, choose **Open** for the target network. Connect the same account on the [wallet site](https://dapp.blockchainkeyvault.com). When you see **Ready for updates**, keep that tab active and choose **Push** in the panel. Review the account, network and fees before approving. Base uses ETH and Astar uses ASTR. Check confirmation before retrying an interrupted transaction.

### Share pending edits

Optional **Sync → Set up automatic sync** needs a trusted HTTPS server ending in **/sync**. Use the same vault and server on both browsers and choose **Enable sync**. Leave it off to avoid sending edits to a sync server or Turso. Never paste a database token.

> **Public records can be permanent.** Others can see encrypted records, wallet addresses and transaction timing. Server sync does not publish to a blockchain. See the [privacy policy](https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md).
