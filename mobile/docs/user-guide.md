# Keyvault Mobile user guide

The mobile preview is a separate app. It stores passwords in an encrypted vault on your phone. Choose a login to fill in an app or on a website. You can use the vault offline without a wallet.

> **Mobile preview 0.1.0 · Browser transfers with 0.7.0**
>
> Use test accounts only. Android has been tested on an emulator. The iPhone app and AutoFill extension still need a signed build and device testing. Keep your current password manager and recovery materials. The illustrations show Android with synthetic accounts.

## Start here

1. **Prepare your phone.** Set a screen lock. On Android 11 or later, open the preview APK from a trusted build and tap **Install**. On iOS 15.1 or later, you need a signed build with the AutoFill extension. See [Build and install](../README.md#build-and-install) in `mobile/README.md`.
2. **Create your vault.** Open Keyvault, tap **Create vault** and follow the device prompt. Anyone who can unlock this phone can open the vault. There is no separate mobile master password. If you cancel authentication, return to Keyvault and retry the device prompt.
3. **Choose how to start.** On the **Your first login** screen, tap **Add a login** to try the example below. If you already use the extension, tap **Import passwords** for transfer options.

<img src="locked.png" width="216" alt="Keyvault lock screen with the Unlock Keyvault button" />

**Before relying on the phone**, [make an encrypted backup](#back-up-and-restore-your-vault). Without a usable phone or the backup and its matching code, phone-only changes can be lost permanently. There is no automatic sync with the browser.

### In this guide

- [Save and manage passwords](#save-and-manage-passwords)
- [Fill passwords in Android apps](#fill-passwords-in-android-apps)
- [Use Chrome or iPhone AutoFill](#use-chrome-or-iphone-autofill)
- [Back up and restore your vault](#back-up-and-restore-your-vault)
- [Move logins between phone and browser](#move-logins-between-phone-and-browser)
- [Troubleshoot common problems](#troubleshoot-common-problems)

## Save and manage passwords

Try these steps with a made-up login. Saving a password in Keyvault does not create an account or change a password on a website.

### Save your first login

1. In **Vault**, tap **Add a login** or the **+** beside **Passwords**.
2. In **Website**, enter `accounts.example.org`. In **Username or email**, enter `alex@example.org`.
3. Tap **Generate password** to create a 24-character password. For an existing account, enter its current password instead.
4. Add **Notes** if needed. Tap the star to mark a favorite, then **Save login**.
5. Tap the padlock, then **Unlock Keyvault**. Authenticate and open **Favorites**. Look for the account you just saved.

<img src="list.png" width="216" alt="Passwords screen with search, favorites, a plus button and test accounts" />

### Customize a password

Open **Generator**. Set **Length** from 12 to 64 and choose lowercase letters, uppercase letters, numbers or symbols. Tap **Generate again** (refresh icon) to replace the suggestion. Tap **Use in a new login**, complete the fields and tap **Save login**.

### Find, edit or remove an entry

- **Find** a website, username, note or linked app with **Search logins**. Tap **All** to leave Favorites. The sort icon switches between alphabetical and most recently updated.
- **Edit** a login by tapping its name. Tap the eye to show or hide the password. After editing, tap **Save changes**.
- **Copy** a password with the two overlapping squares beside the entry. Prefer Autofill when available because the clipboard contains readable text.
- **Delete** a saved copy with **Delete login** and confirm **Delete**. Tap **Cancel** to keep the login. The account, other devices and previous backups stay unchanged.

> **Save before switching apps.** Keyvault locks when it goes into the background or after two minutes without touch input. Locking discards unsaved changes. To lock immediately, use the padlock or **Settings → Lock now**.

## Fill passwords in Android apps

Choose Keyvault as your phone’s password provider, then tell it which installed app may receive a saved login. For a website, follow the [Chrome steps](#use-chrome-or-iphone-autofill) instead.

### Enable Keyvault on Android 11 or later

1. Open **Keyvault → Settings**. Under **Password provider**, tap **Open autofill settings** if shown.
2. Select **Keyvault** as the preferred service. If the shortcut is unavailable, search Android Settings for **Autofill** or **Passwords, passkeys & autofill**.
3. Return to Keyvault and unlock it. Reopen **Settings** and look for **Autofill enabled**.

**After testing**, you can return to Android’s password settings and select your previous provider. Changing providers does not move your saved logins between apps.

<img src="settings.png" width="216" alt="Android settings in Keyvault showing Autofill enabled, Backups and transfers, and Lock now" />

### Link a login and fill a form

1. Open a saved login or tap **+**. Tap **Link an Android app**. An app link can take the place of a website.
2. Check the package name, such as `com.example.app`. Choose it only if you recognize the installed app. Tap **Save changes** or **Save login**.
3. In that app, tap the password field and select **Unlock Keyvault**. Authenticate, check the app named in the prompt and select your username. Check both fields before signing in.

### Save from another app on Android 14 or later

Apps that use Credential Manager can ask Keyvault to save or update a password. Choose Keyvault and authenticate. Verify the app and account, then tap **Save** or **Update**. Tap **Cancel** to keep the existing password. If the system picker reappears, dismiss it too. Ordinary Autofill forms only fill saved entries.

> **If the app changes**, check its identity before linking it again. Keyvault checks both the package name and the app’s signing certificate. To remove a link, tap the **Unlink app** icon next to it and save. An entry needs a website or another app link to remain valid.

## Use Chrome or iPhone AutoFill

### Match the sign-in address

Save the exact host shown on the HTTPS sign-in page. Use the default HTTPS port (443). Browser extension links and parent-domain matches do not extend mobile Autofill. A site may use a different address for sign-in than for its home page.

| Address in the browser | Saved website | Result |
| --- | --- | --- |
| `https://accounts.example.org/login` | `accounts.example.org` | Matches |
| `https://example.org` | `accounts.example.org` | Different host |
| `http://accounts.example.org` | `accounts.example.org` | No HTTPS |

### Chrome on Android

1. [Enable Keyvault in Android](#fill-passwords-in-android-apps) first. Open Chrome’s menu and tap **Settings → Autofill services**. If menus differ, look for the Autofill provider setting.
2. Choose **Autofill using another service** and tap **Restart Chrome**. This changes the provider Chrome uses for other form data too.
3. Open the sign-in page in Chrome stable. Tap the password field and choose **Unlock Keyvault**. Authenticate, check the domain and select your account.

The Android preview supports the official stable Chrome app. Other browsers and embedded web forms may show no suggestion. See [Google’s Chrome Autofill help](https://support.google.com/chrome/answer/142893?co=GENIE.Platform%3DAndroid&hl=en) for menu variations.

### iPhone and Safari

1. With a signed build installed, search iPhone Settings for **AutoFill & Passwords** or **Password Options**. Labels vary by iOS version.
2. Turn on password AutoFill and enable **Keyvault** as a provider.
3. In Safari or an associated app, tap the sign-in field. Open the password picker, choose **Keyvault**, authenticate and select the matching login.

The iPhone extension is designed to fill existing passwords. This path still needs signed device testing. Add or update them in Keyvault. If an app supplies no matching website, the extension cannot offer a login. See [Apple’s iPhone AutoFill guide](https://support.apple.com/guide/iphone/automatically-fill-in-strong-passwords-iphf9219d8c9/ios).

> **Check the destination.** Cancel if the app or domain looks unfamiliar. Avoid copying a password to work around a mismatch. Copying puts the password on the system clipboard.

## Back up and restore your vault

Mobile changes stay on the phone until you export them. Make a new encrypted backup after changes and before removing the app, resetting your screen lock or replacing your phone.

### Create a mobile backup

1. Open **Settings → Backups & transfers → Create encrypted backup**.
2. Write down all eight groups of the recovery code while the screen is open. Give the code a label, such as the backup date. Keep this record somewhere private, separate from the file.
3. Enter the last four characters to confirm. Tap **Save encrypted file** and choose a location you can reach if you lose the phone.
4. Give the file a matching label, such as `mobile-2026-12-17.json`. Confirm **Encrypted file saved** and check the file is present. Returning to the lock screen is expected.

> **Every backup has a different code.** You need the whole code for that specific file. Keyvault cannot recover it. The four characters you entered only confirm the download. If the full code is lost, that file cannot be opened. While you can still open the vault, make another backup and record its new code.

### Restore on a second phone

1. Create or unlock the destination vault. Go to **Settings → Backups & transfers → Restore a backup**.
2. Choose the encrypted mobile file. Enter the full **Mobile recovery code**, tap **Unlock and review** and authenticate.
3. On **Review import**, check the new accounts and counts of skipped duplicates and conflicts. Go back to cancel before saving. **Import logins** is disabled when there are no new entries. Otherwise tap it and look for **Import saved**. Existing entries stay unchanged.
4. Lock and reopen the destination vault. Check a known test login, its password, notes and favorite status. Verify Android app links before using them.

### Before you retire the old phone

Keep the original vault until you have checked the restored copy. A mobile backup includes your logins, notes, favorites and Android app links as they were when you saved it. An older file can bring back a login you deleted later.

## Move logins between phone and browser

Each transfer is a one-time copy. Later changes stay on the device where you make them. For a full copy of the phone vault, use a [mobile backup](#back-up-and-restore-your-vault).

> **Protect the extension key.** The extension’s **Download vault backup** creates an unencrypted key file. It can decrypt the exported passwords. A current master key can also sign sync updates. Keep the key private and separate from the encrypted export. Never send the two together.

### From the extension to your phone

1. In the [0.7.0 extension](../../docs/guide/keyvault-user-guide.md#back-up-your-passwords), choose **Settings → Import and export → Export encrypted JSON**. This creates a dated file ending in `.encrypted.json`. Avoid the unencrypted CSV option.
2. Select **Settings → Vault backup → Download vault backup** for that same vault and confirm the download. The key is named `keyvault_backup.json` or, for an older vault, `encryption_key.json`. Transfer each file to the phone separately using a private method.
3. On your phone, open **Settings → Backups & transfers → Import from extension**. Select the **encrypted export first**.
4. Tap **Choose vault key** and select the matching key file. Authenticate, check the preview and tap **Import logins**. Go back before importing to cancel. Check a known entry in **Vault**.

### From your phone to the extension

1. Obtain the key file for the **destination** extension vault. On the phone, tap **Settings → Backups & transfers → Export for extension**.
2. Choose that key file, authenticate and save the encrypted JSON. Give it a distinct name, such as `for-browser.json`.
3. Transfer the encrypted JSON to your computer. Unlock the destination extension, open **Settings → Import and export → Import encrypted JSON** in 0.7.0 and choose that file. Selection starts the import immediately. Check imported and skipped counts. The extension skips matches on URL, username and field mappings and values, even with a different password. Verify the accounts before discarding the source.
4. Remove temporary transfer copies, especially the unencrypted key on the phone. Keep your protected original recovery materials.

### What carries over

Browser transfers include web addresses, usernames, passwords and login notes. They omit standalone secure notes, site icons, provider credentials, earlier messaging records and vault history.

Encrypted transfers with Chrome 0.7.0 preserve linked sites, extra sign-in field mappings, authenticator setup keys, HOTP counters and passkeys, including logins without passwords. The mobile preview stores these for backup only. It does not sync with GitHub or S3. Use Chrome to generate codes or sign in with passkeys. A backup is a snapshot. Check the latest HOTP counter before using a restored login. Favorites and Android links stay in the mobile backup. An app-only login or a line break in the website, username, password or login note blocks the entire phone-to-browser export. Keep your entries intact and use a mobile backup in that case.

## Troubleshoot common problems

### Which file do I need?

| What you want to do | What you select first | What you need next |
| --- | --- | --- |
| Restore a phone backup | Mobile backup JSON | That file’s full mobile recovery code |
| Import browser logins on the phone | Extension’s encrypted JSON | The matching extension key file |
| Export phone logins for the browser | Destination extension key file | Device authentication, then save the new JSON |

A browser recovery code resets only its original, intact browser profile. It cannot open a mobile backup. A mobile code cannot replace a browser vault key. The phone may suggest `keyvault.encrypted.json` for both kinds of export. Rename each file by purpose and date so you can tell them apart.

### Keyvault will not unlock

Check that the device screen lock is still enabled. Tap **Unlock Keyvault** and finish the device prompt. If this fails, restart Keyvault. Avoid clearing app data, resetting the screen lock or uninstalling while the phone holds your only copy.

### No password appears

Check the selected system provider. In Chrome, check its separate Autofill setting and restart it. Verify the exact HTTPS sign-in host or Android app link. In Keyvault, clear the search and tap **All**. Some forms cannot be matched safely.

### Import failed or added nothing

- **Could not import.** Check the file type and matching key or code. The file picker locks Keyvault. Authenticate again. For **Invalid login backup** in the extension, keep the source and export again with a compatible version. Incomplete or unsupported structured files are rejected as a whole. Older encrypted CSV-only files still work.
- **No new logins.** Mobile imports skip an entry if its ID already exists or if the username matches an existing login for that site or app. Review conflicts and edit the saved entry manually if you know which password is current.

### A save failed or an edit disappeared

Check free storage. Unlock again to load the latest saved vault, then check the entry before retrying. Save edits before leaving the app. This preview has no automatic sync, password history, passkey signing or one-time code generator.
