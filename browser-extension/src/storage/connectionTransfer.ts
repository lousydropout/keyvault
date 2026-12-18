import browser from "webextension-polyfill";
import { validName } from "../github/api";
import type { Checkpoint } from "../github/history";
import type { Primary } from "../github/storage";
import { protectedStore } from "../sync/browserJournal";
import { incomingConnectionsField, reveal } from "../utils/localVault";
import { bucket } from "./s3";
import type { Access } from "./provider";
import type { Repository } from "./types";

// Keep settings out of the copyable secret inbox. Transfer checkpoint digests,
// never a trusted batch cache, vault key, login history or local preferences.
export type Connection = {
  role: "primary" | "backup"; repo: Repository; access: Access; count: number; digest: string;
};
export type ConnectionTransfer = { kind: "sync-v1"; connections: Connection[] };
export type ConnectionDraft = { pending?: { id: string; vault: string; item: ConnectionTransfer; source: "file" | "browser" } };
export const incomingConnections = () => protectedStore<ConnectionDraft>(incomingConnectionsField, {});
const invalid = () => new Error("Invalid sync settings");
const text = (s: unknown, max = 4096): s is string =>
  typeof s === "string" && s.length > 0 && s.length <= max && !/\s/.test(s);

function connection(row: Connection): Connection {
  const { role, repo, access, count, digest } = row;
  if (!Number.isSafeInteger(count) || count < 0 || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest) ||
      (role !== "primary" && role !== "backup")) throw invalid();
  const { destination, branch, owner, name, id } = repo;
  if (!destination) {
    if (role !== "primary" || !text(access) || !Number.isSafeInteger(id) || id <= 0 ||
        !text(branch, 1024) || !text(owner, 39) || !/^[a-zA-Z0-9-]+$/.test(owner) ||
        !text(name, 100) || !validName(name)) throw invalid();
    return { role, count, digest, repo: { id, branch, owner, name }, access };
  }
  if (!text(branch, 64) || !/^[0-9a-f]{64}$/.test(branch) || typeof access === "string") throw invalid();
  if (destination.kind === "s3" && access.kind === "s3") {
    if (!text(destination.url, 2048) || !text(destination.region, 64) || !text(access.id, 256) ||
        !/^[a-zA-Z0-9_.-]+$/.test(access.id) || !text(access.secret) ||
        (access.session !== undefined && access.session !== "" && !text(access.session))) throw invalid();
    const target = bucket(destination.url, destination.region);
    return { role, count, digest, repo: { id: 0, branch, owner: "s3", name: target.url, destination: target },
      access: { kind: "s3", id: access.id, secret: access.secret, ...(access.session ? { session: access.session } : {}) } };
  }
  if (destination.kind === "drive" && access.kind === "drive" && text(destination.account, 256) &&
      /^[\w-]+$/.test(destination.account) && (access.token === undefined || text(access.token, 8192))) {
    return { role, count, digest, repo: { id: 0, branch, owner: "drive", name: "Keyvault app data",
      destination: { kind: "drive", account: destination.account } }, access: { kind: "drive", token: access.token } };
  }
  throw invalid();
}

export const connectionId = (repo: Repository) => repo.destination ? repo.branch : "github/" + repo.id + "/" + repo.branch;
export function validateConnections(value: unknown): ConnectionTransfer {
  const item = value as ConnectionTransfer;
  if (!item || item.kind !== "sync-v1" || !Array.isArray(item.connections) || !item.connections.length) throw invalid();
  const connections = item.connections.map(connection);
  if (new Set(connections.map(c => connectionId(c.repo))).size !== connections.length ||
      connections.some((c, i) => i > 0 && c.role === "primary")) throw invalid();
  return { kind: "sync-v1", connections };
}

export function describe({ role, repo, access }: Pick<Connection, "role" | "repo" | "access">) {
  const dest = repo.destination;
  const name = !dest ? "GitHub · " + repo.owner + "/" + repo.name : dest.kind === "drive"
    ? "Google Drive · " + dest.account : "S3 · " + dest.url + " · " + dest.region;
  return { role, name, id: connectionId(repo), url: dest?.kind === "s3" ? dest.url : undefined,
    drive: dest?.kind === "drive", signIn: typeof access !== "string" && access.kind === "drive" && !access.token };
}
function available(config: Primary) {
  const rows: Connection[] = [];
  function add(role: Connection["role"], repo: Repository, access: Access | null, point: Checkpoint) {
    if (access && point.verified) rows.push({ role, repo, access, count: point.count, digest: point.digest });
  }
  add("primary", config.repo, config.token, config.point);
  for (const copy of config.backups ?? []) add("backup", copy.repo, copy.access, copy.point);
  return rows;
}
export function choices(config: Primary | null) {
  return config ? available(config).map(describe) : [];
}
export function review(draft: ConnectionDraft) {
  const p = draft.pending;
  return p && { id: p.id, vault: p.vault, source: p.source, rows: validateConnections(p.item).connections.map(describe) };
}

export function listConnections(config: Primary | null) {
  const rows = choices(config);
  return { rows, complete: !!config && rows.length === 1 + (config.backups?.length ?? 0) };
}

export async function readConnections(field: string, vault: string, selected: ReturnType<typeof choices>, all: boolean) {
  const data = await browser.storage.local.get([field]);
  const config = JSON.parse(String(await reveal(field, data[field]))) as Primary;
  if (config.vault !== vault || !selected.length) throw invalid();
  const rows = available(config).filter(row => all || selected.some(c => c.id === connectionId(row.repo)));
  if ((all && !listConnections(config).complete) || JSON.stringify(rows.map(describe)) !== JSON.stringify(selected)) throw invalid();
  return validateConnections({ kind: "sync-v1", connections: rows });
}

export function discardConnections(id: string) {
  return incomingConnections().update(draft => {
    if (draft.pending?.id !== id) throw invalid();
    delete draft.pending;
  });
}

export function stageConnections(vault: string, item: ConnectionTransfer, source: "file" | "browser", check: () => void) {
  return incomingConnections().update(draft => {
    check();
    if (draft.pending) throw invalid();
    draft.pending = { id: crypto.randomUUID(), vault, source, item: validateConnections(item) };
  });
}
