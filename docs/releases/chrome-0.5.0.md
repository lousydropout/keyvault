# Keyvault 0.5.0 for Chrome

Use the existing **Keyvault Password Manager** item, ID `mgdcnfdccekpbegddnhalbibogjohfoo`. This is a release checklist and draft for the developer dashboard. The publisher should review the data categories and certifications before submission.

## Package and listing

1. From the repository root run `bun install --frozen-lockfile`. In `browser-extension` run `bun run package:chrome` with Node and zip installed. The command builds the production manifest and writes `packages/keyvault-chrome-0.5.0.zip`. Never upload a signing key, local test build, credential export, vault backup or repository checkout.
2. This listing requires [Verified CRX Uploads](https://developer.chrome.com/docs/webstore/update#protect-your-package-updates). Sign the contents of the tested ZIP with the existing upload key using the steps below. In **Package → Upload New Package**, select **keyvault-chrome-0.5.0.crx**. Check the version and changes in permissions.
3. In **Store listing**, use the [description](chrome-store-0.5.0.txt) and [listing artwork](chrome-store-0.5.0/). Add screenshots 01–05 in numeric order, then select the 440 × 280 small promo tile and 1400 × 560 marquee tile. Keep the Privacy & Security category. Use the [user guide](https://github.com/lousydropout/keyvault/blob/main/docs/guide/keyvault-user-guide.md) for help.
4. In **Privacy practices**, replace the previous no-data declaration. Use the field text below. Check that the public policy in a signed-out window includes the 0.5.0 unlock options and optional idle permission. Save a draft and review the preview before submitting. To control release timing, choose deferred publication when submitting for review.

## Sign an update

Use the existing private upload key. Keep it outside the package and source control. Creating a new key or renaming a ZIP cannot sign an update with the registered key. If the dashboard rejects the signature, check the public upload key under **Package** before trying another build.

From `browser-extension`, set `KEYVAULT_UPLOAD_KEY` to the absolute path of that key. Run the following in Bash to sign only the files in the reviewed ZIP.

```bash
(
  set -eu
  : "${KEYVAULT_UPLOAD_KEY:?Set the path to the existing Chrome upload key}"
  name=keyvault-chrome-0.5.0
  stage=$(mktemp -d)
  unzip -q "packages/$name.zip" -d "$stage/$name"
  google-chrome --user-data-dir="$stage/profile" \
    --pack-extension="$stage/$name" --pack-extension-key="$KEYVAULT_UPLOAD_KEY"
  test ! -e "packages/$name.crx"
  mv "$stage/$name.crx" packages/
  sha256sum "packages/$name.crx"
  printf 'Temporary build directory: %s\n' "$stage"
)
```

Verify the new CRX signature against the previous upload key and compare its files with the reviewed ZIP before uploading. Remove the temporary build directory when finished. Never upload the private key.

## Single purpose

Keyvault manages an encrypted sign-in vault in Chrome’s side panel. Users can save and fill passwords, generate one-time codes, use software passkeys, back up credentials and restore the vault from their chosen storage.

## Permission justifications

### storage

Stores the encrypted vault, wrapped keys, encrypted sync credentials and pending edits in this browser profile. Local and session storage also hold preferences, public network identifiers and temporary panel state. Restart-based unlock uses session memory. With a fixed unlock interval or no passphrase, a non-exportable key is stored in IndexedDB. Confirmed logout clears both storage areas and remembered keys.

### idle (optional)

Only requested when a user selects **On screen lock or browser restart**. Chrome’s locked state lets Keyvault end remembered access even while the side panel is closed. Ordinary active and idle events are ignored. No activity history is recorded or shared. Other settings work without this permission.

### sidePanel

Displays the vault alongside the sign-in page so users can select the matching login, copy a one-time code, review a passkey request or manage backup and restore without putting vault controls on the website.

### Host permissions and website access

Keyvault contacts https://api.github.com to authenticate a user-supplied token, verify account and repository details, optionally create a private repository, and read and write encrypted vault data. Packaged content scripts run on top-level HTTPS pages because users can have accounts on many domains. The panel matches the active site’s origin locally. On request it fills the chosen login or handles a supported WebAuthn request for that tab. The configured wallet site can receive encrypted publication data or a public message key. Keyvault does not record a browsing history.

### Remote code

No. All extension scripts and libraries are bundled. API, network and sync responses are handled as data. Website scripts execute on their own pages.

## Privacy practices

**Privacy policy URL**
https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md

The following suggestions include data handled locally. Review the definitions displayed in the dashboard.

| Category | Suggested selection and reason |
| --- | --- |
| Personally identifiable information | Yes. Usernames, email addresses, GitHub identity and public wallet identifiers. |
| Authentication information | Yes. Passwords, passphrases, recovery codes, access tokens, OTP secrets, vault keys and passkeys. |
| Web history | Yes. Uses the active site origin for matching and saves the websites chosen for logins. No history API or browsing log. |
| Website content | Yes. Finds form fields for filling and processes requests for passkey registration and sign-in. |
| Financial and payment information | Yes. Optional wallet addresses, publication transactions, network fees and transaction identifiers. |
| Personal communications | Yes. The optional OpenPGP tool processes message text on this device. |
| User activity | Yes, conservatively. Panel input resets the default inactivity timer. Optional Chrome idle access detects screen locks. No keystroke log, session replay or analytics. |
| Location | No location feature. Network services see IP addresses. Verify whether the actual hosting or server logs retain IP addresses or derive location and update this selection and policy as appropriate. |
| Health information | No dedicated health feature or data use. |

Review the publisher’s actual hosting, logs and service arrangements. Confirm the Limited Use, unrelated transfers and creditworthiness statements personally if accurate. A source review cannot certify a publisher’s practices.

## Reviewer walkthrough

- Use a disposable Chrome profile. Open the toolbar icon, create a local passphrase of at least 15 characters, save the local recovery code privately and choose **Encrypt local vault**.
- To explore without a GitHub account, enter a test public wallet address you control under **Blockchain**. Choose **Confirm → Continue**. For an unused address, generate a vault key, download the backup and choose **Done with setup**. No funds or transaction are needed to test saving a login locally.
- Create a fictional login for an HTTPS test page. Verify site matching, manual fill, code generation and locking. A passkey test requires a compatible site and **This site → Use passkeys on this tab**.
- Check **Settings → Browser protection**. Test a timed unlock, use **Lock vault** to cancel it, then check **No passphrase** in a disposable profile. Declining optional lock detection leaves other policies available.
- To test GitHub, use a fresh profile, choose **Use GitHub** and follow the [private repository instructions](../../README.md#github-vault). Verify an edit and restore in a second profile using the key file. Do not put real tokens, recovery codes or private files in reviewer notes.

## Verification references

Check Chrome’s [privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [user data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), [Limited Use policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), [minimum permissions](https://developer.chrome.com/docs/webstore/program-policies/permissions) and [image specifications](https://developer.chrome.com/docs/webstore/images).
