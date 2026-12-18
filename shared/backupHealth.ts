// Only allow fixed labels and bounded aggregate counts across the native bridge.
export const checks = ["quick", "deep", "recovery"] as const;
export type Check = typeof checks[number];
export const titles = { quick: "Quick check", deep: "Deep verification", recovery: "Recovery rehearsal" };
export const lifetime = 10 * 60_000;
export type HealthEndpoint = { role: "verify"; id: string; until: number };
export const categories = ["Passwords", "Passkeys", "Authenticators", "Secure notes", "Contacts", "Site icons"] as const;
export type Counts = Record<typeof categories[number], number>;
export const statuses = {
  primary: "Primary verified", current: "Matches primary", behind: "Behind primary",
  ahead: "Ahead of primary", different: "Different history", unknown: "Primary unavailable",
  rollback: "Checkpoint mismatch", failed: "Could not read or verify", changed: "Changed during check",
};
export type Result = {
  provider: "GitHub" | "S3" | "Google Drive";
  status: keyof typeof statuses;
  revision?: number;
  counts?: Counts;
  degraded?: boolean;
};
export type Report = { mode: Check; pending: number; localBehind: boolean; results: Result[] };

function invalid(): never { throw Error("Invalid verification message"); }
export function checkMode(value: unknown): Check {
  if (!checks.includes(value as Check)) invalid();
  return value as Check;
}
export function healthEndpoint(value: unknown): HealthEndpoint {
  const e = value as HealthEndpoint;
  if (e?.role !== "verify" || typeof e.id !== "string" || !/^[a-f0-9]{32}$/.test(e.id) ||
      !Number.isSafeInteger(e.until) || e.until <= Date.now() || e.until > Date.now() + lifetime) invalid();
  return { role: "verify", id: e.id, until: e.until };
}
function number(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) invalid();
  return n;
}
export function report(value: unknown, mode: Check): Report {
  const r = value as Report;
  if (r?.mode !== mode || typeof r.localBehind !== "boolean" || !Array.isArray(r.results) ||
      !r.results.length || r.results.length > 128) invalid();
  const results = r.results.map((row, i): Result => {
    const { provider, status } = row;
    if (!["GitHub", "S3", "Google Drive"].includes(provider) || typeof status !== "string" ||
        !Object.hasOwn(statuses, status)) invalid();
    if (["failed", "rollback", "changed"].includes(status)) return { provider, status };
    if ((!i) !== (status === "primary") || typeof row.degraded !== "boolean" ||
        row.revision === undefined || !row.counts) invalid();
    const counts = {} as Counts;
    for (const name of categories) counts[name] = number(row.counts[name]);
    return { provider, status, revision: number(row.revision), counts, degraded: row.degraded };
  });
  const primary = results[0];
  for (const copy of results.slice(1)) {
    if (copy.status === "current" && (primary.revision !== copy.revision ||
        categories.some(name => primary.counts?.[name] !== copy.counts?.[name]))) invalid();
    if (copy.status === "behind" && !(copy.revision! < primary.revision!)) invalid();
    if (copy.status === "ahead" && !(copy.revision! > primary.revision!)) invalid();
  }
  return { mode, pending: number(r.pending), localBehind: r.localBehind, results };
}

export function healthy(r: Report) {
  return !r.pending && !r.localBehind && r.results.length > 1 &&
    r.results.every((v, i) => !v.degraded && v.status === (i ? "current" : "primary"));
}

export function summary(r: Report) {
  const lines = [titles[r.mode] + " · " + (healthy(r) ? "All backups match" : "Needs attention")];
  if (r.pending) lines.push(r.pending + " local revisions pending. Sync before relying on the backups.");
  if (r.localBehind) lines.push("The primary has newer revisions. Sync this browser.");
  if (r.results.length === 1) lines.push("No additional backups configured.");
  for (const [i, row] of r.results.entries()) {
    const label = (i ? "Backup " + i : "Primary") + " · " + row.provider;
    const lag = row.status === "behind" ? " by " + (r.results[0].revision! - row.revision!) : "";
    lines.push(label + " · " + statuses[row.status] + lag + (row.revision === undefined ? "" : " · revision " + row.revision));
    if (row.degraded) lines.push("History readable, but redundant files need attention.");
  }
  return lines;
}
