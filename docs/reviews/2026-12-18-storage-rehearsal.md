# Storage recovery rehearsal · 18 December 2026

Development build 0.6.1 at `78f369e`, Chromium 143.0.7499.4 on Linux. Synthetic logins only. The Chrome build directory digest was `3946a40cb24c6889c2a0b4a5c219f30436832cfc845bdec7de60599b8fa37f20` using `find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum` from the build directory.

## Live services

| Scenario | Result |
| --- | --- |
| Private GitHub primary with an S3 backup | Passed. Created an empty vault, attached a backup, added one login and waited for backup revision 1. |
| GitHub restore | Passed in fresh profiles with the original key, first without a checkpoint and then with a downloaded receipt. |
| S3 backup restore | Passed in a fresh profile using the key and signed backup checkpoint with GitHub unavailable. |
| Standalone S3 primary | Passed in a separate prefix. Created a vault, saved a login, downloaded its checkpoint and restored in a fresh profile. |
| Live Google Drive | Skipped. A dedicated test account with app data authorization was unavailable. |

Each restore began with empty extension storage and verified the site, username and password in the editor. The isolated restore runs allowed only reads. Closing a source browser during a background GitHub read initially tripped the harness error flag. Separate restore runs passed. The harness observed an interrupted GET at teardown.

The temporary Playwright harness used a synthetic browser token and forwarded GitHub requests through the local GitHub CLI identity, restricted to account lookup and the private test repository. The S3 test used temporary STS credentials restricted to the test bucket and the relevant object prefix. A test-only manifest copy granted access to the bucket host. These tests leave fine-grained GitHub token permissions and interactive browser grants for candidate testing.

The GitHub index and numbered entry and all six S3 objects contained no literal test site, username, password or local passphrase markers. This scan covered current files. The private synthetic repository was retained for repeat tests. The temporary bucket was emptied and its deletion verified.

## Repeatable local checks

- `bun test src/storage` in `browser-extension` passed 24 tests, including rollback, stale publication and conditional writes.
- `bun run test:github-vault` exercises simulated GitHub. The browser scenario passed migration, conflict resolution, tampered history rejection, deletion and restore.
- `bun run test:cloud-storage` uses simulated services. The component scenarios passed S3 and Drive primary restore, contact and note recovery, icon changes, provider switching, backup failure and retry. The [combined scenario](../../frontend/test/e2e/github-vault.mjs) now starts a new browser profile for each backup and checks that only the selected provider receives GET requests while GitHub is offline.

## Remaining release checks

Repeat against the packaged candidate, including live Drive and real permission prompts in Chrome and Brave. Test richer records and combined wallet flows on isolated live providers. The [wallet race tests](../../browser-extension/README.md) use local Hardhat and a simulated GitHub service. This rehearsal covers storage recovery, with threshold recovery and further OpenPGP work deferred beyond 0.7.0.
