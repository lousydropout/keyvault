# Keyvault 0.7.0 hands-on test sheet

Use this sheet for physical tests that isolated browser automation cannot establish. Leave an unavailable test open. A successful emulator run counts only as emulator evidence.

## Before starting

- Use spare browser profiles, test accounts and dedicated test storage. Keep the original profile and independent recovery materials intact. Never test logout, failed unlocks or migration on a personal vault.
- Match the ZIP to the [published candidate digest](../reviews/2026-12-19-candidate.md). On Linux run `sha256sum keyvault-chrome-0.7.0.zip`. Extract once per computer. In a clean Chrome or Brave profile open Manage extensions, enable Developer mode and choose **Load unpacked**. Select the folder containing manifest.json. Confirm **0.7.0**. This checks the unpacked candidate. Store upgrades require a separate run.
- Record OS, browser, device model, extension version and date. Use two fictional entries, **one.example** and **two.example**, distinct generated passwords and notes **blue** and **green**. Add only test authenticator data. Use an HTTPS test form you control for filling. Keep every key, receipt and token out of screenshots and reports.
- Stop on unexpected access, wrong accounts, missing records or writes during a read-only operation. Record the step and redacted error. Keep the source intact for investigation.

## Computer A · Establish a reference

1. **A01, A10** Pin Keyvault. Click its toolbar icon and check the panel opens. Set a passphrase and save the recovery code separately. Use a private GitHub test vault, grant access to only that repository and add both entries. Confirm **Verified on GitHub**. Record the revision and repository tip.
2. **B05, C01–C05** Under **Sync → Additional backups**, add a dedicated S3 test destination if available. Check **Up to date** and run **Verify backups → Deep verification**. Record counts and revision. Save a separate checkpoint for each location. Record storage version IDs or an equivalent read-only baseline. Never reuse an existing personal bucket for this test.
3. **C08–C11, C16** In **Settings → Vault backup**, cancel the save dialog once, then download the vault key. Under **Import and export → Sync connections**, export the encrypted connections file. Keep the key and the encrypted file separate. Check the selected destinations. Close the source browser after sync.
4. **A05, A08, E11** In a separate run choose **On screen lock or browser restart** and allow access. Start a passkey approval on a synthetic test site. Lock the computer before approval. Unlock the OS. Check that the vault requires unlock, the old prompt cannot sign and the site has no successful response. Repeat with a complete browser exit. For timed protection, let the computer sleep past the selected deadline and verify the first action requires unlock.

## Computer B · Recover without the source

Use a new, empty profile for each row. Complete local protection first. Keep computer A closed. Record the repository tip and S3 versions before and after each read-only restore. Unexpected writes or a mismatch fail that row.

| ID | Steps | Expected result |
|---|---|---|
| C11 | Choose **Use GitHub → Restore**. Select the test repo and use the original vault key and matching checkpoint. | Both logins, passwords, notes and supported factors match. Restart, unlock and check again. |
| C12–C14 | In a different profile, leave GitHub disconnected. Choose **Use S3 → Restore** with only the backup access, original key and S3 receipt. | Both logins return and S3 becomes that profile’s primary. Leave this profile closed after verification. |
| C16 | Choose **Restore from connections file**. Select the key and connections file. Review destinations, cancel once and verify no connection was installed. Repeat and select **Verify and restore**. | The original primary and backup roles match A. A deep check agrees with A's counts. |
| C05, C15 | In another empty profile try a key from an unrelated synthetic vault, then a receipt from a different destination. | No import or remote change. The correct pair still works. |
| D13, E01–E12, H02–H04 | Search for each restored login. Check any seeded notes, mapped fields, icons, contact trust and authenticator settings. Test a passkey only on its original test site. | No unrelated account appears or signs. Compare TOTP with synchronized clocks. Test HOTP sequentially to avoid advancing two copies together. |

## E06 · Switch computers after sync

