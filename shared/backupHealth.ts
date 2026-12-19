export const checks = ["quick", "deep", "recovery"] as const;
export type Check = typeof checks[number];
export const titles = { quick: "Quick check", deep: "Deep verification", recovery: "Recovery rehearsal" };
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
