import { serialize, type Cache, type Envelope, type Scope } from "./protocol";

// Reference adapter for provider conformance tests. The synchronous portion
// commits the entire branch and advances its head in one JS turn.
export class MemoryCache implements Cache {
  private records = new Map<string, Envelope[]>();
  constructor(private pageSize = 50) {
    if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error("Invalid page size");
  }

  private namespace(scope: Scope) { return JSON.stringify([scope.vault, scope.epoch]); }

  async append(scope: Scope, branch: Envelope[]): Promise<"stored" | "conflict"> {
    const namespace = this.namespace(scope);
    const history = this.records.get(namespace) ?? [];
    const tip = branch[branch.length - 1];
    if (!tip) throw new Error("Missing operation");
    const previous = history.filter(row => row.item === tip.item);
    const head = previous[previous.length - 1];
    const known = new Map(history.map(row => [row.id, row]));
    const additions: Envelope[] = [];
    for (const row of branch) {
      if (row.item !== tip.item || row.epoch !== scope.epoch || row.vault !== scope.vault)
        throw new Error("Invalid namespace");
      const prior = known.get(row.id);
      if (prior) {
        if (serialize(prior) !== serialize(row)) throw new Error("Operation ID collision");
        continue;
      }
      if (row.parents.some(id => known.get(id)?.item !== tip.item)) return "conflict";
      known.set(row.id, row);
      additions.push(row);
    }
    if (!additions.length) return "stored";
    const ancestors = new Set([tip.id]);
    for (const row of [...branch].reverse()) {
      if (ancestors.has(row.id)) row.parents.forEach(id => ancestors.add(id));
    }
    if ((head && !ancestors.has(head.id)) || additions.some(row => !ancestors.has(row.id)))
      return "conflict";
    this.records.set(namespace, [...history, ...structuredClone(additions)]);
    return "stored";
  }

  async read(scope: Scope, after: string | null) {
    const history = this.records.get(this.namespace(scope)) ?? [];
    const start = after === null ? 0 : history.findIndex(row => row.id === after) + 1;
    if (after !== null && !start) throw new Error("Cache history unavailable");
    const records = history.slice(start, start + this.pageSize);
    return { records: structuredClone(records), cursor: records.length ? records[records.length - 1].id : after,
      more: start + records.length < history.length };
  }
}
