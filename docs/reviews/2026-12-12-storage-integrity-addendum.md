# Storage beyond blockchains: integrity and trust

Date: December 12, 2026. Exploratory architecture discussion following the [review report](2026-12-12-report.md). These are proposed directions, not implemented or accepted design decisions.

**Subsequent decision:** The user selected the narrower role of an encrypted remote staging cache until publication to their preferred chain. [ADR-004](../../memory-bank/decisions/adr-004-encrypted-remote-staging.md) and the [test-first implementation plan](../plans/2026-12-12-remote-staging.md) now define the accepted milestone. The alternatives below remain background analysis, including signed Git history and on-chain checkpoints; they are not all part of the selected scope.

## Can Turso or Supabase store a KeyVault vault?

Yes. The vault format, encryption, and synchronization protocol can be independent of its storage provider. A SQL database is sufficient for storage, but database access alone does not establish confidentiality, integrity, freshness, availability, or recovery.

For a minimal single-backend design, an encrypted snapshot plus an atomic compare-and-swap revision can prevent accidental concurrent overwrites by cooperating clients. A history-preserving design can instead store immutable encrypted operations with stable IDs and explicit acknowledgements. Multi-provider writes still require an application-level reconciliation protocol: a transaction inside one database cannot make independent databases and chains agree.

Suggested separation:

1. Vault core: format, encryption, trusted signer identities, conflict handling, and recovery.
2. Durable local encrypted state and outbox.
3. Storage adapters: database, blockchain, repository, or another blob store.
4. Optional independent history checkpoints.

Use logical vault IDs rather than chain addresses as the sole identity. Authenticate backend access separately from vault decryption. Keep passwords, usernames, URLs, and other sensitive content inside the encrypted payload; minimize exposed indexing metadata.

## What if the database is hacked and rows are replaced?

Assume an attacker can read, insert, replace, delete, and selectively serve database rows, but cannot access the trusted client's vault/signing keys or change its code.

| Attack | What protects against it | Remaining limitation |
|---|---|---|
| Read ciphertext | Client-side encryption | Metadata can still be exposed; key compromise defeats this protection |
| Modify encrypted bytes | Authenticated encryption and/or a client signature | Client must actually verify before use |
| Substitute another vault's valid record | Authenticated vault/operation context | Context must be included in what is authenticated |
| Invent a new wallet-authorized record | Signature checked against an independently trusted identity | Trusting a replacement public key from the same database defeats the check |
| Replay an older valid record | Remembered trusted head/checkpoint and replay policy | A fresh device needs an independent reference |
| Hide recent records or show devices different histories | Authenticated history plus independent checkpoints/comparison | An internally valid old prefix alone does not reveal omission |
| Delete all ciphertext or refuse reads | Independent backups/replicas | A signature or on-chain hash cannot reconstruct missing ciphertext |

Authenticated encryption does not prevent the database write. It lets the client reject an unauthorized modification. Likewise, a signature makes alteration detectable, rather than making storage physically immutable.

KeyVault already uses AES-GCM, an authenticated-encryption mode. A database-only attacker without the AES key cannot normally construct arbitrary replacement plaintext that passes authentication. However, symmetric authentication establishes possession of the shared secret, not a distinct wallet/device identity. Public-key signatures can provide that additional authorization distinction. Neither mechanism automatically proves freshness. [Web Crypto encryption documentation](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt).

## Keep signatures independently of transactions

A wallet can sign a record without publishing a blockchain transaction. A possible signed envelope binds the application/protocol version, vault ID, unique operation ID, key version, parent/head references, and a hash of the complete encrypted envelope (including its nonce). The client verifies against a previously trusted wallet key or a properly authorized device key.

