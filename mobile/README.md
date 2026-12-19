# Keyvault Mobile

**[User guide](docs/user-guide.md)** · [Download the PDF](../output/pdf/keyvault-mobile-user-guide.pdf)

Keyvault Mobile is a React Native password manager with a native password provider on each platform. It works offline. You can create a vault with your device lock, save and search logins, star favorites, generate passwords, and use those passwords in supported apps.

**Development preview. Use test accounts.** Android has been tested on an emulator. iOS still needs a signed build and physical-device testing. Keep your original password store and recovery material until you have independently verified a restore.

<p>
  <img src="docs/locked.png" width="30%" alt="Keyvault unlock screen" />
  <img src="docs/list.png" width="30%" alt="Seven synthetic logins in the vault" />
  <img src="docs/settings.png" width="30%" alt="Autofill and backup controls" />
</p>

## First use

1. Set a device passcode or PIN. Open **Keyvault → Create vault** and authenticate. Anyone able to pass this device check can unlock the vault. There is no separate mobile master password.
2. Tap **+** to add a login or use **Import passwords**. For a website, use its exact sign-in domain, such as `accounts.example.org`. To generate a password, choose **Generate password** in the editor or adjust length and character types in **Generator**.
3. Open **Settings → Open autofill settings** and enable Keyvault. When prompted in another app, unlock and explicitly select the login. If a site or app cannot be matched, Keyvault withholds the password.
4. Create an encrypted backup. The phone is the only copy of new changes until you export them. Save edits before switching apps because locking discards unsaved drafts.

## Build and install

Use Node.js 22.11 or newer. From the repository root run `cd mobile && npm ci`. The mobile npm project is separate from the Bun workspaces to isolate the React Native and React 19 dependencies. All commands below start in `mobile/`.

### Android

Use JDK 17 or 21 with the Android SDK. Install platform 36, Build Tools 36.0.0 and 35.0.0, NDK 27.1.12297006, CMake 3.22.1 and platform-tools. Set `ANDROID_HOME` and add its `platform-tools` directory to your PATH. Use an Android 11 or newer phone or emulator.

```bash
cd android
./gradlew :app:assemblePreview -PreactNativeArchitectures=arm64-v8a,x86_64
adb install -r app/build/outputs/apk/preview/app-preview.apk
```

The standalone preview uses application ID `com.keyvault.preview` and local debug signing. It bundles JavaScript and has no Internet permission. The release variant needs your own signing setup. For development, run `npm start` and `npm run android` in separate terminals in `mobile/`. The debug variant uses Metro and a different app sandbox. Use synthetic data only.

