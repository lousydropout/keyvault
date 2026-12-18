# Keyvault Smart Contract

## Installation

Use Node.js 24 LTS and Bun. From the repository root, run `bun install --frozen-lockfile` and `bun run test:contract`. The tests use Hardhat 3 and Node’s test runner on an isolated network. They require no wallet, deployment key or running RPC server. For a local deployment with the extension and web app, also install [Foundry](https://book.getfoundry.sh/getting-started/installation) for Anvil.

The tracked Ignition deployments use Hardhat 3 metadata. Each `build-info-v2` folder retains the previous compiler output. For a separate Hardhat 2 deployment directory, back it up and run `bun run hardhat ignition migrate <deployment-id>` once from `contract/` before checking its status.

## Running locally

From `contract/`, start Anvil with `bun run local:node`. In a second terminal in the same folder run `bun run local:deploy`. This writes the local contract address for the clients. For an automated publication test see the [wallet development guide](../frontend/README.md#development).

## Deploying to Shibuya, Astar, or Base

See the [configured deployment addresses](../README.md#deployments). Check the chain and contract address in both clients before use.

Hardhat 3 reads `PRIVATE_KEY` and `BASESCAN_API_KEY` through configuration variables. It does not import Hardhat 2’s variable store. The following commands are only for an intentional deployment to a live network. Choose a network and a separate deployment ID, then verify the account and network before confirming the transaction.

1. Run `bun run hardhat keystore set PRIVATE_KEY` and enter the deployment key at the prompt. Keep it out of command history and source files.
2. Use the network name `shibuya`, `astar`, `base` or `baseSepolia` in the deployment command.
   ```bash
   bun run hardhat ignition deploy ignition/modules/Keyvault.ts \
     --network <network> --deployment-id <deployment-id>
   ```
3. Run `bun run hardhat keystore delete PRIVATE_KEY` if the stored key is no longer needed.

## Credential storage

[Keyvault.sol](contracts/Keyvault.sol) accepts strings indexed by the sender and position. `storeEntries` accepts up to 20 entries. `getEntries` lets anyone read a range. Clients must encrypt secrets before submission. The contract does not check the credential schema.

`resetEntries` resets the sender’s count. Later writes can reuse old slots. This does not erase historic transactions. See [blockchain publication](../docs/papers/technical-paper.md#blockchain-publication) for client-side verification and recovery.
