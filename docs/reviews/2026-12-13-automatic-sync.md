# Automatic sync and confirmation across browsers

December 13, 2026

## What changed

Automatic sync is an opt-in preview on the extension’s **Sync** page. Use the same vault backup and wallet on each browser. The local passphrase can differ. While the dashboard is unlocked, the extension checks for updates on connection, after pending edits, on return to the panel or network, and every minute. **Sync now** starts a manual check. A locked or closed panel has no background sync worker.

Pending edits are saved locally first. The browser signs encrypted revisions and requests with the vault signing key. A successful upload keeps the edit pending for wallet publication. The existing wallet flow still writes bundled credentials. The API cannot initiate wallet transactions. Turning sync off stops future checks and preserves both copies. It does not cancel requests already sent, delete history, or revoke other copies of the backup.

## Trying it with synthetic credentials

For a local SQLite test, follow [Try it on one computer](../../README.md#try-it-on-one-computer). Run `bun run sync:local` in the repository root. No hosted database is involved.

### Hosted Turso staging

The steps below use a loopback service backed by a **hosted Turso database**. Only use synthetic credentials.

1. Use a clean browser profile, a test wallet and a newly generated test vault. Keep real data out of the staging database. Build the extension in `browser-extension` with `bun run build` and load the unpacked build in Chrome.
2. Open **Sync → Set up automatic sync → Existing server → Setting up the server yourself? → Download setup file**. This JSON contains the extension origin, public signing identity and signed private-read policy. Transfer it directly to the host. Verify its source because the file supplies the host’s trust anchor. Never substitute the vault backup or a file downloaded from the database.
3. From the repository root, start the service using the existing [staging setup](2026-12-13-turso.md).

   ```sh
   bun cache/serve.ts ~/Downloads/keyvault-cache-policy.json --synthetic-staging
   ```

4. In **Existing server**, enter `http://127.0.0.1:8787/sync` and choose **Enable sync**. Add a synthetic password. On a second profile using the same extension origin, import the vault backup, select the same wallet and enable the same endpoint. Check that the new record appears before making a wallet transaction.
5. Each machine needs its own loopback service or access to a separately hosted HTTPS service. Only the service should hold database credentials. The launcher accepts one trusted extension origin per process. Origins can differ between installations. For a separate database, use `--configured` with host environment variables `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Both modes bind to loopback. No public endpoint was deployed.

The first transfer pins the service URL and wallet in the encrypted journal. Reuse the same endpoint when reconnecting. There is no automated provider migration. Keep the service running when using sync. Private reads require signed requests, and clock skew can cause rejection. The preview supports a single personal vault, tenant `personal`, policy revision 1 and epoch 1.

## Conflicts and confirmation

- [Automatic exchange](../../browser-extension/src/sync/automatic.ts) journals new local revisions before pulling. Browsers use the same opaque identifier for a given credential type and ID, even on their first offline edit. A stale password form is checked against pending and known chain history before saving.
- Divergent heads pause the publication controls. Review the versions in **Sync** and choose one. The resolution references both branches and retains their history, including discarded secrets. A second change during review requires another check. Identical sites created independently with different credential IDs remain separate.
- [Finality checks](../../browser-extension/src/sync/finality.ts) query the configured source chain for the selected wallet, compare the local history prefix with the contract in pages at one finalized block and recheck the block hash. Local Anvil uses its latest block. A higher count triggers discovery and download. A count alone never confirms a cached update.
- [Reconciliation](../../browser-extension/src/sync/protocol.ts) matches complete decrypted revisions in legacy bundles, including timestamps and deletion flags. Versioned records require exact serialized bytes. Newer pending edits survive. A missing RPC, divergent prefix or incomplete read cannot acknowledge new work. The last successful observation survives a temporary outage. There is no automatic repair of divergent chains or coordination of simultaneous wallet submissions.

## Verification and remaining work

The working-tree suite passed 827 tests. The Chromium [integration test](../../frontend/test/e2e/publication.mjs) used synthetic data, a simulated wallet and a local Anvil chain. With both SQLite and hosted Turso staging, a fourth profile unlocked the actual panel, enabled sync and received the pending queue. With the cache stopped, another browser recognized three versioned operations, kept the remaining edit pending and cleared it after a separate bundled publication. The standalone loopback service also accepted the configured origin and rejected an unrelated origin during preflight.

The tests cover a small vault. Before a public rollout, measure full history verification and journal rewrites on large vaults, test Firefox at runtime and real network finality, and add service quotas and operational monitoring. A service can withhold data, replay old signed history to a fresh profile or observe metadata. Local and on-chain recovery remain important. No production credentials were migrated.
