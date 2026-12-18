import { credentialRevisionKey, CURRENT_VERSION, isContactCred, isKeypairCred, isPasswordCred, isSecretShareCred, type Cred } from "../utils/credentials";
import { readHistory } from "./migration";
import { contactData, contactMethod } from "../utils/contacts";
import { hash, encrypt, decrypt, type Encrypted } from "../utils/encryption";

export type Scope = { vault: string; epoch: number };
export type Envelope = Scope & Encrypted & {
  version: 1;
  item: string;
  id: string;
  parents: string[];
};
export type Page = { records: Envelope[]; cursor: string | null; more: boolean };
export type Cache = {
  // A transaction inserts missing ancestors and the tip, then advances one head.
  // Compare the current head to a parent of the tip (null for creation).
  append(scope: Scope, branch: Envelope[]): Promise<"stored" | "conflict">;
  read(scope: Scope, after: string | null): Promise<Page>;
};
export type Destination = { chainId: number; contract: string; wallet: string };
export type Intent = Destination & {
  id: string;
  operations: string[];
  startIndex?: number;
  hash?: string;
  block?: string;
};
export type Evidence = Destination & {
  hash: string;
  block: string;
  finalized: boolean;
  success: boolean;
  entries: string[];
};
export type Journal = {
  scope: Scope;
  records: Envelope[];
  copied: string[];
  cursor: string | null;
  intents: Intent[];
  observed?: Destination & { operations: string[] };
  mirror?: string;
  migration?: { fingerprint: string; historical: string[]; synthetic: string[] };
};
export interface Store {
  // Serialize writers. Commit the whole result only after the callback succeeds.
  update<T>(change: (journal: Journal) => T): Promise<T>;
}

export function emptyJournal(scope: Scope): Journal {
  return { scope: { ...scope }, records: [], copied: [], cursor: null, intents: [] };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const address = /^0x[0-9a-f]{40}$/i;
const digest = /^0x[0-9a-f]{64}$/i;
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}
function metadata(row: Omit<Envelope, keyof Encrypted>) {
  return JSON.stringify(["keyvault-sync", row.version, row.vault, row.epoch, row.item, row.id, row.parents]);
}

// Fixed field order for idempotency and exact comparison with chain read-back.
export function serialize(row: Envelope) {
  return JSON.stringify([metadata(row), row.iv, row.ciphertext]);
}

/** Decode a versioned entry only after the caller has selected the new format.
 * This checks authenticity. Chain provenance and finality are separate checks. */
export async function decodeEntry(key: CryptoKey, scope: Scope, entry: string) {
  const [binding, iv, ciphertext] = JSON.parse(entry);
  const [, version, vault, epoch, item, id, parents] = JSON.parse(binding);
  const row: Envelope = { version, vault, epoch, item, id, parents, iv, ciphertext };
  check(serialize(row) === entry, "Noncanonical entry");
  return { row, credential: await authenticate(key, scope, row) };
}

export function validateCredential(value: unknown): asserts value is Cred {
  check(value && ((isPasswordCred(value) && value.type === 0 && typeof value.url === "string") ||
    (isKeypairCred(value) && value.type === 1) || (isSecretShareCred(value) && value.type === 2) ||
    (isContactCred(value) && value.type === 3)) &&
    value.version === CURRENT_VERSION && Number.isSafeInteger(value.id) &&
    Number.isSafeInteger(value.timestamp), "Invalid credential");
  if (isContactCred(value) && value.method === contactMethod) contactData(value);
}

async function authenticate(key: CryptoKey, scope: Scope, row: Envelope): Promise<Cred> {
  check(row.version === 1 && row.vault === scope.vault && row.epoch === scope.epoch &&
    typeof row.id === "string" && uuid.test(row.id) && typeof row.item === "string" && uuid.test(row.item) &&
    Array.isArray(row.parents) && row.parents.every(id => typeof id === "string" && uuid.test(id)) &&
    new Set(row.parents).size === row.parents.length && !row.parents.includes(row.id) &&
    typeof row.iv === "string" && typeof row.ciphertext === "string" &&
    Object.keys(row).length === 8, "Invalid envelope");
  const payload = await decrypt(key, row) as { binding: string; credential: unknown };
  check(payload.binding === metadata(row), "Envelope binding mismatch");
  validateCredential(payload.credential);
  return payload.credential;
}

function tips(records: Envelope[], item: string) {
  const history = records.filter(row => row.item === item);
  const superseded = new Set(history.flatMap(row => row.parents));
  return history.filter(row => !superseded.has(row.id));
}