EIP-712 provides structured off-chain signing and domain separation, but explicitly does not supply replay protection by itself. Operation identities, parent references, authorization, and replay checks remain protocol responsibilities. Contract-wallet verification also needs a deliberate design; recovering an EOA address is not a universal wallet-verification solution. [EIP-712](https://eips.ethereum.org/EIPS/eip-712).

Wallet authorization of device signing keys could reduce repeated prompts, but adds device enrollment, key protection, revocation, and compromise recovery. It should not be bolted on without specifying those semantics.

## What the blockchain additionally contributes

A signed row proves that an authorized signer approved particular content. A finalized blockchain history supplies a shared ordering/publication reference under the chain's consensus assumptions. Transaction signatures and ledger consensus are different parts of that guarantee. [Ethereum transactions](https://ethereum.org/en/developers/docs/transactions/).

Example: a device has published through revision 12. A compromised database serves a complete, correctly signed history ending at revision 7. Every individual signature can verify. A device that remembers revision 12 detects the rollback; a fresh device that trusts only this database may not know that revision 12 exists.

Hash-linking records detects broken links within a presented history, but does not independently prove that the presented head is the latest. A signed head stored in that same database can also be replayed. A database sequence number or append-only policy is not sufficient protection against an administrator/attacker who controls the database itself.

The existing KeyVault contract's reset function also matters: the application-visible entries can be reset and overwritten by the owning wallet. Historical transactions remain, but the client must deliberately verify the relevant history/head; merely reading a count via one RPC is not full cryptographic verification of vault history.

## A hybrid worth considering

Store encrypted, authenticated records in Turso/Supabase and periodically publish an authorized commitment to their history on-chain. This might be a Merkle root or an authenticated log-head commitment with a vault identifier and monotonic epoch/revision. The update protocol must prevent stale competing writers from silently replacing newer heads.

Clients obtain the latest sufficiently finalized checkpoint independently of the database and verify downloaded data against it. A stale/incomplete response cannot satisfy a newer trusted commitment. If fetching the checkpoint fails, show the last verified point and uncertainty; do not certify freshness.

Limitations:

- Updates after the last checkpoint are not yet covered by its guarantee.
- An inclusion proof establishes membership, not that the server supplied every required record. Verify a complete snapshot/manifest or the appropriate authenticated log proofs.
- A root authenticates data but does not keep it available. Retain independent encrypted backups/replicas and prove restoration works.
- Key or client-code compromise remains outside a database-only threat model. An attacker with authorized signing keys can produce valid malicious changes.
- Chain finality/reorganizations and RPC trust must be handled explicitly.

This preserves a useful blockchain role while allowing most storage to move off-chain. It changes the availability model compared with putting full ciphertext on-chain.

## Provider considerations

**Supabase:** Browser-facing access can use a publishable key, an authenticated user session, and ownership/membership RLS policies on exposed tables. Privileged secret/service-role credentials must remain outside the extension. RLS limits normal client access but is not protection against a compromised privileged database administrator; encryption/signature verification must remain in the trusted client. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

**Turso:** Database-scoped tokens and table/action restrictions can constrain client access. A database per vault/user is one isolation option; a shared database needs an appropriate authorization boundary. Do not distribute organization-wide platform credentials. Backend token scope is access control, not end-to-end cryptographic protection. [Turso authentication and scoped permissions](https://turso.tech/blog/introducing-databases-anywhere-with-turso-sync).

For either provider, distinguish a KeyVault-managed service from bring-your-own storage. The former needs a multi-user account/authorization system; the latter needs endpoint/token provisioning, rotation, migration, and user-friendly recovery. A fresh device must be able to access the storage backend without first unlocking a token stored exclusively inside that inaccessible backend's vault. Backend-account recovery and vault-key recovery are separate problems.

## Signed Git history and prohibiting force pushes

Signed Git history is a viable way to store authenticated vault history without publishing all ciphertext on-chain. Ordinary Git commit hashes bind content/history, but alone do not identify an authorized writer: someone with write access can create a different commit. A client-verifiable signature checked against an independently trusted user/device key adds authorship/authorization evidence.

Disabling force pushes and branch deletion is useful operational protection. However, no-force-push still permits appending a commit that changes or deletes current files. GitHub administrators can be exempt from branch rules by default; administrators or actors with rule-management privileges can also change the configured policy. These policies do not create a cryptographic guarantee against the hosting service itself. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).

KeyVault should verify signatures itself, against its vault's authorized keys, rather than trusting an API's verification flag. GitHub's Verified badge can also describe commits signed by GitHub's own web-flow key; that is a different trust model from a signature whose private key never leaves the user's device. [GitHub commit signature verification](https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification).

A possible Git-backed design:

1. Encrypt and sign vault operations locally, binding their vault/operation identities and history references.
2. Store them in Git with branch protections, scoped transport credentials, and retry-safe pushes.
3. Verify all accepted operations and authenticated history locally; remember the accepted head and reject unexplained rollback/divergence. Reconcile legitimate concurrent branches explicitly.
4. Keep an independent encrypted backup. Obtain independent trusted checkpoints when stronger rollback detection is needed, particularly on a fresh device.

The existing GitHub feature uses Contents API uploads and does not currently implement this local signing/verification/checkpoint protocol. Branch protection alone would not supply it.

For provider portability, prefer signatures on the vault format itself rather than requiring native Git commit signatures as the only proof. The same authenticated envelope can then be stored in Git, Turso, Supabase, or on-chain. Git signatures may be an additional layer.

Remaining limits are unchanged: a host can delete/withhold data, replay an old valid history to an unwitnessed fresh client, or show isolated clients different valid branches. Trusted remembered heads detect rollback relative to those heads; independent checkpoints establish a stronger reference. Compromise of the trusted client/signing keys requires separate protections. There is no way to make a single hostile storage provider supply data it refuses to supply; recovery requires another accessible copy.

## Suggested next decision

Specify the intended guarantee before choosing the database:

- Detect unauthorized content changes: authenticated encryption, with signatures if writer identity is needed.
- Detect rollback/omission even on a fresh device: add an independent trusted checkpoint/history source.
- Recover from storage compromise/deletion: add independently accessible ciphertext backups.

A useful prototype would use one database adapter, an encrypted local outbox, client-verified records, and adversarial tests for replacement, replay, omission, and deletion. Add multi-provider writes only once the protocol handles those cases. No infrastructure was provisioned or code changed for this discussion.