After the read-only restore checks, use a disposable HOTP entry with no real service attached. On A, check **Next counter** in Edit, cancel, generate once and wait for **Verified on GitHub**. Close A. On B, choose **Sync now** and confirm that **Next counter** advanced by one before generating again. Sync and close B. Reopen A, sync and confirm the total increase is two. Record only the counters and revisions. Stop if either computer shows a conflict or stale counter.

## E02 · Camera and tab sharing

Use only the [public demo QR](../reviews/2026-12-19-demos/synthetic-hotp.gif). Never use this shared test key for a real account. Open **Settings → Import and export → Transfer authenticators** in the disposable profile.

1. **Camera** — Deny access once. Check for an error and no saved entry. Reset the test permission, allow access and point the camera at the demo QR on another screen.
2. **Scan tab** — Open the demo image in a separate tab. Cancel the first sharing prompt. Retry and share only the image tab. Keep unrelated tabs and the desktop private.

For each successful scan, expect **Keyvault Demo**, **alex**, and **HOTP · next 42**. Check the camera or sharing indicator switches off before saving. Choose **Start over** and confirm the vault count is unchanged. Record camera and tab outcomes separately.

## Browser and clipboard checks

- **E10 · Brave fallback.** In a spare profile use an HTTPS test site you control. Start a sign-in for a fictional account that has a Keyvault passkey. Choose **Use browser instead**. Verify Brave takes over and Keyvault closes its approval prompt. Cancel the native request. Record whether the site stays signed out.
- **H01 · Public key copy.** On a disposable desktop with an empty clipboard, use **Tools → Message keys** and generate a test identity. Expand **View public key**. Choose **Copy public key** and paste into an unsaved local document. Compare the complete text with the displayed public block. Stop if any private material appears. Clear the clipboard and discard the document. Report only the comparison result.

## Phones · Mobile preview

Use the [mobile build notes](../../mobile/README.md) and [mobile guide](../../mobile/docs/user-guide.md). Install only a trusted preview on a passcode-protected test phone. Safari requires a signed iOS app and AutoFill extension. Mark unavailable hardware or signing as blocked.

- **M01–M02** Create a test vault. Save two logins, favorite one and edit its note. Background the app, cancel unlock, then authenticate. Restart the phone and check both entries. Delete one and verify the other remains. Avoid repeated incorrect device PIN attempts.
- **M03–M05** Record the current AutoFill provider. Enable Keyvault temporarily. On Android test a linked app and Chrome with **Autofill using another service** after restarting Chrome. On iOS enable Keyvault under **AutoFill & Passwords** and test Safari. Cancel once, then select the correct login. Check an unrelated host remains empty. On Android 14+ cancel a save, then save and update a test login from a compatible app. Check for exactly one updated record. Restore the prior provider afterward.
- **F05** On desktop export encrypted login JSON. On the phone choose **Settings → Backups & transfers → Import from extension**. Choose the encrypted JSON first and then the matching key. Review and import. Create a new mobile-only test login. Choose **Export for extension** with the destination vault key and import that file in the test extension. Compare supported fields with the guide.
- **M06** Choose **Create encrypted backup**, record the mobile recovery code separately, confirm its last four characters and save. On a second phone use **Restore a backup**. Try a mismatched synthetic backup code, then the correct one. Review and import. Relock, reopen and compare notes and favorites. Keep the original phone intact.

## Hardware wallet · G01–G02

Use a dedicated test account. Compare its public address on the hardware display with the extension. Select **Blockchain → Confirm → Continue**. Check discovery on the intended network, then disconnect and check the unavailable state. If testing the wallet page, choose **Sync → Manual uploads → Open** and verify the connected address and network. Stop before **Push**. Reject any signing request. Never enter a seed phrase or private wallet key. Live blockchain transactions are explicitly deferred. Local Hardhat tests remain required.

## Return a result per row

Copy this format for each case. Include only sanitized observations. Keep private test files separate from the report.

```text
ID / build / platform /
Passed, failed, blocked or untested /
Steps completed and expected result /
Observed result and before/after counts /
Redacted evidence or missing prerequisite /
```

Remove temporary transfer files when recovery is verified. Keep the protected originals. Restore browser and phone settings, and revoke dedicated test grants only when no further checks depend on them.