function insert(journal: Journal, row: Envelope) {
  const prior = journal.records.find(record => record.id === row.id);
  if (prior) {
    check(serialize(prior) === serialize(row), "Operation ID collision");
    return;
  }
  for (const parent of row.parents) {
    check(journal.records.some(record => record.id === parent && record.item === row.item),
      "Missing or unrelated parent");
  }
  journal.records.push(row);
}

function confirmed(journal: Journal) {
  return new Set([...(journal.migration?.historical ?? []),
    ...(journal.observed?.operations ?? []),
    ...journal.intents.filter(intent => intent.block).flatMap(intent => intent.operations)]);
}

export class SyncProtocol {
  private readonly scope: Scope;
  constructor(scope: Scope, private key: CryptoKey, private store: Store) {
    check(uuid.test(scope.vault) && Number.isSafeInteger(scope.epoch) && scope.epoch > 0, "Invalid scope");
    this.scope = { ...scope };
  }

  private update<T>(change: (journal: Journal) => T) {
    return this.store.update(journal => {
      check(journal.scope.vault === this.scope.vault && journal.scope.epoch === this.scope.epoch,
        "Journal belongs to a different vault");
      return structuredClone(change(journal));
    });
  }

  // Bootstrap one elected device from a trusted chain snapshot and local
  // pending records. Existing on-chain bytes are never rewritten. New devices
  // must use the same migrated journal or fetch its authenticated branches.
  async migrate(entries: string[], pending: Cred[]) {
    const snapshot = structuredClone({ entries, pending });
    const fingerprint = await hash(JSON.stringify(snapshot));
    const history = await readHistory(this.key, this.scope, snapshot.entries, snapshot.pending);
    const imported: Envelope[] = [];
    const historical = new Set<string>();
    const seen = new Set<string>();
    const last = new Map<string, Envelope>();
    const pendingRows = history.pending.map(credential => ({ credential, id: undefined }));
    for (const { credential, id } of [...history.legacy, ...pendingRows]) {
      validateCredential(credential);
      const revision = credentialRevisionKey(credential);
      if (seen.has(revision)) continue;
      seen.add(revision);
      const identity = JSON.stringify([credential.type, credential.id]);
      const parent = last.get(identity);
      const header = { ...this.scope, version: 1 as const, item: parent?.item ?? id ?? crypto.randomUUID(),
        id: id ?? crypto.randomUUID(), parents: parent ? [parent.id] : [] };
      const row = { ...header, ...await encrypt(this.key, { binding: metadata(header), credential }) };
      await authenticate(this.key, this.scope, row);
      imported.push(row);
      last.set(identity, row);
      if (id) historical.add(row.id);
    }
    return this.update(journal => {
      if (journal.migration?.fingerprint === fingerprint) return;
      check(!journal.migration && !journal.records.length && !journal.intents.length, "Migration requires an empty journal");
      for (const row of imported) insert(journal, row);
      for (const row of history.versioned) {
        insert(journal, row);
        historical.add(row.id);
      }
      journal.migration = { fingerprint, historical: [...historical], synthetic: history.legacy.map(row => row.id) };
    });
  }

  // A cursor and upload acknowledgements belong to a single service.
  async bindMirror(identity: string) {
    await this.update(journal => {
      check(!journal.mirror || journal.mirror === identity || (!journal.cursor && !journal.copied.length), "Cache destination changed");
      journal.mirror = identity;
    });
  }

  async revisions() {
    const rows = await this.update(journal => journal.records);
    return Promise.all(rows.map(async row => ({
      row, credential: await authenticate(this.key, this.scope, row),
    })));
  }

  // Only pass a complete, independently verified finalized contract snapshot.
  // Legacy bundles use new IVs. Match their full plaintext revisions. Versioned
  // entries additionally require the exact operation bytes, including parents.
  async observeChain(target: Destination, entries: string[]) {
    check(Number.isSafeInteger(target.chainId) && target.chainId > 0 &&
      address.test(target.wallet) && address.test(target.contract), "Invalid destination");
    const history = await readHistory(this.key, this.scope, entries, []);
    const legacy = new Set(history.legacy.map(value => credentialRevisionKey(value.credential)));
    const wires = new Set(history.versioned.map(serialize));
    const revisions = await this.revisions();
    const operations = revisions.filter(({ row, credential }) =>
      wires.has(serialize(row)) || legacy.has(credentialRevisionKey(credential))).map(({ row }) => row.id);
    await this.update(journal => {
      if (journal.observed) check(journal.observed.wallet === target.wallet, "Wallet changed");
      journal.observed = { ...target, operations };
    });
  }

