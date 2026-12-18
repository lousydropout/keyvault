# Keyvault internal extension review

18 December 2026 · 0.6.1 development build · Release remains on hold

**Decision.** Keep testing the development build. The review found incorrect fill targets, a delayed clipboard write, missing safeguards in wallet-mode backups, unnecessary network requests and sensitive diagnostics. The fixes and tests are in `7d7b0418af249955e5b380d9b6e3a40c7f77a5d3`. No remote data migration is required.

This is a first-party review of the browser extension since [the previous audit](2026-12-18-security-audit.md) and [its follow-up](2026-12-18-remediation.md). The starting revision was `b085d00`. The review covered selected code paths and synthetic local workflows. It did not evaluate real accounts, deployed service configurations, mobile clients, agent integrations or the security of Chrome itself. It supplies no independent assurance.

## 1. Security

**Disclosure of a remote copy.** An observer who gets the encrypted history alone should be unable to recover passwords, OTP seeds or passkey private keys, assuming sound encryption, fresh IVs and a secret vault key. This is also the design assumption for public chains. Filenames, lengths, times and public addresses can still reveal activity. If someone saves the ciphertext and later obtains the matching vault key, earlier versions and deleted secrets can become readable. Changing the local passphrase cannot revoke a copied vault key. If both leak, treat affected secrets as exposed and replace them with their issuers.

| Finding | Impact and change | Evidence |
| --- | --- | --- |
| KV-07 · Medium · Fill target | The old logic could insert a saved password into a visible text input or a new-password field. Fill now requires an eligible password input, rejects ambiguous choices and non-HTTPS form actions, and rechecks the target after username events. Username-only steps need an explicit username field. | [Content script](../../browser-extension/src/scripts/contentScript.chrome.js), [browser test](../../frontend/test/e2e/protection.mjs) |
| KV-08 · Low · Clipboard race | An OTP request could finish after lock or navigation. The control checks its connection, session and expiration immediately before writing. Already copied values remain outside the vault. | [OTP controls](../../browser-extension/src/side_panel/otp.tsx), [delayed copy tests](../../frontend/test/extension-hooks/otp.test.tsx) |

**Browser boundary.** Chrome separates [content script execution](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) from page JavaScript, but both can access the document. The storage test checked the website and isolated content script separately. Fill still intentionally gives the selected credentials to the matching site. No field heuristic can prevent a compromised site from reading that value. Prefer a short lock interval and independent authentication for critical accounts.

**Memory and passkeys.** The [heap test](../../frontend/test/e2e/credential-memory.mjs) found 40 synthetic usernames and zero of the 40 password or note markers after garbage collection in the idle list. Indexing, import, export and sync can still open multiple records. This is a regression check for JavaScript strings. It does not measure native buffers or establish secure erasure. Passkey tests exercised popup approval, denial, browser fallback, tab changes, document navigation, cancellation, lock and verification requirements.

## 2. UX and accessibility

The goal was to protect a browser, find a login, understand storage and leave without losing unsynced edits. Each capture uses synthetic data at 360 CSS pixels. The panel suite also checked horizontal overflow at 320 and 480 pixels.

| Step | Assessment | What the user sees |
| --- | --- | --- |
| 1. [Protect this browser](2026-12-18-extension/01-setup.png) | Usable, long | A passphrase is the default and recovery text starts hidden. The final action is below the fold at 900 px. Keep the recovery warning near that action. |
| 2. [Find a login](2026-12-18-extension/02-vault.png) | Good | The long username wraps, passwords are masked and search excludes passwords. Icon-only actions still need a screen-reader walkthrough. |
| 3. [Original Settings with help expanded](2026-12-18-extension/03-settings-expanded-before.png) | High friction | Setup instructions separate protection and logout from the top of the panel. A failed network check could appear as an empty chain. |
| 4. [Revised Settings overview](2026-12-18-extension/04-settings-after.png) | Improved | Protection and pending status appear first. Four expandable groups separate passkeys, wallet storage, transfers and the key file in wallet mode. Network failures have a distinct message. The two screenshots show different expansion states. |
| 5. [Review sync](2026-12-18-extension/05-sync.png) | Needs follow-up | Disabled automatic sync is explicit. Backup counts still cannot verify a matching history. Show the last successful restore check when one exists. |
| 6. [Confirm logout](2026-12-18-extension/06-logout.png) | Good with residual risk | A warning names unsynced changes and local contacts. Confirmation is disabled until acknowledged. A key file alone cannot restore unsent edits. |

[Settings groups](../../browser-extension/src/components/SettingsGroup.tsx) use buttons with expanded state, associated content and a description. The panel test opens and closes the wallet section with Enter and Space and checks that its contents unmount. Wizard close requests focus on its launch control. The review did not certify contrast, zoom, screen-reader behavior or every keyboard path. Deep links and full release-candidate accessibility checks remain open.

