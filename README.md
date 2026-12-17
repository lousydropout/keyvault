# Keyvault

A blockchain-based password manager that provides secure, decentralized storage for encrypted credentials using smart contracts and client-side encryption.

## Mobile app and password autofill

**[Mobile user guide](mobile/docs/user-guide.md)** · [Download the PDF](output/pdf/keyvault-mobile-user-guide.pdf)

[Keyvault Mobile](mobile/README.md) is a React Native app for Android and iPhone. You can generate, save, search, edit, favorite and delete logins offline. Unlock with device authentication and use Keyvault as a password provider in other apps. You can start with an empty vault without a wallet.

**This is a development preview. Use test logins.** Android has been exercised on an emulator. The iOS app and AutoFill extension still need a signed build and device testing. Mobile changes stay on the phone until you export them. There is no automatic sync, wallet signing or blockchain publication on mobile.

| Platform | Password provider | How to try it |
| --- | --- | --- |
| Android 11+ | Autofill for supported login forms. Android 14+ also supports password retrieval and saving through Credential Manager. | In Keyvault, open **Settings → Open autofill settings** and select Keyvault. Edit a login and choose **Link an Android app** for native apps. |
| iOS 15.1+ | Password AutoFill extension for matching domains. Add and edit passwords in Keyvault. | Build both targets in Xcode, then enable Keyvault in the system password AutoFill settings. |

For Chrome on Android, also select **Chrome → Settings → Autofill services → Autofill using another service** and restart Chrome. Save the exact HTTPS sign-in domain in Keyvault.

### Run the Android preview

