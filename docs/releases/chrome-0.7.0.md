# Keyvault 0.7.0 release checklist

**Planning · Release on hold.** Track work here until the candidate passes review. Keep the public download and version labels accurate while review is pending.

See the [internal security, UX, storage and privacy review](../reviews/2026-12-18-extension-review.md). This covers the development build. The release candidate still needs the checks below.

## Priority order for the next candidate

The extension workflows now use XState 5 and both dashboards run on Solid 2. The [wallet regression tests](../../browser-extension/README.md) cover two Chromium profiles on Hardhat and frequent backups against a GitHub fixture. Live provider checks remain open.

1. **Prove recovery and sync first.** Restore into a clean profile, compare the primary with each backup and test failed writes, stale clients and retries. Run the combined provider matrix below. Keep the [manual wallet rules](../guide/keyvault-user-guide.md#edit-a-wallet-login-on-two-devices) under regression test.
2. **Finish recovery and messaging.** Rehearse threshold recovery offline and verify contact trust changes, message handling and key portability before relying on them.
3. **Review the migrated panel.** Check lock races, permission prompts and accidental disclosure alongside the Chrome and Brave usability walkthrough. Fix findings and repeat on the packaged candidate.
4. **Prepare release materials and verify the package.** Match screenshots, disclosures, guide and landing site to the tested build. Keep publication on hold until final review.

Field-level merging and a single-revision restore screen can follow 0.7.0.

## Chrome store permission disclosures

- **favicon** is optional. Keyvault reads a site icon from Chrome’s cache when a user chooses a favicon, or when they save a new login for the active HTTPS site after opting in. The image and site mapping sync in the encrypted cloud vault. No request goes to the site or a third-party favicon service.
- **activeTab** gives Keyvault temporary access when the user invokes the extension on a tab. It lets the vault check the current HTTPS address when a page predates an extension reload and the normal content script cannot answer. It may also use the current page path locally to find a cached favicon for that site when the user has authorized icon capture.
- **scripting** lets Keyvault restore its bundled fill script in the isolated top frame of that tab if the script is missing and Chrome grants access. Reconnection sends no credentials. The user chooses a login before filling.

## Product

- [ ] Complete the [encrypted phonebook and OpenPGP messaging](../plans/openpgp-and-recovery.md), including key changes, withdrawal of trust, interoperable backups and optional discovery.
- [ ] Verify the opt-in Page messages workflow in Chrome and Brave, including lock, navigation, edited ciphertext and resource limits. Keep plaintext and key availability out of the page.
- [ ] Test standalone notes and custom icons across all cloud providers, including stale edits, deletion, backups, rollback and older-client behavior. Confirm wallet-only profiles exclude these record types.
- [ ] Complete Shamir recovery, including independent offline restoration, loss-of-device rehearsals and recovery guidance.

## Settings and usability

- [ ] Simplify **Settings**. Group related controls into expandable sections with brief status summaries. Show essential state and actionable errors while collapsed. Keep advanced options and setup instructions closed until needed. Make keyboard navigation, focus, screen reader labels and deep links work when a section opens.
- [ ] Audit the full UI and fix findings. Walk through setup, vault search and editing, imports, sync conflicts, browser protection, passkey prompts, contacts and trust changes, messaging, recovery and logout in Chrome and Brave. Cover narrow panels, zoom, keyboard-only use, contrast, loading, empty states and failure recovery. Check for unintended disclosure in previews, copy actions and confirmations.
- [ ] Repeat the walkthrough after fixes. Record remaining issues, regression results and screenshots with synthetic data only.

## Verification

- [ ] Review credential exposure in the unlocked panel. Assess loading fewer decrypted records, check lock and navigation races, and test clipboard, export and fill boundaries. Repeat `bun run test:protection` on the release build and verify the [credential security explanation](../papers/white-paper.md#who-can-read-a-saved-password) against the results.

- [ ] Check the [browser verification report](../guide/keyvault-user-guide.md#verify-backups-in-the-extension) at narrow panel widths, post-sync reads, optional deep checks and recovery with both files. Confirm a quick check preserves a failed full read warning.
- [ ] Verify [read-only backup checks](../guide/keyvault-user-guide.md#verify-backups-with-the-owner-cli) with the updated Linux helper, including quick, deep and recovery modes. Disclose aggregate counts and statuses sent to the terminal.
- [ ] Review the optional `nativeMessaging` permission and disclose local browser transfers and [owner CLI S3 setup](../guide/keyvault-user-guide.md#create-s3-storage-with-the-owner-cli). Test the actual Chrome permission prompt, denial and revocation with the production extension ID. Verify the [Linux helper setup and removal instructions](../guide/keyvault-user-guide.md#transfer-a-secret-between-browser-profiles).
- [ ] Run unit and integration tests, dependency checks and production builds. Review extension permissions, threat model, key handling and privacy disclosures.
- [ ] Pass the [end-to-end provider matrix](../plans/openpgp-and-recovery.md#4-end-to-end-tests-required-before-release) for GitHub, Hardhat, S3-compatible storage, Google Drive and combined scenarios. Include isolated live checks for each cloud provider. Record fixture runs separately.
- [ ] Audit the final candidate, remediate findings and rerun affected tests before tagging.

## Landing site and release materials

- [ ] Prepare the landing site for 0.7.0 after UI fixes. Refresh the feature overview, storage choices, messaging and recovery explanations, screenshots, installation links and upgrade steps. Distinguish preview availability from the version actually in the store.
- [ ] Update the README, illustrated guide, privacy policy, store listing and release notes. Verify links, mobile layouts, production site build and deployment preview.
- [ ] Confirm the version and package digest against the tested commit. After release approval, tag that commit, attach the matching ZIP and verify public installation links before switching the site to the released version.