  async status() {
    return this.update(journal => {
      const done = confirmed(journal);
      const items = [...new Set(journal.records.map(row => row.item))];
      return {
        pending: journal.records.filter(row => !done.has(row.id)).map(row => row.id),
        copied: journal.copied,
        items: items.map(item => ({ item, heads: tips(journal.records, item).map(row => row.id) })),
        intents: journal.intents,
      };
    });
  }

  async credential(id: string) {
    const row = await this.update(journal => journal.records.find(record => record.id === id));
    check(row, "Unknown operation");
    return authenticate(this.key, this.scope, row);
  }

  // Caller supplies the revisions actually edited. Never silently rebase a stale form.
  async save(credential: Cred, base?: { item: string; heads: string[] }, newItem?: string) {
    validateCredential(credential);
    if (base) {
      for (const parent of base.heads) {
        const previous = await this.credential(parent);
        check(previous.type === credential.type && previous.id === credential.id, "Unrelated credential");
      }
    }
    const header = { ...this.scope, version: 1 as const, item: base?.item ?? newItem ?? crypto.randomUUID(),
      id: crypto.randomUUID(), parents: base ? [...base.heads] : [] };
    const encrypted = await encrypt(this.key, { binding: metadata(header), credential });
    const row = { ...header, ...encrypted };
    await authenticate(this.key, this.scope, row);
    return this.update(journal => {
      const current = tips(journal.records, row.item);
      check((!base || current.length > 0) && current.length === row.parents.length &&
        current.every(head => row.parents.includes(head.id)), "Stale edit or unresolved conflict");
      insert(journal, row);
      return row;
    });
  }

  // An edit made while another panel was fetching may have no provable
  // parent. Preserve it as a competing root until the user reviews both.
  async competingEdit(credential: Cred, item: string) {
    validateCredential(credential);
    const header = { ...this.scope, version: 1 as const, item, id: crypto.randomUUID(), parents: [] };
    const row = { ...header, ...await encrypt(this.key, { binding: metadata(header), credential }) };
    await authenticate(this.key, this.scope, row);
    await this.update(journal => {
      check(tips(journal.records, item).length, "Missing competing branch");
      insert(journal, row);
    });
  }

  async pull(cache: Cache) {
    let cursor = await this.update(journal => journal.cursor);
    const seen = new Set([cursor]);
    for (;;) {
      const page = structuredClone(await cache.read({ ...this.scope }, cursor));
      check(Array.isArray(page.records) && typeof page.more === "boolean", "Invalid page");
      if (!page.records.length) {
        check(!page.more && page.cursor === cursor, "Invalid empty page");
        return;
      }
      check(typeof page.cursor === "string" && !seen.has(page.cursor), "Invalid cursor");
      // Two restores wrap the same legacy record with different random IVs.
      // Adopt the first cached encoding only for a local, uncopied ancestor.
      const synthetic = await this.update(journal => journal.records.filter(row =>
        journal.migration?.synthetic.includes(row.id) && !journal.copied.includes(row.id) &&
        page.records.some(remote => remote.id === row.id)));
      for (const row of page.records) {
        const credential = await authenticate(this.key, this.scope, row);
        const local = synthetic.find(record => record.id === row.id);
        if (local) {
          const original = await authenticate(this.key, this.scope, local);
          check(metadata(local) === metadata(row) &&
            credentialRevisionKey(original) === credentialRevisionKey(credential), "Operation ID collision");
        }
      }
      await this.update(journal => {
        check(journal.cursor === cursor, "Concurrent download");
        for (const row of page.records) {
          const local = synthetic.find(record => record.id === row.id);
          if (local && !journal.copied.includes(row.id)) {
            const index = journal.records.findIndex(record => record.id === row.id);
            check(index >= 0 && serialize(journal.records[index]) === serialize(local), "Concurrent migration");
            journal.records[index] = row;
          } else insert(journal, row);
          if (!journal.copied.includes(row.id)) journal.copied.push(row.id);
        }
        journal.cursor = page.cursor;
      });
      if (!page.more) return;
      cursor = page.cursor;
      seen.add(cursor);
    }
  }

  async push(cache: Cache, item: string) {
    const needsBootstrap = await this.update(journal => journal.records.some(row =>
      row.item === item && journal.migration?.synthetic.includes(row.id) && !journal.copied.includes(row.id)));
    if (needsBootstrap) await this.pull(cache);
    const branch = await this.update(journal => {
      check(tips(journal.records, item).length === 1, "Choose a conflict resolution first");
      return journal.records.filter(row => row.item === item && !journal.copied.includes(row.id));
    });
    if (!branch.length) return "unchanged";
    for (const row of branch) await authenticate(this.key, this.scope, row);
    const result = await cache.append({ ...this.scope }, structuredClone(branch));
    if (result === "conflict") {
      await this.pull(cache);
      return result;
    }
    check(result === "stored", "Uncertain cache response");
    await this.update(journal => {
      for (const row of branch) if (!journal.copied.includes(row.id)) journal.copied.push(row.id);
    });
    return result;
  }

