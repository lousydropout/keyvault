import type { Check, Counts, Report, Result } from "../../../shared/backupHealth";
import { readCatalog, rowsDigest, sameCatalog } from "../github/batches";
import { verifyLocal, verifyPrefix, type Checkpoint } from "../github/history";
import type { Primary } from "../github/storage";
import type { Keys } from "../sync/browserSync";
import { openVaultKeys } from "../sync/vaultKeys";
import { phonebook } from "../utils/contacts";
import type { Cred } from "../utils/credentials";
import { fileLimit, openFile } from "./connectionFile";
import { connectionId } from "./connectionTransfer";
import { provider } from "./provider";
import { providerName, requireActive, type Repository } from "./types";

export type RecoveryFiles = { key: File; connections: File };

export function inventory(rows: Cred[]): Counts {
  const latest = new Map<string, Cred>();
  for (const row of rows) {
    const id = row.type + "/" + row.id;
    if ((latest.get(id)?.timestamp ?? -1) <= row.timestamp) latest.set(id, row);
  }
  const counts = { Passwords: 0, Passkeys: 0, Authenticators: 0, "Secure notes": 0,
    Contacts: phonebook(rows).length, "Site icons": 0 };
  for (const row of latest.values()) {
    if ("isDeleted" in row && row.isDeleted) continue;
    if (row.type === 0 && !row.isDeleted) {
      if (row.password) counts.Passwords++;
      if (row.otp) counts.Authenticators++;
      counts.Passkeys += row.passkeys?.length ?? 0;
    } else if (row.type === 4) counts["Secure notes"]++;
    else if (row.type === 5) counts["Site icons"]++;
  }
  return counts;
}

async function compare(primary: Cred[], copy: Cred[]): Promise<Result["status"]> {
  const n = Math.min(primary.length, copy.length);
  if (await rowsDigest(primary.slice(0, n)) !== await rowsDigest(copy.slice(0, n))) return "different";
  return copy.length === primary.length ? "current" : copy.length < primary.length ? "behind" : "ahead";
}

function identity(repo: Repository) {
  return JSON.stringify([connectionId(repo), repo.owner, repo.name, repo.destination?.kind,
    repo.destination?.kind === "drive" ? repo.destination.account : repo.destination?.region]);
}

// A rehearsal must stand on the two supplied files. Never silently substitute
// the live session's token, keys, or cached plaintext for missing recovery data.
async function recovery(files: RecoveryFiles | undefined, config: Primary, active: () => boolean) {
  if (!files || files.key.size > 16384 || files.connections.size > fileLimit) throw Error();
  const keys = await openVaultKeys(JSON.parse(await files.key.text()), active);
  if (keys.scope.vault !== config.vault) throw Error();
  const { connections } = await openFile(keys.key, await files.connections.text());
  requireActive(active);
  const locations = [config, ...config.backups ?? []];
  if (locations.length !== connections.length || connections[0].role !== "primary" ||
      identity(config.repo) !== identity(connections[0].repo)) throw Error();
  const ordered = locations.map(({ repo }) => {
    const entry = connections.find(c => identity(c.repo) === identity(repo));
    if (!entry) throw Error();
    return entry;
  });
  return { keys, ordered };
}

type Snapshot = { config: Primary; rows: Cred[] };
export async function verifyBackups(mode: Check, live: Keys, { config, rows }: Snapshot,
    active: () => boolean, files?: RecoveryFiles, connect = provider): Promise<Report> {
  requireActive(active);
  if (config.vault !== live.scope.vault || !config.point.verified) throw Error();
  await verifyLocal(config.point, rows, config.compact);
  const kit = mode === "recovery" ? await recovery(files, config, active) : undefined;
  const keys = kit?.keys ?? live;
  const results: Result[] = [];
  const targets = [{ repo: config.repo, access: config.token, point: config.point }, ...config.backups ?? []];
  let primary: Cred[] | undefined;
  // Only skip batches when every location is pinned to the same prefix.
  // If the primary advances, compare full histories as usual.
  const compact = mode === "quick" && config.compact && targets.every(t =>
    t.point.count === config.point.count && t.point.digest === config.point.digest)
    ? rows.slice(0, config.compact.count) : undefined;
  const recheck: (() => Promise<void>)[] = [];
  for (const [i, target] of targets.entries()) {
    requireActive(active);
    const entry = kit?.ordered[i];
    const { repo, access } = entry ?? target;
    const name = providerName(repo.destination);
    const point: Checkpoint = target.point;
    try {
      if (!access) throw Error();
      const api = await connect(repo, access, keys, active);
      if (entry && typeof access === "string" && (!("account" in api) || typeof api.account !== "function" ||
          (await api.account()).toLowerCase() !== repo.owner.toLowerCase())) throw Error();
      await api.verify(repo);
      const head = await api.head(repo);
      if (!head?.index) throw Error();
      if (compact && (!i || primary === compact) && point.verified &&
          await sameCatalog(api, repo, keys, head, point.verified, point.count)) {
        primary = compact;
        results.push({ provider: name, status: i ? "current" : "primary",
          counts: inventory(compact), revision: point.count, degraded: false });
      } else {
        const cached = mode === "quick" && !config.compact && point.verified ?
          { rows: rows.slice(0, point.count), verified: point.verified } : undefined;
        const remote = await readCatalog(api, repo, keys, head, cached, undefined, mode !== "quick");
        requireActive(active);
        try {
          await verifyPrefix(point, remote.rows);
          if (entry) await verifyPrefix({ count: entry.count, digest: entry.digest, verified: {} }, remote.rows);
        } catch {
          results.push({ provider: name, status: "rollback" });
          continue;
        }
        const counts = inventory(remote.rows);
        const status = !i ? "primary" : !primary ? "unknown" :
          primary === compact ? (remote.rows.length === point.count ? "current" : "ahead") :
          await compare(primary, remote.rows);
        if (!i) primary = remote.rows;
        results.push({ provider: name, status, counts, revision: remote.rows.length, degraded: !!remote.repairs.size });
      }
      // Compare pinned snapshots again after reading all providers. A write
      // while reading must not produce a green report based on a stale head.
      recheck.push(async () => {
        requireActive(active);
        try {
          if ((await api.head(repo))?.sha !== head.sha) results[i] = { provider: name, status: "changed" };
        } catch { results[i] = { provider: name, status: "failed" }; }
      });
    } catch {
      requireActive(active);
      results.push({ provider: name, status: "failed" });
    }
  }
  for (const check of recheck.reverse()) await check();
  requireActive(active);
  if (results[0].status !== "primary")
    for (const row of results) if (row.counts) row.status = "unknown";
  return { mode, pending: rows.length - (config.compact?.count ?? config.point.count),
    localBehind: (results[0].revision ?? 0) > config.point.count, results };
}
