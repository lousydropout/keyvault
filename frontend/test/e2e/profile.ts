// Copied only into the temporary test build. This page never ships in the extension.
import { createChainContract } from "@/config";
import { localKeyvaultAddress as contract } from "@/utils/localKeyvaultAddress";
import { basePasswordCred, encryptEntries } from "@/utils/credentials";
import { importCryptoKey } from "@/utils/encryption";
import { unlockVault, newRecoveryCode, hasVault } from "@/utils/localVault";
import { browserJournal, protectedStore } from "@/sync/browserJournal";
import { SyncProtocol, type Scope } from "@/sync/protocol";
import { publishToBrowser } from "@/sync/browserPublication";
import { vaultSigner } from "@/sync/signingKey";
import { approve, pinPolicy, type Identity, type Signer } from "@/../../shared/signing";
import { httpCache } from "@/sync/httpCache";
import { fromIntent, type Outbox } from "@/sync/publication";

const chainId = 31337;
let key: CryptoKey;
let device: Signer;
let scope: Scope;
let protocol: SyncProtocol;
let cache: ReturnType<typeof httpCache>;
let wallet: `0x${string}`;
const outbox = () => protectedStore<Outbox>("publicationV1", {});
const history = () => createChainContract(chainId).read.getEntries([wallet, 0n, 100n]);

Object.assign(window, { fixture: {
  async open(input: { scope: Scope; jwk: JsonWebKey; wallet: typeof wallet }) {
    const exists = await hasVault();
    await unlockVault(exists ? "unlock" : "create", "synthetic profile passphrase", exists ? "" : newRecoveryCode());
    key = await importCryptoKey(input.jwk);
    scope = input.scope;
    device = await vaultSigner(scope.vault, "device");
    wallet = input.wallet;
    protocol = new SyncProtocol(input.scope, key, browserJournal(input.scope));
    return exists;
  },
  async publishLegacy() {
    const encrypted = await encryptEntries(key, [{ ...basePasswordCred, id: 11, url: "https://example.test",
      username: "demo", password: "synthetic-original" }]);
    await publishToBrowser({ id: crypto.randomUUID(), chainId, wallet, contract, startIndex: 0,
      entries: [encrypted.iv + encrypted.ciphertext] });
    return outbox().update(state => !state.pending);
  },
  async restore() {
    const entries = await history();
    await protocol.migrate([...entries], []);
    const { items, pending } = await protocol.status();
    if (items.length !== 1 || items[0].heads.length !== 1 || pending.length) throw new Error("Unexpected history");
    const latest = await protocol.credential(items[0].heads[0]);
    if (!("password" in latest)) throw new Error("Expected a password");
    return { count: entries.length, password: latest.password };
  },
  async prepare() {
    const [item] = (await protocol.status()).items;
    const previous = await protocol.credential(item.heads[0]);
    if (!("password" in previous)) throw new Error("Expected a password");
    const next = await protocol.save({ ...previous, password: "synthetic-updated", timestamp: previous.timestamp + 1 }, item);
    const { intent } = await protocol.prepare({ chainId, wallet, contract }, [next.id], (await history()).length);
    return intent.id;
  },
  async preparePending() {
    const { pending } = await protocol.status();
    const { intent } = await protocol.prepare({ chainId, wallet, contract }, pending, (await history()).length);
    return intent.id;
  },
  async publish(id: string) {
    await publishToBrowser(await fromIntent(protocol, id), protocol);
  },
  deviceKey() { return device.publicKey; },
  async ownerKey() { return (await vaultSigner(scope.vault, "owner")).publicKey; },
  async approveDevices(devices: string[]) {
    const owner = await vaultSigner(scope.vault, "owner");
    return approve(owner, { ...scope, tenant: "fixture", owner: owner.publicKey, revision: 1,
      publicRead: false, devices, retained: [] });
  },
  async cache(input: { endpoint: string; pin: Identity & { revision: number }; signed: Awaited<ReturnType<typeof approve>> }) {
    const policy = await pinPolicy(input.pin, input.signed);
    cache = httpCache(input.endpoint, policy, device);
  },
  async unauthorizedWrite() {
    // Re-submit a genuine on-chain record with this unapproved device key.
    const { decodeEntry } = await import("@/sync/protocol");
    const { row } = await decodeEntry(key, scope, (await history())[1]);
    await cache.append(scope, [row]);
  },
  async push() {
    return protocol.push(cache, (await protocol.status()).items[0].item);
  },
  async pull() { await protocol.pull(cache); },
  async edit(password: string) {
    const [item] = (await protocol.status()).items;
    const previous = await protocol.credential(item.heads[0]);
    if (!("password" in previous)) throw new Error("Expected a password");
    const saved = await protocol.save({ ...previous, password, timestamp: previous.timestamp + 1 }, item);
    return saved.id;
  },
  async status() { return protocol.status(); },
} });
