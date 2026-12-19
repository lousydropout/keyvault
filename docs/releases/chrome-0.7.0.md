# Keyvault 0.7.0 release checklist

**Planning · Release on hold.** Track work here until the candidate passes review. Keep the public download and version labels accurate while review is pending.

See the [internal security, UX, storage and privacy review](../reviews/2026-12-18-extension-review.md). This covers the development build. The release candidate still needs the checks below.

## Priority order for the next candidate

The extension workflows now use XState 5 and both dashboards run on Solid 2. The [wallet regression tests](../../browser-extension/README.md) cover two Chromium profiles on Hardhat and frequent backups against a GitHub fixture. The [storage rehearsal](../reviews/2026-12-18-storage-rehearsal.md) passed live GitHub and S3 restores on the development build. Live Drive and final candidate checks remain open.

1. **Freeze the browser release.** Keep the CLI, terminal menus, native messaging, agent host and MCP on `codex/cli-native-agents`. Verify the package requests no native messaging access. Retain in-browser verification and encrypted connections files.
2. **Map and test the user journeys.** Use the [flow inventory](../guide/flows.md) to check each route against the guide and tests. Prioritize failures that could lose data or disclose a secret. Run the public unit checks for every pull request and push to main.
3. **Finish recovery and sync verification.** Rehearse clean installs, failed writes, stale devices and provider outages. Confirm live Drive and repeat the combined checks on the packaged candidate.
4. **Audit the migrated UI and fix findings.** Review security, privacy, permissions and accessibility in Chrome and Brave. Repeat affected scenarios after fixes.
5. **Publish a complete guide with the release.** Check each flow against actual screen labels, refresh screenshots and align the landing page, privacy disclosures and store materials. Verify the tested package before approval.

**Guide follow-up.** Build an interactive walkthrough on the landing site using the same flow IDs. Ask about the goal, installed version, storage choice and available recovery files. Offer the next step, expected result and a way back if it fails. Keep choices local and accept no credentials, keys, tokens or uploads. Ship the written guide first.

**After 0.7.0** — Defer [Shamir vault recovery and further OpenPGP work](../plans/openpgp-and-recovery.md), including discovery and new key exchange features. Retain regression and privacy checks for contacts and messaging already in the build. Field-level merging and a single-revision restore screen can also wait.

## Chrome store permission disclosures

- **favicon** is optional. Keyvault reads a site icon from Chrome’s cache when a user chooses a favicon, or when they save a new login for the active HTTPS site after opting in. The image and site mapping sync in the encrypted cloud vault. No request goes to the site or a third-party favicon service.
- **activeTab** gives Keyvault temporary access when the user invokes the extension on a tab. It lets the vault check the current HTTPS address when a page predates an extension reload and the normal content script cannot answer. It may also use the current page path locally to find a cached favicon for that site when the user has authorized icon capture.
- **scripting** lets Keyvault restore its bundled fill script in the isolated top frame of that tab if the script is missing and Chrome grants access. Reconnection sends no credentials. The user chooses a login before filling.

## Product

- [ ] Verify the opt-in Page messages workflow in Chrome and Brave, including lock, navigation, edited ciphertext and resource limits. Keep plaintext and key availability out of the page.
- [ ] Test standalone notes and custom icons across all cloud providers, including stale edits, deletion, backups, rollback and older-client behavior. Confirm wallet-only profiles exclude these record types.

## Settings and usability

- [ ] Simplify **Settings**. Group related controls into expandable sections with brief status summaries. Show essential state and actionable errors while collapsed. Keep advanced options and setup instructions closed until needed. Make keyboard navigation, focus, screen reader labels and deep links work when a section opens.
- [ ] Audit the full UI and fix findings. Walk through setup, vault search and editing, imports, sync conflicts, browser protection, passkey prompts, contacts and trust changes, messaging, recovery and logout in Chrome and Brave. Cover narrow panels, zoom, keyboard-only use, contrast, loading, empty states and failure recovery. Check for unintended disclosure in previews, copy actions and confirmations.
- [ ] Repeat the walkthrough after fixes. Record remaining issues, regression results and screenshots with synthetic data only.

## Verification

- [ ] Review credential exposure in the unlocked panel. Assess loading fewer decrypted records, check lock and navigation races, and test clipboard, export and fill boundaries. Repeat `bun run test:protection` on the release build and verify the [credential security explanation](../papers/white-paper.md#who-can-read-a-saved-password) against the results.

- [ ] Check the [browser verification report](../guide/keyvault-user-guide.md#verify-backups-in-the-extension) at narrow panel widths, post-sync reads, optional deep checks and recovery with both files. Confirm a quick check preserves a failed full read warning.
- [ ] Run unit and integration tests, dependency checks and production builds. Review extension permissions, threat model, key handling and privacy disclosures.
- [ ] Verify existing logins, codes, notes, icons and contacts across supported storage modes. Cover GitHub, Hardhat, S3-compatible storage, Google Drive and combined backup and restore scenarios. Include isolated live checks for each cloud provider. Record fixture runs separately.
- [ ] Audit the final candidate, remediate findings and rerun affected tests before tagging.

## Public verification

- [ ] Confirm the [six CI jobs](../../.github/workflows/tests.yml) pass on GitHub and require them before merging. Keep public pull requests isolated from credentials.
- [ ] Prioritize pull request dependency review and CodeQL scanning, followed by isolated Chromium restore and permission checks. Keep live service rehearsals separate.
- [ ] For tagged releases, publish the exact tested ZIP, SHA-256 digest and a build provenance attestation. Document how to verify the artifact. Keep publication approval separate from testing.

## Landing site and release materials

- [ ] Prepare the landing site for 0.7.0 after UI fixes. Refresh the feature overview, storage choices, messaging and recovery explanations, screenshots, installation links and upgrade steps. Distinguish preview availability from the version actually in the store.
- [ ] Update the README, illustrated guide, privacy policy, store listing and release notes. Verify links, mobile layouts, production site build and deployment preview.
- [ ] Confirm the version and package digest against the tested commit. After release approval, tag that commit, attach the matching ZIP and verify public installation links before switching the site to the released version.
