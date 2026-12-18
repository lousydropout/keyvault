# Keyvault wallet sync

The [wallet page](https://dapp.blockchainkeyvault.com/) connects the browser extension to MetaMask for Astar and Base publication. GitHub vaults sync directly from the extension. The public marketing site is a separate project.

## Use the page

1. In the extension, choose **Sync → Manual uploads → Open** for a network. Keep the tab active.
2. Connect the same MetaMask account. When the page says **Ready for updates**, go back to the side panel and select **Push** on that network.
3. Review the account, network and fee before approving. Wait for confirmation. If the broadcast status is unknown, check the wallet and verify the transaction hash before retrying.

Never paste a password, private key, recovery code or vault backup into this page. See the [illustrated guide](../docs/guide/keyvault-user-guide.md#publish-to-a-blockchain).

## Development

Install Node.js 24 and Bun. From the repository root, run `bun install --frozen-lockfile` and `bun run test:frontend`. From `frontend/` use `bun run dev` for Vite, `bunx --no-install tsc -b` to check types, `bun run build` for `dist/` and `bun run preview` to inspect that build.

For a local end-to-end check, install Anvil and run these commands from the repository root with ports 8545 and 5173 free.

```sh
bunx playwright-core install chromium
bun run test:contract
bun run test:publication
```

The test uses temporary browser profiles, a simulated wallet and a local contract. No real account or funds are required.

## Architecture

- [App](src/App.tsx) presents wallet, extension and approval progress. A URL such as `/?chain=base_8453` selects the expected destination before a batch arrives.
- [Network configuration](src/chainConfig.ts) must match the [extension](../browser-extension/src/constants/chains.ts) and [deployment table](../README.md#deployments).
- [Message handling](src/hooks/useMessage.ts) and the [submission machine](src/machines/batchSubmission.machine.ts) coordinate wallet validation, batching and retries. See the [publication checks](../docs/papers/technical-paper.md#blockchain-publication).
- `/updatePublicKey` publishes a messaging public key. `/terms` redirects to the [shared terms](https://www.blockchainkeyvault.com/terms).

## Vercel builds

Vercel runs [the install and build commands](vercel.json) from `frontend/`. Bun discovers the root workspace when it is present and uses the standalone lockfile when only this directory is available. Keep the [wire codec](src/lib/wire.ts) inside the build root.

The deployment discards the restored `frontend/node_modules` directory before installing the wallet with isolated dependency links. A stale package there can shadow the workspace copy even after a frozen install. In particular, viem needs the `@noble/hashes` 1.x export for `./sha3` while other workspaces use 2.x. Keep both versions scoped to their consumers.

Run `node scripts/test-wallet-build.mjs` from the repository root to exercise the production commands in a temporary workspace, first clean and then with a stale dependency. This leaves your local install untouched.