  async prepare(destination: Destination, ids: string[], startIndex?: number) {
    check(startIndex === undefined || (Number.isSafeInteger(startIndex) && startIndex >= 0), "Invalid start index");
    const target = { chainId: destination.chainId, wallet: destination.wallet.toLowerCase(),
      contract: destination.contract.toLowerCase() };
    check(Number.isSafeInteger(target.chainId) && target.chainId > 0 &&
      address.test(target.wallet) && address.test(target.contract), "Invalid destination");
    const operations = [...ids];
    check(operations.length > 0 && operations.length <= 20 &&
      new Set(operations).size === operations.length, "Invalid batch");
    const rows = await this.update(journal => operations.map(id => journal.records.find(row => row.id === id)));
    for (const row of rows) {
      check(row, "Unknown operation");
      await authenticate(this.key, this.scope, row);
    }
    return this.update(journal => {
      // A cache may supply a whole branch. A chain-only restore must see
      // every dependency before the revision that references it.
      const available = new Set(journal.migration?.historical ?? []);
      for (const intent of journal.intents) {
        if (intent.block && intent.wallet === target.wallet && intent.contract === target.contract &&
            intent.chainId === target.chainId) intent.operations.forEach(id => available.add(id));
      }
      for (const row of rows) {
        check(row && tips(journal.records, row.item).length === 1, "Conflicting history");
        check(!journal.observed?.operations.includes(row.id), "Already on chain");
        check(!journal.migration?.historical.includes(row.id), "Already in imported history");
        check(!journal.intents.some(intent => intent.operations.includes(row.id)), "Already submitted or reserved");
        check(row.parents.every(id => available.has(id)), "Publish missing parents first");
        available.add(row.id);
      }
      const intent = { ...target, id: crypto.randomUUID(), operations, startIndex };
      journal.intents.push(intent);
      return { intent, entries: rows.map(row => serialize(row!)) };
    });
  }

  async resume(id: string) {
    const snapshot = await this.update(journal => {
      const intent = journal.intents.find(value => value.id === id);
      check(intent, "Unknown submission");
      return { intent, rows: intent.operations.map(operation =>
        journal.records.find(row => row.id === operation)!) };
    });
    for (const row of snapshot.rows) await authenticate(this.key, this.scope, row);
    return { intent: snapshot.intent, entries: snapshot.rows.map(serialize) };
  }

  // Call only on a definitive wallet refusal before broadcast. Timeouts must
  // retain the reservation until the caller reconciles the transaction.
  async rejectedBeforeBroadcast(id: string) {
    await this.update(journal => {
      const index = journal.intents.findIndex(intent => intent.id === id);
      check(index >= 0 && !journal.intents[index].hash, "Cannot release submitted intent");
      journal.intents.splice(index, 1);
    });
  }

  async submitted(id: string, hash: string) {
    check(digest.test(hash), "Invalid transaction hash");
    await this.update(journal => {
      const intent = journal.intents.find(entry => entry.id === id);
      check(intent && (!intent.hash || intent.hash === hash), "Unknown or conflicting submission");
      intent.hash = hash;
    });
  }

  // Only a trusted chain reader may supply evidence. Missing finality or a
  // changed canonical block revokes prior confirmation without deleting data.
  async verify(id: string, read: (intent: Intent) => Promise<Evidence | null>) {
    const intent = await this.update(journal => journal.intents.find(entry => entry.id === id));
    check(intent?.hash, "Missing transaction hash");
    const evidence = await read(structuredClone(intent));
    return this.update(journal => {
      const current = journal.intents.find(entry => entry.id === id);
      check(current && current.hash === intent.hash && current.block === intent.block, "Stale verification");
      const matches = evidence && evidence.finalized === true &&
        digest.test(evidence.block) && evidence.hash === current.hash &&
        evidence.chainId === current.chainId && evidence.contract.toLowerCase() === current.contract &&
        evidence.wallet.toLowerCase() === current.wallet &&
        evidence.entries.length === current.operations.length &&
        current.operations.every((operation, index) =>
          serialize(journal.records.find(row => row.id === operation)!) === evidence.entries[index]);
      // Only a finalized revert for the exact call permits a new intent.
      if (matches && evidence.success === false) {
        journal.intents = journal.intents.filter(entry => entry.id !== id);
        return false;
      }
      const valid = matches && evidence.success === true;
      if (valid) current.block = evidence.block;
      else delete current.block;
      return !!valid;
    });
  }
}
