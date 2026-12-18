# Keyvault Smart Contract

Note: All commands below are meant to be run inside this directory. If, we consider the root directory to be `keyvault/`, then this directory is `keyvault/contract/`.

## Installation

Use Node.js 24 LTS and Bun. From the repository root, run `bun install --frozen-lockfile` and `bun run test:contract`. The tests use Hardhat 3 and Node’s test runner on an isolated network. They require no wallet, deployment key or running RPC server. For a local deployment with the extension and web app, also install [Foundry](https://book.getfoundry.sh/getting-started/installation) for Anvil.

The tracked Ignition deployments use Hardhat 3 metadata. Each `build-info-v2` folder retains the previous compiler output. For a separate Hardhat 2 deployment directory, back it up and run `bun run hardhat ignition migrate <deployment-id>` once from `contract/` before checking its status.

## Running locally

The commands have already been added to `package.json` as scripts for dev convenience.

1. Run local hardhat network ("localhost")

   ```bash
   $ bun run local:node
   ```

2. Deploy to localhost in a new terminal

   ```bash
   $ bun run local:deploy
   ```

## Deploying to Shibuya, Astar, or Base

This project is deployed on both **Astar** and **Base** networks. You can also deploy your own contract instance by following the instructions in this section.

### Current Deployments

| Network | Address |
|---------|---------|
| Astar | `0xC273ea964b5C975Fdbba9DF9624649F1038aAf9B` |
| Base | `0xfF8810ab83DD4404E71a917c4925e8f686Ab75F5` |
| Localhost | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |

Hardhat 3 reads `PRIVATE_KEY` and `BASESCAN_API_KEY` through configuration variables. It does not import Hardhat 2’s variable store. The following commands are only for an intentional deployment to a live network. Choose a network and a separate deployment ID, then verify the account and network before confirming the transaction.

1. Run `bun run hardhat keystore set PRIVATE_KEY` and enter the deployment key at the prompt. Keep it out of command history and source files.
2. Use the network name `shibuya`, `astar`, `base` or `baseSepolia` in the deployment command.
   ```bash
   bun run hardhat ignition deploy ignition/modules/Keyvault.ts \
     --network <network> --deployment-id <deployment-id>
   ```
3. Run `bun run hardhat keystore delete PRIVATE_KEY` if the stored key is no longer needed.

## Debugging locally

Sometimes, it can be nice to interact directly with the smart contract instead of via the frontend. This is especially so when debugging smart contract interactions on the frontend.

In those cases, I've found two helpful options:

1. `remix` and
2. `hardhat console`.

### using Remix

To use [Remix](https://remix.ethereum.org), please check out `Remix`'s guide to interacting with `Foundry`: [https://github.com/ethereum/remix-ide/blob/master/docs/foundry.md](https://github.com/ethereum/remix-ide/blob/master/docs/foundry.md).

After running the anvil localnet and deploying the smart contract there, the remaining steps are roughly

1. go to [Remix](https://remix.ethereum.org),
2. switch the environment to use `Foundry Provider`,
3. copy the `Keyvault.sol` smart contract to `remix` and compile (usually just hitting `ctrl-S` will do the trick),
4. go to the `deploy` tab on the left, and
5. provide the `At Address` input with the address of the smart contract on the anvil localnet (it is likely `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`).

This should provide you with a nice, simple interface for interacting `Keyvault` with.

### using Hardhat console

After deploying `keyvault` to the anvil localnet, you can also interact with the smart contract via `hardhat console`.

To do so, simply run

```bash
bun run hardhat console --network localhost
```

To then grab and interact with the deployed `Keyvault` smart contract, run

```typescript
const { ethers } = await hre.network.create()
const keyvault = await ethers.getContractAt("Keyvault", "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512")
```

You can then interact with the smart contract as you wish.

For example, to check the number of entries associated with a given pubkey,

```typescript
// replace with the pubkey you're using
numEntries = await keyvault.numEntries(
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
);
```

## Credential Storage

The `Keyvault.sol` smart contract is designed to store encrypted blobs of data for each user, identified by their Ethereum address. This data represents a user's credentials, but not in a straightforward way. Here's a breakdown of how credential chains are processed and stored:

### Credential Chains

A **credential chain** is the history of a single credential. It starts with the creation of a credential (e.g., a password for a website), which is assigned a unique `id`. Any subsequent updates (e.g., changing the password) or deletion creates a new record that shares the same `id` but has a new `timestamp`. This forms a "chain" of credential records, allowing for a complete history of changes.

### Compression and Encryption

Before being stored on the smart contract, credentials go through several steps:

1.  **Compression (Shortening):** To save space and reduce transaction costs, each credential object is converted into a compact array format using the `createKeyShortener` utility. This "shortening" process removes keys and trims trailing `null` or `undefined` values.

2.  **Bundling:** Multiple shortened credentials are bundled together into an array.

3.  **Serialization and Encryption:** The bundle of credentials is then serialized using `msgpack` and encrypted locally on the client-side using `AES-GCM`.

The final output is an encrypted blob containing multiple credential records from various chains.

### On-Chain Storage

Each of these encrypted blobs is stored as a single string in the `entries` mapping in the smart contract. The contract maintains an array of these strings for each user (`mapping(address => string[]) private entries;`).

The `numEntries` mapping tracks the number of encrypted blobs a user has stored. When new credentials are to be added, they are encrypted and appended to this array via the `storeEntry` function.

The `resetEntries` function allows a user to set their `numEntries` count back to zero. This doesn't clear the stored data but allows the user to start overwriting their existing encrypted entries from the beginning, providing a mechanism for a fresh start.
