# KeyVault

A decentralized password/credential vault with blockchain-based encrypted storage.

## Project Structure

```
keyvault/
├── browser-extension/   # Chrome/Firefox extension (React + Vite)
├── frontend/            # Web frontend (React + Vite + Wagmi)
├── contract/            # Solidity smart contracts (Hardhat)
├── docs/                # Reviews and implementation plans
└── memory-bank/         # Architecture notes and decisions
```

## Quick Start

```bash
# Install dependencies
bun install

# Run tests
bun run test

# Development
cd browser-extension && bun run dev        # Extension dev build
cd frontend && bun run dev                 # Web frontend dev server
cd contract && bun run local:node          # Local Anvil node
```

## Tech Stack

- **Runtime**: Bun + TypeScript
- **Frontend**: React 18, TanStack Query, Tailwind CSS, Radix UI
- **Blockchain**: Solidity, Hardhat, Viem, Wagmi
- **Crypto**: OpenPGP, TweetNaCl, Scrypt, Shamir's Secret Sharing
- **Testing**: Vitest (frontend), Bun test (extension), Hardhat/Chai (contracts)

## Key Directories

- `browser-extension/src/components/` - UI components
- `browser-extension/src/utils/` - Crypto and utility functions
- `browser-extension/src/hooks/` - React hooks
- `browser-extension/src/constants/` - Chain configs and constants
- `frontend/src/` - Web app source
- `contract/contracts/` - Solidity contracts

## Networks

- **Production**: Astar, Base
- **Development**: localhost (Anvil)

### Contract Addresses

| Network | Address |
|---------|---------|
| Astar | `0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0` |
| Base | `0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403` |
| Localhost | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |

## Development guidance

- Read the relevant architecture decisions in `memory-bank/decisions/` and current plans in `docs/plans/`.
- Run `bun run test` from the repository root for all four suites, including mounted extension hooks and isolated Hardhat tests.
- Test behavior at the appropriate boundary: pure utilities, mounted hooks with real state machines, and local contract integration. Mock external wallet, RPC, and browser APIs where needed.
- Preserve pending credential revisions until the exact intended publication is verified. A remote cache acknowledgement is not chain confirmation.
- Keep unrelated working-tree changes intact and document remaining limitations in the review/implementation reports.
