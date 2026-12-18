# GitHub as primary vault storage

Implemented in extension v0.4.0. See [setup and recovery](../../README.md#github-vault) for the user workflow.

## Authentication and boundaries

The [API client](../../browser-extension/src/github/api.ts) connects directly to GitHub from the extension. It checks the authenticated account and supports personal repositories owned by that account. The default flow opens [GitHub’s repository form](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository#creating-a-new-repository-from-a-url-query) with the personal owner, private visibility and chosen name. Once the user confirms the repository exists, the extension offers a [fine-grained token form](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) with a token name and a short permission reminder in the description. The link leaves permissions unset. GitHub’s documented token URL parameters cannot select a single repository. Users need to select that repository and grant [Contents read and write](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents) on GitHub. The extension cannot infer the full scope of a supplied token from a successful repository lookup.

An optional advanced path accepts an existing temporary token for [repository creation](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user). Keyvault only uses that token in memory, sends `private: true` and `auto_init: true`, then requests a separate repository token. Neither path issues a branch protection or ruleset request.

During setup Keyvault pins the account and repository name, numeric repository ID, default branch and vault identity. It refuses redirects, public repos, forks, archives and identity or branch changes. The extension rechecks the repository before each write. GitHub does not atomically tie that check to file creation. Keep the repository private and dedicated to this vault. Making it public can disclose earlier ciphertext, file sizes, commit authors and timestamps.

## Encrypted history and concurrency

- The [history module](../../browser-extension/src/github/history.ts) serializes the ordered revision log, including deletions, OTP settings and software passkeys. It encrypts the full log with the existing vault AES-GCM key using a fresh IV. The vault’s Ed25519 signature covers the format, repository ID, vault ID, IV and ciphertext. Keyvault authenticates the file before accepting any rows.
- `keyvault-v1.json` is a single snapshot on the default branch. Its encrypted contents include earlier revisions. File creation omits a SHA. Updates use the current GitHub blob SHA for optimistic concurrency and verify the returned file by reading it back. A race or lost response leaves unconfirmed edits local. A retry recognizes exact matching revisions.
- The [local store](../../browser-extension/src/github/storage.ts) keeps the verified prefix length and its SHA-256 digest under local encryption. Both the local and downloaded logs must match the last verified prefix. Disjoint additions merge. Competing edits to one credential require review. A decision binds to both current versions and appends a resolution while preserving the original revisions.
- In GitHub mode the protected `pendingCreds` array contains the entire log, including the verified prefix. The regular editor and authenticator operations append under the same write lock. Sync rechecks the local log after network I/O and stores the log and checkpoint in one browser storage operation. Disconnecting clears the local access token and retains the log and checkpoint.
- Migration copies the records present on this device. The old wallet and GitHub targets receive no writes. The optional legacy importer reads numbered files at a single commit and refuses invalid, missing intermediate or undecryptable files. It cannot prove that the original upload was complete.

## Limits

A repository owner can rewrite or delete history. An existing device can detect rollback past its checkpoint. A fresh installation can authenticate an old snapshot without knowing that a newer one existed. Keep independent backups and compare important records with a trusted device after restoring. Deleting a credential leaves its previous encrypted revisions in history.

The current design uploads the entire encrypted log after changes. The file limit is 6 MiB and local browser storage quotas also apply. The legacy importer accepts up to 999 numbered files. There is no background sync after the panel closes. Token renewal requires reconnecting. The extension supports personal repositories on github.com.

## Verification

Run `bun run test` and `bun run test:github-vault` from the repository root. The browser test uses isolated Chromium profiles and a mock API. It checks private creation, restore, tampering, offline changes, concurrent edits, deletion, disconnection, migration and the absence of blockchain requests. To exercise the optional OAuth flow against the mock, use `(cd browser-extension && VITE_GITHUB_CLIENT_ID=synthetic-client bun run local:chrome) && GITHUB_TEST_DEVICE=1 node frontend/test/e2e/github-vault.mjs`. Rebuild without the synthetic client ID afterwards.
