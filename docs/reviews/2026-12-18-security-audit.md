# Keyvault 0.6.1 security audit

18 December 2026 · Chrome extension · Local engineering review

**Release decision — keep 0.6.1 in controlled testing.** Before wider distribution, require fresh authorization to export a vault key from a passphrase-protected profile and prevent conflict resolution from reversing an HOTP counter. Before enabling publication from a GitHub-backed vault, require a verified common chain history. The numbered file format alone cannot establish that two histories agree.

This review found one high-priority exposure, four medium-priority risks and one low-priority dependency issue. Priority reflects impact and prerequisites for this product. These are engineering judgments, without CVSS scores. The audit did not establish that any real user data had been compromised.

| ID | Priority | Finding | Evidence |
|---|---|---|---|
| KV-01 | High | An unlocked profile can export a lasting copy of the vault key | Chromium download and source |
| KV-02 | Medium | A conflict decision can roll back an HOTP counter | Reproduced with two synthetic histories |
| KV-03 | Medium | Manual chain sync assumes equal prefixes from entry counts | Source and local delta calculation |
| KV-04 | Medium | A fresh restore cannot establish the newest GitHub state independently | Reproduced with an older signed revision |
| KV-05 | Medium | Recovery resets leave the same recovery code valid | Local key lifecycle review |
| KV-06 | Low for Chrome | The workspace lockfiles retain an advisory in Hardhat tooling | Bun and npm audits |

## Scope and trust boundaries

The reviewed version was the working tree based on `a041c144895782e5ecaa4ec320300022ab265228`. That commit alone does not contain 0.6.1. The [evidence record](2026-12-18-evidence/README.md) includes source and output checksums, commands, test results and integrity checks. File references below use the reviewed working tree. Short extension paths are relative to `browser-extension/src/`. The audit commit contains the report and evidence only.

The review followed credentials, OTP seeds, software passkeys, GitHub tokens and backup keys across the page, isolated content script, unlocked extension, browser storage, backup files, GitHub and wallet publication. It considered temporary access to an unlocked profile, stale or missing repository history, concurrent devices, lost network responses and inconsistent replicas. A compromised operating system or browser can observe an unlocked vault. Profile encryption provides no general defense against that level of access.

The browser tests used temporary profiles and synthetic data. The GitHub tests used an in-memory service. No live credential repository, personal profile, real wallet, blockchain transaction or production deployment was used. Mobile, Firefox runtime behavior, the agent CLI, deployed contracts, hosted cache operations and the website were outside the detailed review. The suite results cover only the automated checks listed in the evidence record. No independent penetration test, cryptographic proof or external cloud scan was performed.

## Findings and release checks

### KV-01 · High · Long-lived exports from an unlocked session

**Evidence.** The Settings screen and logout dialog share a download callback that serializes the vault backup. The Chromium logout test downloaded the original key file and compared it with the setup copy without another passphrase prompt. The same Settings screen offers encrypted login export and plaintext CSV. See `browser-extension/src/side_panel/settings.tsx` lines 188–201, 292–294 and 317–357, and `frontend/test/e2e/github-vault.mjs` lines 340–358.

**Impact.** Someone with temporary interactive access to the unlocked profile can retain the ability to read the matching encrypted records after the panel locks. The key and a matching encrypted export together cover passwords, OTP seeds and software passkeys. A local passphrase reset does not rotate the remote vault key. The key alone does not grant GitHub access. This finding requires access to the extension UI and does not demonstrate a website reading the vault.

**Release check.** Use the existing session-bound passphrase verifier for exporting an existing vault key or plaintext CSV, including the logout shortcut. Check again immediately before download that the same session is open. Keep initial key creation and emergency recovery usable. For an explicitly passphrase-free profile, show a separate warning and intentional confirmation. Test cancellation, incorrect passphrases, lock during verification and every download route. As an interim measure, use the five-minute lock and lock manually before leaving the device.

### KV-02 · Medium · HOTP counter regression during conflict resolution

