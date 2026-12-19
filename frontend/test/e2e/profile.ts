// Copied only into the temporary test build. This page never ships in the extension.
import { createChainContract } from "@/config";
import { localKeyvaultAddress as contract } from "@/utils/localKeyvaultAddress";
import { syncBrowser } from "@/sync/browserSync";
import { parseEncryptedText } from "@/utils/encryption";
import { withCurrentLogins } from "@/utils/loginStore";
import { readLatest } from "@/utils/loginIndex";
import {
  basePasswordCred, createNewPasswordCred, decryptEntries, deletePasswordCred, encryptEntries,
  flattenCredsByUrl, getCredsByUrl, isPasswordCred, updatePasswordCred, type Cred,
} from "@/utils/credentials";
import { createVaultBackup, openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import { unlockVault, newRecoveryCode, hasVault } from "@/utils/localVault";
import { browserJournal, protectedStore } from "@/sync/browserJournal";
import { SyncProtocol } from "@/sync/protocol";
import { prefixDigest } from "@/sync/finality";
import { publishToBrowser } from "@/sync/browserPublication";
import { approve, pinPolicy, type Signer } from "@/../../shared/signing";
import { httpCache } from "@/sync/httpCache";
import { fromIntent, type Outbox } from "@/sync/publication";

const chainId = 31337;
let key: CryptoKey;
let signing: Signer;
let scope: Awaited<ReturnType<typeof openVaultKeys>>["scope"];
let protocol: SyncProtocol;
let cache: ReturnType<typeof httpCache>;
let wallet: `0x${string}`;
const outbox = () => protectedStore<Outbox>("publicationV1", {});
const history = () => createChainContract(chainId).read.getEntries([wallet, 0n, 100n]);

Object.assign(window, { fixture: {
  async open(input: { backup?: VaultBackup; generate?: boolean; wallet: typeof wallet }) {
    const exists = await hasVault();
    await unlockVault(exists ? "unlock" : "create", "synthetic profile passphrase", exists ? "" : newRecoveryCode());
    const store = protectedStore<VaultBackup | null>("jwk", input.generate ? await createVaultBackup() : input.backup ?? null);
    // This fixture uses the same protected field as setup. On restart no
    // backup is supplied, so it must unlock the saved file.
    const backup = await store.update(value => value);
    if (!backup) throw new Error("Missing vault backup");
    ({ key, signing, scope } = await openVaultKeys(backup));
    wallet = input.wallet;
    protocol = new SyncProtocol(scope, key, browserJournal(scope));
    return exists;
  },
  async exportBackup() {
    return protectedStore<VaultBackup | null>("jwk", null).update(value => value);
  },
  async publishLegacy() {
    const encrypted = await encryptEntries(key, [{ ...basePasswordCred, id: 11, url: "https://example.test",
      username: "demo", password: "synthetic-original" }]);
    await publishToBrowser({ id: crypto.randomUUID(), chainId, wallet, contract, startIndex: 0, prefix: await prefixDigest([]),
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
  identity() { return { ...scope, publicKey: signing.publicKey }; },
  async policy() {
    return approve(signing, { ...scope, tenant: "personal", publicKey: signing.publicKey, revision: 1, publicRead: false });
  },
  async cache(input: { endpoint: string; signed: Awaited<ReturnType<typeof approve>> }) {
    const policy = await pinPolicy({ ...scope, tenant: "personal", publicKey: signing.publicKey, revision: 1 }, input.signed);
    cache = httpCache(input.endpoint, policy, signing);
  },
  async wrongSecret(input: { endpoint: string; signed: Awaited<ReturnType<typeof approve>> }) {
    const wrong = await openVaultKeys(await createVaultBackup());
    const other = httpCache(input.endpoint, input.signed.policy, wrong.signing);
    await other.read(scope, null);
  },
  async dashboard() {
    await chrome.storage.local.set({ step: "3", chainId: "31337", pubkey: JSON.stringify(wallet), devMode: "true", enabledChainIds: "[31337]" });
    await chrome.storage.session.set({ view: JSON.stringify("Sync") });
  },
  async chainCount() { return (await history()).length; },
  pendingCount() {
    return protectedStore<Cred[]>("pendingCreds", []).update(rows => rows.length);
  },
  // Apply test edits through the extension's normal revision checks. Relative
  // timestamps let the test vary clock order independently of mining order.
  async changeLogins(changes: { site: string; operation: string; offset?: number }[]) {
    await withCurrentLogins((rows, append) => {
      for (const { site, operation, offset = 1 } of changes) {
        const url = "https://" + site + ".test";
        const base = rows.find(row => new URL(row.url).origin === url);
        if (operation === "add") {
          if (base) throw Error("Duplicate fixture login");
          append(createNewPasswordCred({ url, username: "original", password: "synthetic", description: "" }));
          continue;
        }
        if (!base || base.username !== "original") throw Error("Expected a shared base revision for " + site);
        const next = operation === "delete" ? deletePasswordCred(base) : updatePasswordCred(base,
          operation === "note" ? { description: "changed" } : { username: operation });
        append({ ...next, timestamp: base.timestamp + offset }, base);
      }
    });
  },
  async configureBackup(repo: string) {
    await protectedStore<object[]>("githubRepos", []).update(rows => {
      rows.push({ name: repo, url: "https://github.com/" + repo, pat: "synthetic-token" });
    });
  },
  async summarizeBackup(files: string[]) {
    const { credentials, errors } = await decryptEntries(key, files.map(parseEncryptedText));
    if (errors.length) throw Error("Cannot read test backup");
    const visible = flattenCredsByUrl(getCredsByUrl(credentials)).filter(isPasswordCred).filter(row => !row.isDeleted);
    return { rows: credentials.length, active: visible.map(row => new URL(row.url).hostname).sort() };
  },
  async currentLogins() {
    const rows = (await readLatest()).filter(isPasswordCred);
    return Object.fromEntries(rows.map(row => [new URL(row.url).hostname.split(".")[0],
      row.isDeleted ? "deleted" : row.username + (row.description ? "+note" : "")]));
  },
  async automatic({ endpoint, add }: { endpoint: string; add?: boolean }) {
    const pending = protectedStore<Cred[]>("pendingCreds", []);
    if (add) await pending.update(rows => rows.push({ ...basePasswordCred, id: 32,
      url: "https://example.test", password: "synthetic-auto" }));
    const result = await syncBrowser({ key, signing, scope }, { endpoint, wallet: wallet.toLowerCase(), vault: scope.vault },
      wallet, chainId, (await history()).map(parseEncryptedText), () => true);
    return { ...result, pending: await pending.update(rows => rows.length) };
  },
  async publishQueue(divergent = false) {
    const pending = await protectedStore<Cred[]>("pendingCreds", []).update(rows => rows);
    const encrypted = await encryptEntries(key, pending);
    const local = [...await history()];
    if (divergent) local[0] = "different";
    await publishToBrowser({ id: crypto.randomUUID(), chainId, wallet, contract, startIndex: local.length, prefix: await prefixDigest(local),
      entries: [encrypted.iv + encrypted.ciphertext] });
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