## 3. Storage

**KV-09 · Medium · Wallet backup destination.** The older manual GitHub uploader could write encrypted files without the primary vault’s private-repository check. It now inspects the repository, checks privacy, ID and default branch before each file and pins the upload branch. The check rejects forks and archived repositories. Changes between API calls can still occur. Identity is pinned within a manual push. A future improvement is to persist that identity across separate pushes. [Implementation](../../browser-extension/src/utils/github.ts) · [Tests](../../browser-extension/src/utils/__tests__/github.test.ts)

**KV-10 · Medium · Restore limits.** Manual backup previously counted every directory item and could grow beyond the restore reader’s limit. Backup and restore now share [numbering checks](../../browser-extension/src/github/api.ts). The legacy directory must contain consecutive files starting at `0.enc`. New writes stop before exceeding 999 files or the per-file limit. GitHub [caps directory results](https://docs.github.com/en/rest/repos/contents#get-repository-content) at 1,000. A full response cannot establish completeness. Existing over-limit directories require separate recovery work. The primary GitHub format uses a signed index and separate batch files.

**Capacity and integrity.** The [import test](../../frontend/test/e2e/browser-import.mjs) reserved all but 128 bytes of the test profile’s actual storage quota. Chrome rejected the write, the old encrypted queue stayed unchanged, and the same review succeeded after removing the reservation. Group checkpoints reduce download requests while full local history still grows. Add quota warnings and test large restores before release. A signed but stale history still requires an independently saved checkpoint to detect rollback on a fresh device.

**Provider choice.** Future S3 or Drive support should preserve authenticated records, conditional writes, offline key backup and independent checkpoints. Private storage reduces public discoverability. Reusing identical ciphertext across services enables correlation. Extra copies increase the number of places a backup can leak. No additional provider was enabled in this review.

## 4. Privacy

- **KV-11 · Low · Background discovery.** Settings used to query chain providers when opened in wallet mode. The overview now defers that request until the user expands Wallet and storage. The browser test counted RPC requests before and after expansion. Other wallet and sync flows can still query providers.
- **KV-12 · Low · Diagnostics.** Removed parser messages, stacks, full entry dumps and repository URLs from reviewed logging paths. Additional redaction covers tokens, notes and escaped strings. Keep raw secrets and arbitrary provider exceptions out of logs even with this filter.
- The Chrome manifest requests storage, side panel, optional idle and GitHub API access. HTTPS scripts still run on top-level HTTPS sites for matching, fill and passkeys. The popup interaction timestamp stays local. Disabling prompts does not remove the installed content scripts. No new permissions were added.
- Repository privacy checks cannot establish past visibility. Public forks can survive a visibility change under [GitHub’s rules](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/what-happens-to-forks-when-a-repository-is-deleted-or-changes-visibility). See the [updated privacy policy](../../PRIVACY.md) for provider metadata, retention and clipboard boundaries.

## Verification and remaining work

- Passed extension type checks, 734 Bun tests, 109 hook tests and the production Chrome build. The build directory digest was `01305c502d07fe979e9a22c78f90f100ae978ee74ec7980c7babde22102398a7`.
- Chromium passed the panel, protection, credential-memory, authenticators, passkey-popup, browser-import, otp-transfer and github-vault scripts. The contact scenarios used a GitHub fixture, loopback Hardhat and both together. No live GitHub vault, public transaction or real hardware authenticator was used.
- The panel walkthrough also passed in Brave 159.1.101.66 and Google Chrome for Testing 159.0.8154.59. Installed Google Chrome 159.0.8154.112 timed out waiting for the unpacked extension worker. Verify a manual install on retail Chrome before release.
- The npm production extension audit reported zero advisories. The workspace Bun audit still flagged [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). The existing Bun patch does not clear version-based reporting or apply to npm installs. Keep KV-06 open.
- Pending checks include a live isolated repository, real multi-device restore, near-quota migration, assistive technology and the full [release checklist](../releases/chrome-0.7.0.md).

### Reproduce from the repository root

```sh
bun run typecheck:extension
bun run test:browser-extension
bun run test:extension-hooks
(cd browser-extension && bun run build)
(cd browser-extension/dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)
for suite in panel protection credential-memory authenticators passkey-popup browser-import otp-transfer github-vault
do
  node "frontend/test/e2e/$suite.mjs" || exit 1
done
bun run test:contacts
npm audit --omit=dev --workspace browser-extension
bun audit
```

Set `KEYVAULT_BROWSER` to a browser executable for the panel script. Use `PANEL_SCREENSHOTS` with an empty directory to collect synthetic captures.
