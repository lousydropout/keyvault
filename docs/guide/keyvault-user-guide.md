# Keyvault user guide

Chrome extension 0.3.0 | December 2026

[Set up your vault](#set-up-your-vault) · [Save and fill logins](#save-and-fill-logins) · [Back up your passwords](#back-up-your-passwords) · [Publish to a blockchain](#publish-to-a-blockchain) · [Sync between browsers](#sync-between-browsers) · [Restore access](#restore-access)

## Set up your vault

Keyvault keeps logins in Chrome’s side panel. You can save and edit them locally, share encrypted changes between browsers, or publish encrypted backups to a blockchain.

### Install or upgrade

1. Open [Keyvault Password Manager in the Chrome Web Store](https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo). Choose **Add to Chrome** and confirm. Open Chrome’s Extensions menu and select Keyvault.
2. On **Protect this browser**, choose a unique passphrase of at least 15 characters. Save the displayed recovery code somewhere secure outside this Chrome profile.
3. Check **I saved my recovery code**, enter the passphrase twice and select **Encrypt local vault**.

> **Upgrading from 0.2.0?** Keep the existing installation. If you still have the old version, download its encryption key and export your credentials as encrypted JSON first. Complete the protection screen, then check **Creds** in the **All** view. If your logins are there, skip the new vault steps.

### Create a new vault

1. When asked for your pubkey, enter your wallet’s public address starting with **0x**. Select **Confirm**, verify the address, then choose **Continue**. Never enter your wallet seed phrase or private key.
2. Let Keyvault check the networks. If you already have a vault, follow **Restore access** below, even if a network is unavailable.
3. For a new vault, choose **Generate new vault key** if offered. Select **Download vault backup**, move the file to secure storage and choose **Done with setup**.

**First check.** In **Settings**, verify your wallet address. Keep the downloaded file private. Anyone with it can decrypt your vault data and sign sync updates.

## Save and fill logins

Open the sign-in page in Chrome and check the address bar before working with a password.

![New Credential form with a synthetic login](images/add.png)

### Save a login

1. Choose **Actions** then **New Credential**.
2. Check the **URL**. Include https:// and the exact sign-in hostname. Enter the username.
3. For an existing account, replace the generated password with the current one. For a new account, use the same generated password on the website and in Keyvault.
4. Add an optional description and select **Add credential**. Check **Creds** to confirm it was saved.

### Fill a login

1. Open the matching HTTPS sign-in page. Under **Creds**, select **Current Page**.
2. Select the left arrow (**Fill this page**) on the login card. Check the fields before you sign in.

### Change or remove a login

Under **Creds**, switch to **All**. Choose **EDIT**, make changes and select **Update credential**. Use **DELETE** to remove a saved login. Changing the saved password does not change it on the website.

> **Fill unavailable?** Check the hostname and port. A login for example.com will not fill on login.example.com. For older records, edit the URL to include https:// after verifying the site.

## Back up your passwords

Keep two files. The vault backup holds your key. An encrypted export holds the logins you want to restore, including edits you have yet to publish.

![Settings with vault backup, export and import controls](images/settings.png)

### Save the key

Open **Settings** and select **Download vault backup**. Look for **keyvault_backup.json** or **encryption_key.json**. This file is unencrypted. Keep it in protected storage separate from the export. Remove extra copies from Downloads after checking your secure copy.

### Save the records

1. In **Settings**, select **Export as Encrypted JSON**.
2. Keep the dated export somewhere you can reach if this device fails. Refresh it after important changes.
3. Before replacing a device, test the key and export in a separate Chrome profile. Follow **Restore access** and check a recent login before removing the old profile.

### Import from Chrome

Under **Settings**, choose **Import from File** and select a Chrome password CSV. Review the imported and skipped counts. Check the results under **Creds** in **All**.

> **CSV exposes passwords.** Anyone who can read the file can read the logins. Use encrypted JSON for routine backups. Remove temporary CSV copies once you have verified the import.

## Publish to a blockchain

Use this option when you want a public record of encrypted updates. You can save several edits locally before paying a network fee to publish them.

### Choose a network

In **Settings**, find **Enabled Chains**. Turn on your preferred network. Publishing on **Base** costs ETH on Base. Publishing on **Astar EVM** costs ASTR. Check that your wallet holds the fee token on the selected network.

### Send pending changes

1. Open **Sync**. Find your network in the chain list below **Automatic sync**. A count of entries behind indicates that the chain is missing updates. One entry can contain several logins.
2. Choose **Open** on that row. Check that the tab is on [dapp.blockchainkeyvault.com](https://dapp.blockchainkeyvault.com). Connect the same wallet and select the requested network.
3. Keep that tab active. Reopen the extension side panel, choose **Sync**, then **Push** on the same network.
4. Verify the account, network and fee in your wallet before approving each transaction. Keep the tab open until the website reports success. Check **Sync** for **Up to date**.

### If the process stops

If your wallet already submitted a transaction, check its status before trying again. Under **Saved publication**, use **Check confirmation** if offered. If asked for a transaction hash, use the one from the original wallet activity. If no transaction was sent, reconnect the original wallet and choose **Resume** when available.

> **Before approving**, consider what becomes public. Others can see the encrypted records, wallet address and transaction timing. Editing or deleting a login cannot erase previously published copies. The wallet website never needs your vault backup or passphrase.

## Sync between browsers

Automatic sync is an optional preview. A compatible server stores encrypted edits so another browser can receive them before you publish to a blockchain. You can skip this section if you have no trusted service.

![Automatic sync panel showing the example service address](images/sync.png)

### Connect each browser

1. Set up each browser with the same wallet address and vault backup. Each profile can have its own local passphrase.
2. Obtain a compatible HTTPS service address ending in **/sync** from your service operator. The example address in the screenshot is a placeholder. Never enter a database token.
3. In **Sync**, enter the address under **Automatic sync**. Verify it before choosing **Enable sync**. The first successful transfer ties this profile to that address.
4. Keep both panels open and unlocked. Select **Sync now** and check a recent edit on the other browser.

### Resolve competing edits

If two browsers changed the same login, compare the dates, website and username. Use **Reveal details** only in private. Choose **Keep this version** for the correct entry. Both revisions stay in history.

### Pause sharing

Use **Turn off** in each profile you want to disconnect. This stops future checks. It does not erase earlier transfers or disable other browsers. The service can see update times and record sizes.

> **Cache checked** means the service was contacted. Changes can still be pending on-chain. Use **Push** and confirm with your wallet when you want to publish.

## Restore access

Choose the path that matches what you still have. Keep the original installation intact while you verify your recovery options.

![Unlock Keyvault screen with the recovery option](images/unlock.png)

### I forgot my passphrase

If the original browser data is still present, open **Unlock Keyvault** and select **Use recovery code**. Enter that profile’s local recovery code, type a new passphrase twice and choose **Reset passphrase**. Lock and unlock once to check the new passphrase.

### I’m moving to another browser

1. Install Keyvault and complete **Protect this browser**. Save the new local recovery code. Enter the same public wallet address.
2. If asked, select the networks you used. Choose **Import vault backup** or **Import existing backup**. Select your vault backup or legacy 0.2.0 encryption key JSON inside the extension.
3. Check **Creds** in **All** for published logins. For a saved snapshot, choose **Settings**, then **Import from File** and select the encrypted export made with that key. Check recent edits before retiring the old device.

### My vault looks empty

Check the wallet address, network and **All** view. If a network was unavailable, retry when connected. If another browser still opens the vault, download the key and export the records there before trying again.

> **If you lose every copy of the vault key**, the wallet alone cannot decrypt the records. A local recovery code requires the original browser data. It cannot recreate a deleted profile.

**When you finish**, select **Lock vault**. The panel also locks after five minutes without keyboard or pointer input.