- **Android 11+** uses the [Autofill framework](https://developer.android.com/identity/autofill/autofill-services) for recognized login forms. For native apps, edit the login and tap **Link an Android app**. Check the package name before saving. Matching uses that package and its signing certificate. If the signer changes, verify the app again before relinking.
- **Android 14+** also supports [Credential Manager](https://developer.android.com/identity/sign-in/credential-provider) password retrieval and saving. If an app requests a save, review the target and account before confirming. Ordinary Autofill forms support filling only. Create those entries in Keyvault.
- **Web logins** require a matching HTTPS host. After enabling Keyvault in Android, select **Chrome → Settings → Autofill services → Autofill using another service → Restart Chrome**. Tap the password field and select **Unlock Keyvault**. Check the domain before choosing an account. The Android browser allowlist currently includes only signed Chrome stable, pinned using [Google's published signing identity](https://www.gstatic.com/gpm-passkeys-privileged-apps/apps.json). Other browsers, ambiguous forms, untrusted web views and cross-domain forms can be declined.

If the settings shortcut is unavailable, search Android Settings for **Autofill** or **Passwords, passkeys & autofill** and select Keyvault as the preferred service. Labels vary by device.

### iOS

Use macOS, Xcode with the iOS 18 SDK or newer, Ruby, Bundler, CocoaPods and an Apple development team that can provision App Groups and Password AutoFill. The deployment target is iOS 15.1.

```bash
bundle install
cd ios
bundle exec pod install
open Keyvault.xcworkspace
```

1. Select a team and unique bundle identifiers for **Keyvault** and **Autofill**. Keep the extension identifier prefixed with the app's identifier.
2. Enable [AutoFill Credential Provider](https://developer.apple.com/documentation/AuthenticationServices/ASCredentialProviderViewController) and [App Groups](https://developer.apple.com/documentation/security/sharing-access-to-keychain-items-among-a-collection-of-apps) on both targets. Replace `group.com.keyvault.shared` in `ios/Vault.entitlements` and `ios/VaultStore.swift` with the same registered group. The group is also the Keychain access group.
3. Run `npm start` from `mobile/` for a debug build. Build the **Keyvault** scheme on a passcode-protected device. Confirm that the signed app embeds `Autofill.appex`.
4. Search Settings for **AutoFill & Passwords** or **Password Options**. Enable Keyvault, then open the password picker in Safari or an associated app. Select Keyvault and authenticate. The extension filters by supplied domain. It declines empty service identifiers. It does not publish a QuickType username index or save new passwords from the extension.

## Backups and transfers

Choose **Settings → Backups & transfers**. The system file picker locks the vault. Authentication reopens the latest local contents before any merge.

If your extension shows **Download encryption key** in place of **Download vault backup**, use that button to save `encryption_key.json`. This older key works with the encrypted JSON from the same vault.

| Action | What to use |
| --- | --- |
| **Import from extension** | Use the updated extension's **Settings → Import and export → Export encrypted JSON**. Separately use **Download vault backup**. On the phone choose the encrypted JSON first, then the original `keyvault_backup.json` or `encryption_key.json`. Review the count and accounts before importing. |
| **Export for extension** | Select the intended extension vault's key file. The phone encrypts the web logins with that key. Save the resulting JSON, then select **Settings → Import and export → Import encrypted JSON** in the unlocked extension. |
| **Create encrypted backup** | Record the newly generated recovery code, confirm its last four characters and save the encrypted mobile file. Every export has a different code. Keep each file and its code separately. |
| **Restore a backup** | Create or unlock the destination vault. Choose the mobile file, enter its matching recovery code, unlock, review and import. This keeps mobile IDs, favorites, notes and Android app links. Check the links on the new device. |

The browser's [vault backup](../docs/reviews/2026-12-13-vault-secret.md) is an **unencrypted key** with decryption and sync signing authority. The phone uses it in memory for the selected transfer. Protect it during transfer, check the destination before exporting, and remove temporary copies. A browser recovery code, mobile recovery code and vault backup key are three distinct things.

Imports add new logins. Existing IDs or matching site/app and username pairs are skipped, including conflicts. Reconcile password changes manually. An older file can reintroduce a deleted login. Use a fresh export and verify the list.

Encrypted transfers with the Chrome 0.7.0 candidate preserve authenticator setup keys, HOTP counters and passkeys, including logins without passwords. The mobile preview stores these for backup only. It does not connect to your GitHub vault. Use Chrome to generate codes or sign in with passkeys. A backup is a snapshot. Check the latest HOTP counter before using a restored login. Phone-to-extension export declines app-only logins and multiline fields to avoid losing data in the browser CSV reader. Use the mobile archive for a full copy.

## Storage and limitations

- [Android](android/app/src/main/java/com/keyvault/VaultStore.kt) wraps a random vault key with an authentication-bound [Keystore key](https://developer.android.com/privacy-and-security/keystore). It writes the AES-GCM ciphertext atomically in no-backup storage and checks for intervening saves. The app and provider authenticate separately.
- [iOS](ios/VaultStore.swift) uses CryptoKit AES-GCM, a file with complete protection in the shared container, and a [passcode-bound Keychain item](https://developer.apple.com/documentation/security/ksecattraccessiblewhenpasscodesetthisdeviceonly) requiring user presence. The extension reads the same vault.
- The phone stores a snapshot of current logins. It has no revision journal, chain submission, hosted sync, passkey signing, code generation, or wallet private key management. Removing the app, resetting device security or losing access to the key can make local data unrecoverable.
- The vault locks on backgrounding or two minutes without touch input. Android blocks screenshots. iOS covers the app switcher but does not prevent screenshots. Copying places plaintext on the system clipboard. iOS requests local-only expiration after 30 seconds. Android marks it sensitive and attempts to clear the same clip after 30 seconds, subject to background restrictions. Prefer autofill.
- The app holds decrypted values in memory while unlocked. JavaScript strings cannot be reliably erased. These controls need independent security review before real-world use. The local vault is limited to 8 MiB and picked files to 16 MiB.

## Verification

After installing root and mobile dependencies, run `npm run test:transfer` from `mobile/` to exercise the Chrome and mobile codecs together with generated test data.

```bash
npm run typecheck
npm test
npm run test:coverage
npm run test:transfer
npm audit
cd android
./gradlew :app:testDebugUnitTest
```

The 84 TypeScript tests cover password generation, login validation, import conflicts, OTP and passkey formats, encrypted transfers with independent Web Crypto fixtures, recovery and corruption. Use Node.js 24 to reproduce the coverage report for [model](src/model.ts), [methods](src/methods.ts) and [transfer](src/transfer.ts). The percentages cover those modules only. The UI, device bridge, Android and iOS code require separate checks.

The nine Android unit tests cover origin matching, app signing identities and session key erasure. Run `bun run test` at the repository root for the existing suites, including encrypted browser export.

### Android end-to-end tests

Install the [Android build prerequisites](#android), Android SDK Command-line Tools (latest) and Bun. Enable emulator acceleration. From the repository root on an x86-64 Linux host run

```bash
bun install
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" emulator platform-tools 'system-images;android-37.0;google_apis;x86_64'
cd mobile
npm ci
npm run test:e2e
```

On an ARM64 host use the `arm64-v8a` image instead. The [runner](test/e2e/android.mjs) builds the standalone preview, creates a disposable API 37 Pixel 8 emulator, sets a test PIN and enables both providers. It uses synthetic data, checks the emulator identity before making changes and removes the temporary emulator after the run. It needs no connected phone, Metro server or real vault.

The [five scenarios](android/e2e/src/androidTest/java/app/keyvault/fixture/VaultTest.kt) exercise the app and system UI in English.

1. Generate a password, favorite a login, background the app, cancel authentication, reopen, edit, restart, search and delete.
2. Restore an encrypted backup into a fresh vault, first rejecting a wrong code, then checking the password and favorite.
3. Use a [separate app](android/e2e/src/main/java/app/keyvault/fixture/LoginActivity.kt) to save, cancel an update, retrieve, update and retrieve again through Credential Manager.
4. Check that Autofill withholds credentials until the app is linked and then fills both fields.
5. Import an encrypted extension export, reject an incorrect key, skip conflicting entries and export an edit. The [extension code](test/e2e/extension.mjs) decrypts the result and checks the original password, HOTP counter, edited notes and absence of deleted records.

The extension transfer test uses the browser extension's file format and code. For the separate Chromium publication and recovery tests run `bun run test:publication` from the repository root.

For the [Chrome Autofill check](test/e2e/android-chrome.mjs), run `npm run test:chrome` in `mobile` after the same setup. Use an English Google APIs image with Chrome stable installed. The runner repeats scenario 4 to seed a disposable vault, switches Chrome to the external Autofill service and checks approval, cancellation, an unrelated host and a subdomain. Playwright intercepts the test pages locally. This checks browser behavior without a live server or a real account. Chrome menu labels may change between versions.

### Device testing

The five Android scenarios passed together on an API 37 x86-64 emulator. In a separate check with Chrome 145 on the emulator, Keyvault filled both fields on a local HTTPS form at `demo.example`. On the same form at `wrong.example`, Keyvault offered no matching passwords and both fields stayed empty. Chrome used a temporary test certificate for these local sites.

During the initial December 17 preview checks on a disposable Android API 37 emulator, a separate test app received a login through Autofill and retrieved and saved passwords through Credential Manager. The phone imported five synthetic logins from the extension. Seven saved logins survived a restart, and all seven were restored from a mobile archive into a fresh vault. The screenshots above use synthetic data from a separate layout build with screen capture enabled.

Before release, test a fresh restore on another device, canceled authentication, background locking, screen lock changes, a wrong key, mismatched domains, multiple accounts and revoked provider access. Exercise Safari, Chrome and supported native apps on real devices. Test release signing and upgrades without uninstalling. For future sync, use the [existing protocol](../docs/plans/sync-protocol.md) with durable pending revisions and explicit conflict handling. Keep wallet approval and chain confirmation separate.
