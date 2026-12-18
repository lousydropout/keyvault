import { CircleAlert, CircleCheck } from "lucide-react";
import { categories, statuses, titles, type Report, type Result } from "../../../shared/backupHealth";
import { problem } from "../storage/verification";
import { Button } from "./ui/button";

const advice = {
  behind: "Sync the primary first, then update this copy.",
  different: "Keep both histories. Review the changes before writing to either location.",
  ahead: "This copy has newer changes. Check them before updating either location.",
  rollback: "History no longer matches the saved checkpoint. Keep both copies and investigate.",
  failed: "Check access and connectivity, then retry. The data may still be intact.",
  changed: "Wait for sync to finish, then check again.",
  unknown: "This copy was readable. Retry when the primary is available.",
  primary: "", current: "",
};

function issue(row: Result, revision?: number) {
  if (row.status === "behind" && revision !== undefined && row.revision !== undefined) {
    const lag = revision - row.revision;
    return lag + (lag === 1 ? " revision behind" : " revisions behind");
  }
  if (row.degraded) return "Redundant files need attention";
  return statuses[row.status];
}

export function VerificationResult({ report, time, retry, names, deepWarnings = [] }: {
  report: Report; time: number; retry?: (index: number) => void; names?: string[]; deepWarnings?: boolean[];
}) {
  const { results, mode, pending, localBehind } = report;
  const ok = !pending && !localBehind && !results.some(problem) && !deepWarnings.some(Boolean);
  const Icon = ok ? CircleCheck : CircleAlert;
  const multiple = results.length > 1;
  const label = (i: number) => !i ? "Primary" : results.length === 2 ? "Backup" : "Backup " + i;
  return <section aria-label="Verification results" className="rounded-lg bg-background p-3 space-y-3 min-w-0">
    <div role="status" className="space-y-1">
      <h3 className={"flex items-center gap-2 font-medium " + (ok ? "text-emerald-300" : "text-amber-300")}>
        <Icon size={17} aria-hidden className="shrink-0"/>
        {ok ? multiple ? "All backups match" : "Primary verified" : "Needs attention"}
      </h3>
      <p className="hint">{titles[mode]} · {new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>
      {ok && multiple && <p className="text-sm">{results.length === 2 ? "Your backup matches the primary" : "All locations have the same history"} through revision {results[0].revision}.</p>}
      {!multiple && <p className="hint">No additional backups configured.</p>}
      {!!pending && <p className="hint">{pending} local {pending === 1 ? "change is" : "changes are"} waiting for sync.</p>}
      {localBehind && <p className="hint">The primary has newer changes. Sync this browser first.</p>}
    </div>
    {results.map((row, i) => {
      const unresolved = deepWarnings[i] && !problem(row);
      if (!problem(row) && !unresolved) return null;
      return <div key={i} className="text-sm space-y-1 border-t pt-2">
        <p className="font-medium text-amber-300">{row.provider} · {unresolved ? "Full check needed" : issue(row, results[0].revision)}</p>
        {names?.[i] && <p className="hint break-all">{names[i]}</p>}
        <p className="hint">{unresolved ? "The previous full read failed. Run deep verification again." :
          row.degraded ? "The history was readable, but some files need repair. Check Sync before making changes." : advice[row.status]}</p>
        {retry && i > 0 && row.status === "behind" && !row.degraded &&
          <Button size="sm" variant="secondary" className="w-full" onClick={() => retry(i)}>Back up now</Button>}
      </div>;
    })}
    <div className="overflow-x-auto">
      <table aria-label="Vault contents by location" className="w-full text-[13px] tabular-nums text-right">
        <thead><tr>
          <th scope="col" className="text-left font-normal text-muted-foreground">Location</th>
          {results.map((r, i) => <th key={i} scope="col" aria-label={r.provider + " " + label(i)} className="pl-2 pb-1 font-medium align-bottom">
            {r.provider === "Google Drive" ? "Drive" : r.provider}
            <span className="block font-normal text-xs text-muted-foreground whitespace-nowrap">{label(i)}</span>
          </th>)}
        </tr></thead>
        <tbody>{["Revision", ...categories].map((name, index) => <tr className="border-t" key={name}>
          <th scope="row" className="text-left py-1.5 font-normal">{name}</th>
          {results.map((r, i) => {
            const value = (row: Result) => index ? row.counts?.[categories[index - 1]] : row.revision;
            return <td key={i} className={value(r) !== value(results[0]) ? "text-amber-300" : ""}>{value(r) ?? "—"}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {results.some(row => !row.counts) && <p className="hint">A dash means the count could not be verified.</p>}
    {mode === "quick" && <p className="hint">A quick check can miss a deleted file. Run deep verification to check every file.</p>}
  </section>;
}