**Evidence.** Two profiles started with the same HOTP seed at counter 41. One advanced it to 42. The other edited only the login description offline. Keyvault detected a conflict. Keeping the offline version produced a new winning revision at counter 41, confirmed by restoring the result. Both earlier revisions remained in encrypted history. See `browser-extension/src/github/history.ts` lines 162–188, `github/Dashboard.tsx` lines 142–155 and `side_panel/otp.tsx` lines 101–114, relative to the extension source directory.

**Impact.** A later generation can repeat a previously issued code or fall out of step with the site. This test did not establish acceptance of a reused code by a server. [RFC 4226 §7.4](https://www.rfc-editor.org/rfc/rfc4226.html#section-7.4) describes counter resynchronization. The local write-before-display check helps on one device but cannot reserve a counter across disconnected devices.

**Release check.** For an unchanged HOTP configuration, preserve at least the highest known next counter across both histories, irrespective of which description or password wins. Handle seed replacement, factor removal and intentional reset explicitly. Show any passkeys or factors that would disappear from the active login before resolving. Test both decision directions, stale decisions, retries and restoration. Until then, use one HOTP device and compare counters before resolving conflicts.

### KV-03 · Medium · Manual chain sync assumes shared history

**Evidence.** `browser-extension/src/machines/multiChainSync.machine.ts` lines 81–99 and 124–169 determine missing entries by count. `components/MultiChainSync.tsx` lines 87–100 slices the local list using that count. With one local entry and a target count of one the helper returned an empty delta. Its inputs contain no target ciphertext to compare. The later receipt and range checks in `sync/publication.ts` lines 58–100 protect the new submission, leaving the earlier prefix unverified.

**Impact.** A chain may appear current despite differing records. Appending a suffix to a divergent prefix can leave an incomplete replica. This concerns manual wallet synchronization. The GitHub dashboard currently cannot publish directly to a chain. The test used local data and did not transact.

**Release check.** Validate a common prefix against the correct account, network, contract and finalized block. Compare ordered entries or authenticated range commitments. Stop on a reset, divergence or unavailable evidence. Exercise equal-length divergent histories, different short prefixes and a valid shared prefix. For any future GitHub bridge, count only verified numbered batches and exclude duplicate checkpoint content. Re-encryption may require explicit revision reconciliation even when the logical credentials match.

### KV-04 · Medium · Fresh restores lack independent evidence of freshness

**Evidence.** An established browser rejected an earlier, correctly signed repository state. A fresh restore using the same key accepted that state. This is a documented trust limitation. A browser can detect rollback to an earlier prefix once it has saved a newer checkpoint. See `browser-extension/src/github/history.ts` lines 64–73 and 137–160 and `github/storage.ts` lines 80–95.

**Impact.** After device loss or logout, a stale but authentic repository can bring back deleted records or older passwords and OTP counters. Automatic migration can then convert the older state. Signatures still verify authorship and integrity. Freshness requires another trusted reference. The [non-forced Git update](https://docs.github.com/en/rest/git/refs#update-a-reference) prevents ordinary competing writes from overwriting each other, but cannot establish what previously existed on a different device.

**Release check.** Offer a separately stored, authenticated checkpoint receipt with the vault identity, repository ID, branch, revision count and digest. Compare it during restore before writing any upgrade. When no reference exists, distinguish an authentic history from a confirmed latest copy in the UI. Keep another synced profile or a recent independent export until the restored vault has been compared.

### KV-05 · Medium · Local recovery codes survive a passphrase reset

**Evidence.** Recovery rotates the header ID and revokes earlier remembered access, then reuses the previous recovery wrapper and local data key. This is deliberate behavior covered by `frontend/test/extension-hooks/localVault.test.ts` at line 174. See `browser-extension/src/utils/localVault.ts` lines 209–221 and 243–264.

**Impact.** A copied recovery code remains usable with that browser’s matching local data after resetting the passphrase. The code alone cannot restore GitHub or decrypt an unrelated profile. Changing the local unlock policy does not revoke copies of the remote backup key.

**Release check.** Provide an explicit recovery-code rotation action and offer it during reset. Confirm the replacement has been saved, then atomically update the protected fields and header, revoke remembered grants and test failure recovery. Explain that previously copied vault data and keys cannot be recalled. Until rotation is available, treat a local recovery code as a persistent secret.

### KV-06 · Low for Chrome · Development dependency advisory

The workspace audits identified [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), a high-severity resource-exhaustion advisory. npm attributed eleven high-severity package records to this one advisory through Hardhat dependencies. Five nested development-only Zod resolutions were 3.25.76. The root resolution was 4.6.7. Bun reported the same advisory. The extension production-only npm audit reported zero known advisories at review time.

The lower release priority reflects the observed development dependency path. Runtime reachability in Hardhat was not established. Track compatible Hardhat upgrades, keep untrusted inputs bounded in build jobs, refresh both lockfiles and repeat the audits. Avoid forcing a major Zod version into a dependency that expects a different API.

## Controls verified and remaining limits

- **Local protection.** The code uses fresh 12-byte AES-GCM IVs and binds each protected field name as additional authenticated data. New passphrase wrappers use PBKDF2-HMAC-SHA-512 with one million iterations and independent salts. See `browser-extension/src/utils/localVault.ts` and `shared/vaultCrypto.ts`. Device and timed policies retain usable keys in IndexedDB. Browser and screen policies retain a session grant. A non-exportable browser key can still be used by its owning extension. The five-minute idle policy avoids these remembered grants. See `utils/rememberedKey.ts` and [Chrome storage semantics](https://developer.chrome.com/docs/extensions/reference/api/storage).
- **GitHub integrity.** The signed index binds repository ID, branch, vault identity, IV and ciphertext. The reader checks complete ranges, encrypted file digests and decoded revision digests. Tests covered substituted originals, missing checkpoints, recovery from a damaged group, old grouped-file migration, an interrupted write and concurrent edits. The Git blob ID check helps detect changes. Authentication depends on the signed SHA-256 range digest and AES-GCM tags. See `browser-extension/src/github/batches.ts` and `github/history.test.ts`.
- **Autofill and passkeys.** Origin checks, top-frame messaging, relying-party domain checks, explicit approval, tab changes and lock cancellation were reviewed. Required verification calls the passphrase verifier. The browser suite covered sign-in, cancellation, denial and fallback without a passphrase. Software passkeys are exportable with the encrypted login data. Keyvault sets backup eligibility and leaves the backup-state flag clear. Review that signal against [WebAuthn §6.1.3](https://www.w3.org/TR/webauthn-3/) before making claims about completed passkey backup. See `browser-extension/src/side_panel/passkeys.tsx` and `utils/passkeys.ts`.
- **Capacity.** Group checkpoints reduce downloads while the browser still keeps the full revision log. The extension does not request unlimited storage. Chrome documents a [10 MB local quota](https://developer.chrome.com/docs/extensions/reference/api/storage#property-local). Include near-quota migration and restore in release testing. Verify a failed local save leaves the previous checkpoint usable and avoid recommending logout while edits remain unverified.
- **Privacy.** The Git host can observe repository metadata, update timing, encrypted sizes and numbered ranges. Earlier ciphertext remains in Git history. An encrypted GitHub vault and a blockchain publication are separate storage modes. This review made no production publication and does not attest to deployed service configuration.

## Sign-off criteria

1. Resolve KV-01 and KV-02, add the targeted regression cases, and rerun browser tests on a candidate built from committed source.
2. Gate manual publication on verified history or clearly label count-only status and block uncertain writes. Require verified history for any GitHub-to-chain feature.
3. Track explicit risk decisions for fresh restore and recovery-code lifetime, including user-facing guidance. Recheck the Hardhat advisory and capacity limits before release.
4. Record the candidate commit and packaged artifact digest. Repeat the review for changes made after this snapshot.
