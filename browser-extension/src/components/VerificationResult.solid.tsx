/** @jsxImportSource @solidjs/web */
import { createUniqueId } from "solid-js";
import { locationLabel } from "../storage/types";
import { categories, statuses, titles, type Report, type Result } from "../../../shared/backupHealth";
import { problem } from "../storage/verification";
import { Button, Icon } from "./controls.solid";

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

export type Props = {
  report: Report; time: number; retry?: (index: number) => void; names?: string[]; deepWarnings?: boolean[];
};

export function verificationSummary({ report, deepWarnings = [] }: Props) {
  const { results, pending, localBehind } = report;
  const ok = !pending && !localBehind && !results.some(problem) && !deepWarnings.some(Boolean);
  return { ok, title: ok ? results.length > 1 ? "All backups match" : "Primary verified" : "Needs attention" };
}

export function VerificationResult(snapshot: Props) {
  const { report, time, retry, names, deepWarnings = [] } = snapshot;
  const { ok, title } = verificationSummary(snapshot);
  const { results, mode, pending, localBehind } = report;
  const multiple = results.length > 1;
  const label = (i: number) => locationLabel(i, results.length - 1);
  const prefix = createUniqueId();
  return <section aria-label="Verification results" class="rounded-lg bg-background p-3 space-y-3 min-w-0">
    <div class="space-y-1">
      <h3 class={"flex items-center gap-2 font-medium " + (ok ? "text-emerald-300" : "text-amber-300")}>
        <Icon name={ok ? "check" : "error"} size={17} class="shrink-0"/>
        {title}
      </h3>
      <p class="hint">{titles[mode]} · {new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>
      {ok && multiple && <p class="text-sm">{results.length === 2 ? "Your backup matches the primary" : "All locations have the same history"} through revision {results[0].revision}.</p>}
      {!multiple && <p class="hint">No additional backups configured.</p>}
      {!!pending && <p class="hint">{pending} local {pending === 1 ? "change is" : "changes are"} waiting for sync.</p>}
      {localBehind && <p class="hint">The primary has newer changes. Sync this browser first.</p>}
    </div>
    {results.map((row, i) => {
      const unresolved = deepWarnings[i] && !problem(row);
      if (!problem(row) && !unresolved) return null;
      const id = prefix + "-" + i;
      return <div class="text-sm space-y-1 border-t pt-2">
        <p id={id} class="font-medium text-amber-300">{row.provider}{results.length > 2 ? " " + label(i) : ""} · {unresolved ? "Full check needed" : issue(row, results[0].revision)}</p>
        {names?.[i] && <p id={id + "-destination"} class="hint break-all">{names[i]}</p>}
        <p class="hint">{unresolved ? "The previous full read failed. Run deep verification again." :
          row.degraded ? "The history was readable, but some files need repair. Check Sync before making changes." : advice[row.status]}</p>
        {retry && i > 0 && row.status === "behind" && !row.degraded &&
          <Button aria-describedby={names?.[i] ? id + " " + id + "-destination" : id}
            size="sm" variant="secondary" class="w-full" onClick={() => retry(i)}>Back up now</Button>}
      </div>;
    })}
    <div class="backup-comparison overflow-x-auto">
      <table style={{ "--locations": String(results.length) }} aria-label="Vault contents by location" class="w-full text-[13px] tabular-nums text-right">
        <thead><tr>
          <th scope="col" class="text-left font-normal text-muted-foreground">Location</th>
          {results.map((r, i) => <th scope="col" aria-label={r.provider + " " + label(i)} class="pl-2 pb-1 font-medium align-bottom">
            {r.provider === "Google Drive" ? "Drive" : r.provider}
            <span class="block font-normal text-xs text-muted-foreground whitespace-nowrap">{label(i)}</span>
          </th>)}
        </tr></thead>
        <tbody>{["Revision", ...categories].map((name, index) => <tr class="border-t">
          <th scope="row" class="text-left py-1.5 font-normal">{name}</th>
          {results.map((r) => {
            const value = (row: Result) => index ? row.counts?.[categories[index - 1]] : row.revision;
            return <td class={value(r) !== value(results[0]) ? "text-amber-300" : ""}>{value(r) ?? "—"}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {results.some(row => !row.counts) && <p class="hint">A dash means the count could not be verified.</p>}
    {mode === "quick" && <p class="hint">A quick check can miss a deleted file. Run deep verification to check every file.</p>}
  </section>;
}