Install Node.js 22.11+ and the [Android build prerequisites](mobile/README.md#android). Connect a test device with a screen lock or start an emulator with a PIN. The mobile app has its own npm lockfile.

```bash
cd mobile
npm ci
cd android
./gradlew :app:installPreview
```

Open **Keyvault → Create vault**. The preview includes its JavaScript bundle and runs without a development server. See the [iOS build instructions](mobile/README.md#ios) for signing, App Groups and extension setup.

### Move passwords between devices

1. In the updated extension's **Settings**, choose **Export as Encrypted JSON** and **Download vault backup**. The first file holds encrypted logins. The second is an unencrypted key that also authorizes sync updates. Keep them separate and protect the key.
2. In the mobile app, open **Settings → Backups & transfers → Import from extension**. Select the encrypted JSON first, then the matching `keyvault_backup.json` or legacy `encryption_key.json`. Unlock, review and import. Matching saved logins are skipped.
3. For phone recovery, choose **Create encrypted backup** and store its new recovery code separately from the file. Make a new backup after changes. The browser's key file alone cannot restore phone-only passwords.

See [backups and transfers](mobile/README.md#backups-and-transfers) for the reverse transfer, limitations and restore steps.

## Local vault and recovery

The extension prompts for a local passphrase and recovery code before opening the vault. Keep the local recovery code separate from your [vault backup](docs/reviews/2026-12-13-vault-secret.md). The backup restores both encryption and signing on another browser without pairing. Existing AES key files still work. The code requires the original browser data. Read the [migration, recovery and autofill guide](docs/reviews/2026-12-12-local-vault.md) before upgrading a profile. Installed-browser migration tests are still pending.

## Encrypted remote staging

The extension offers [opt-in automatic sync](docs/reviews/2026-12-13-automatic-sync.md) while the panel is unlocked. The extension and tests use [accountless signed cache access](docs/reviews/2026-12-13-vault-secret.md) to stage encrypted updates in local SQLite or a Turso staging database before publication to the user’s preferred chain. A cache upload does **not** mark an update on-chain or clear pending work. Local encrypted records remain recoverable; exact revisions are confirmed against their intended chain, contract, and wallet destination.

The [sync protocol and encrypted browser journal](docs/plans/sync-protocol.md) are available for integration testing with in-memory, SQLite and Turso adapters. The [Turso staging report](docs/reviews/2026-12-13-turso.md) explains how to run the hosted database test. The [browser and cache report](docs/reviews/2026-12-13-cache.md) covers concurrent updates and recovery with the cache offline. The [publication and migration report](docs/reviews/2026-12-13-publication.md) covers frontend verification and restore tests. The hosted API and automatic migration remain disabled in the released workflow. The extension still publishes legacy bundles. See [ADR-004](memory-bank/decisions/adr-004-encrypted-remote-staging.md), the [test-first plan](docs/plans/2026-12-12-remote-staging.md), and the [security/readiness report](docs/reviews/2026-12-12-report.md).

## System Architecture

The mobile app uses a local encrypted vault and native password providers. It exchanges encrypted files with the browser extension. The existing blockchain publication path has three components.

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ Browser         │    │ Frontend        │    │ Smart Contract  │
│ Extension       │───▶│ (React App)     │───▶│ (Blockchain)    │
│                 │    │                 │    │                 │
│ • Encrypt/      │    │ • Wallet        │    │ • Store         │
│   Decrypt       │    │   Integration   │    │   Encrypted     │
│ • UI/UX         │    │ • Transaction   │    │   Data          │
│ • Local Storage │    │   Management    │    │ • Public Keys   │
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

### Component Interactions

1. **Browser Extension** → **Frontend**: Sends encrypted credential data via postMessage API
2. **Frontend** → **Smart Contract**: Submits encrypted data to blockchain via wallet transactions
3. **Smart Contract**: Stores encrypted blobs and public keys on-chain with append-only structure

## Deployments

| Network | Address | Explorer |
|---------|---------|----------|
| Astar | `0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0` | [Blockscout](https://astar.blockscout.com/address/0x3afe36158bBA43715b22ECfeFa530f0981FAC9C0) |
| Base | `0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403` | [Basescan](https://basescan.org/address/0x4DecB055bC80Ad00098A2CDda4E2c76b546E9403) |
| Localhost | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | - |

## Quick Start

### Prerequisites
- Node.js 18+ and bun
- [Foundry](https://book.getfoundry.sh/getting-started/installation) for local blockchain
- MetaMask or compatible Web3 wallet
- Firefox Developer Edition (for Firefox users) or Chromium-based browser (Chrome, Brave, etc.)

### Local Development Setup

1. **Clone and setup**:
   ```bash
   git clone https://github.com/lousydropout/keyvault.git
   cd keyvault
   ```

2. **Start local blockchain** (Terminal 1):
   ```bash
   cd contract
   bun install
   bun run local:node
   ```

3. **Deploy smart contract** (Terminal 2):
   ```bash
   cd contract
   bun run local:deploy
   # Note the deployed address
   ```

4. **Start frontend** (Terminal 3):
   ```bash
   cd frontend
   bun install
   bun run dev
   ```

5. **Install browser extension**:
   ```bash
   cd browser-extension
   bun install
   bun dev
   # Load the extension in your browser (see browser-extension/README.md)
   ```

### Production Usage
- Frontend: Access the deployed frontend at your production URL
- Network: Ensure wallet is connected to Astar network
- Extension: Load the production build of the browser extension

## Project Structure

- **`/mobile`** - React Native vault, Android Autofill and Credential Manager services, iOS AutoFill extension
- **`/contract`** - Hardhat project containing the Keyvault smart contract
- **`/frontend`** - React application for Web3 interactions and UI
- **`/browser-extension`** - Browser extension for credential management and encryption

## Purpose and Security Model

### Core Purpose
Keyvault provides a blockchain-based solution for securely storing, managing, and accessing encrypted credentials. It leverages blockchain's inherent security features (transparency, immutability, tamper resistance) while maintaining user privacy through client-side encryption.

### Security Approach
- **Client-Side Encryption**: The extension and mobile app encrypt credentials locally using AES-GCM.
- **Append-Only Storage**: Prevents race conditions and ensures data consistency across devices
- **Public Key Infrastructure**: Enables secure sharing of credentials between users
- **Wallet-Based Authentication**: Uses blockchain wallet signatures for access control

## Data Structure and Storage

### Credential Format
Keyvault stores credentials as encrypted JSON objects with the following structure:

#### Password Credentials (Addition/Update)
```json
{
  "version": 1,
  "type": 0,
  "id": "<unique_credential_id>",
  "timestamp": "<last_updated_timestamp>",
  "isDeleted": false,
  "url": "<website_url>",
  "username": "<username>", 
  "password": "<password>",
  "description": "<optional_description>"
}
```

#### Password Credentials (Deletion)
```json
{
  "version": 1,
  "type": 0,
  "id": "<unique_credential_id>",
  "timestamp": "<deletion_timestamp>",
  "isDeleted": true,
  "url": "<website_url>"
}
```

#### Additional Credential Types
The system also supports:
- **Keypair Credentials** (`type: 1`): For storing cryptographic key pairs
- **Secret Share Credentials** (`type: 2`): For Shamir's Secret Sharing
- **Contact Credentials** (`type: 3`): For storing contact information

#### Credential Versioning System
- **`id`**: A unique identifier (generated using `crypto.getRandomValues()`) that remains constant across all versions of a credential
- **`timestamp`**: Used to order versions chronologically within a credential chain
- **Credential Chains**: All versions of a credential share the same `id`, forming a chronological chain of updates
- **New Credentials**: Get a new randomly generated `id`
- **Updated Credentials**: Keep the same `id` but get a new `timestamp`
- **Deleted Credentials**: Create a deletion record with the same `id` and `isDeleted: true`
```

### Storage Process
1. **Compression**: Credentials are shortened using the `createKeyShortener` utility, which converts objects to compact arrays by removing keys and trimming trailing null/undefined values
2. **Bundling**: Multiple shortened credentials are bundled together into arrays
3. **Serialization**: Bundles are serialized using MessagePack for efficient binary encoding
4. **Encryption**: Serialized bundles are encrypted using AES-GCM with unique initialization vectors (IVs)
5. **On-Chain Storage**: Encrypted blobs are stored as base64-encoded strings in the smart contract's `entries` mapping

### Append-Only Model
This design ensures:
- **Immutability**: Complete audit trail of all credential changes
- **Consistency**: No race conditions when accessing from multiple devices  
- **Traceability**: Full history of credential lifecycle
- **Chain Integrity**: Credentials with the same `id` form chronological chains, allowing reconstruction of complete credential history

## Encryption Details

### Algorithm: AES-GCM
- **Security**: Strong encryption with built-in authentication
- **Performance**: Efficient for both encryption and decryption
- **IV Requirement**: Each operation uses a unique Initialization Vector
- **Format**: Stored as `iv + ciphertext` concatenated string

### Why AES-GCM?
- Industry-standard encryption with proven security
- Provides both confidentiality and integrity protection
- Efficient performance for web applications
- Wide browser support for WebCrypto API

## Network Support

### Supported Networks
- **Localhost** (Chain ID: 31337): Hardhat development network
- **Shibuya** (Chain ID: 81): Astar testnet (contract deployment only)
- **Astar** (Chain ID: 592): Production mainnet
- **Base** (Chain ID: 8453): Production mainnet

**Note**: Frontend and browser extension support localhost, Astar, and Base. Shibuya support is available for contract deployment but not in the frontend interface.

### Network Configuration
- Chain selection is handled dynamically at runtime via the extension's chain selector
- Smart contract addresses are configured in `CHAIN_CONFIGS` and automatically selected per network
- Wallet network switching is handled through the UI

## Development Commands

### Contract Development
```bash
cd contract
bun run local:node      # Start local blockchain
bun run local:deploy    # Deploy to localhost
bun run hardhat console # Interactive contract debugging
```

### Frontend Development
```bash
cd frontend
bun run dev            # Development server
bun run build          # Production build
bun run lint           # Code linting
```

### Browser Extension Development
```bash
cd browser-extension
bun dev               # Build extension for both Firefox and Chromium
bun test              # Run test suite
```

### Testing

**Important**: This monorepo uses different test runners for different components:

- **Browser Extension**: Uses Bun's built-in test runner (unit tests)
- **Frontend**: Uses Vitest with jsdom (React component tests)
- **Mounted extension hooks**: Uses the frontend's Vitest/jsdom tooling to import and exercise the actual extension hooks
- **Contract**: Uses Hardhat's isolated in-process network

**Running Tests**:

```bash
# From root - runs the five repository suites
bun run test

# Or run tests individually:
cd browser-extension && bun test        # Browser extension tests
cd frontend && bun run test              # Frontend tests (uses vitest)

# From the repository root:
bun run test:extension-hooks
bun run test:contract

# Note: Running `bun test` at root will discover all test files
# but frontend tests will fail because they need jsdom.
# Always use `bun run test` from root instead.
```

The root runner executes the cache, extension, frontend, mounted hooks and contract suites even when one fails. Run the [mobile checks](mobile/README.md#verification) separately with `cd mobile && npm ci && npm run typecheck && npm test`. The [repair results](docs/reviews/2026-12-12-regression-report.md#repair-results) cover the December 12 regressions and remaining verification gaps.

For **end-to-end tests**, run `bun run test:publication` at the root for browser publication and recovery. After the [Android emulator setup](mobile/README.md#android-end-to-end-tests), run `cd mobile && npm run test:e2e` to exercise the React Native app, both Android password provider APIs, encrypted backup recovery and transfers with the extension. The mobile runner creates its own temporary emulator and synthetic logins.

## Troubleshooting

### Common Issues

**Contract deployment address mismatch**:
- Check deployed address with: `bun hardhat ignition status localhost-london`
- Update `frontend/src/localKeyvaultAddress.ts` if needed

**Extension communication failures**:
- Verify extension is loaded and active
- Check browser console for postMessage errors
- Ensure frontend origin matches extension permissions

**Wallet connection issues**:
- Confirm MetaMask is installed and unlocked
- Verify correct network selection (localhost/Astar)
- Check wallet permissions for the application

**Transaction failures**:
- Ensure sufficient gas/tokens for transactions
- Verify contract address is correct for the network
- Check wallet nonce synchronization

## Earlier Versions

This repository represents a refactor from an earlier ink!-based implementation. The conversion to Solidity was made to improve block explorer compatibility and verification capabilities.

Previous repositories:
- [password-manager](https://github.com/lousydropout/password-manager) - Frontend and ink! smart contract
- [password-manager-extension](https://github.com/lousydropout/password-manager-extension) - Chrome extension

## License

This project is licensed under the GPL-3.0 License - see the [LICENSE](https://github.com/lousydropout/keyvault/blob/main/LICENSE) file for details.

## Acknowledgements

This project is supported by Astar's Unstoppable Community Grant program. See [UCG Overview](https://docs.google.com/presentation/d/1HH8651zROJjE3cXFCGCsP3-dXwMR2TvoclYT0WkuF5E/edit#slide=id.g24e462a4831_0_0) for details.

### Awards and Recognition
- **3rd Place** - Polkadot ink! Hackathon (Oct/Nov 2023) - Most Innovative ink! dApp
- **Honorable Mention** - Best projects using ink!athon or AZERO.ID

Special thanks to Astar's Sofiya Vasylyeva for ongoing mentorship and support throughout the development process.

For more details about the hackathon, see Tina Bregović's write-up: [Polkadot ink! Hackathon powered by Encode Club—Prizewinners and Summary](https://www.blog.encode.club/polkadot-ink-hackathon-powered-by-encode-club-prizewinners-and-summary-0ee9efac42ea#a067).
