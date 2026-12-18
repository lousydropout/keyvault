import { useWorkflow } from "../hooks/useWorkflow";
import { verificationMachine } from "../machines/backups.machine";
import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { checks, titles, type Check } from "../../../shared/backupHealth";
import { SettingsGroup } from "../components/SettingsGroup";
import { SyncStatus } from "../components/SyncStatus";
import { VerificationResult } from "../components/VerificationResult";
import { Button } from "../components/ui/button";
import { backUp, type Primary } from "../github/storage";
import type { StorageSetter } from "../hooks/useBrowserStore";
import type { Keys } from "../sync/browserSync";
import { sessionExpired, sessionId } from "../utils/localVault";
import { StorageError } from "./types";
import { currentReport, lastCheck, locations, problem, runVerification, type Schedule, type VerificationState } from "./verification";

const select = "rounded-lg border border-input bg-background p-2 w-full text-sm";
const help = {
  quick: "Check for missing changes without downloading every file.",
  deep: "Read every encrypted file to check for missing or damaged data. Storage reads may cost money.",
  recovery: "Try restoring from your two export files in memory. This leaves your vault and backups unchanged.",
};
type Props = {
  config: Primary; keys: Keys; pending: number; ready: boolean; canUpdate: boolean;
  state: VerificationState; save: StorageSetter<VerificationState>; error: string;
};

export function BackupChecks(props: Props) {
  const { config, state, pending, error } = props;
  const last = currentReport(state, config, pending);
  const warning = !!error || locations(config).some(({ repo }) => lastCheck(state, config, repo)?.needsDeep) ||
    (last && (last.report.results.some(problem) || pending > 0 || last.report.localBehind));
  return <SettingsGroup title="Verify backups" icon={ClipboardCheck} detail={
    <SyncStatus tone={warning ? "warning" : last ? "active" : "off"}>
      {warning ? "Needs attention" : last ? (last.report.results.length > 1 ? "All backups match" : "Primary verified") :
        "Check contents or rehearse recovery"}
    </SyncStatus>}>
    <CheckForm {...props}/>
  </SettingsGroup>;
}

function CheckForm({ config, keys, pending, ready, canUpdate, state, save, error }: Props) {
  const [flow, transition] = useWorkflow(verificationMachine);
  const mode = flow.context.mode;
  const busy = flow.matches("copying") ? "Updating backup…" : flow.matches("checking") ? "Verifying vault history…" : "";
  const [message, setMessage] = useState("");
  const key = useRef<HTMLInputElement>(null);
  const connections = useRef<HTMLInputElement>(null);
  const attempt = useRef<symbol>();
  useLayoutEffect(() => () => { attempt.current = undefined; }, []);
  const last = currentReport(state, config, pending);
  const targets = locations(config);
  const warnings = targets.map(({ repo }) => !!lastCheck(state, config, repo)?.needsDeep);
  const names = targets.map(({ repo }) => repo.destination?.kind === "drive" ? repo.destination.account :
    repo.destination ? repo.name : repo.owner + "/" + repo.name);

  async function run(copy?: number) {
    if (attempt.current) return;
    setMessage("");
    const original = key.current?.files?.[0], exported = connections.current?.files?.[0];
    if (!transition(copy ? { type: "UPDATE" } : { type: "RUN", files: !!original && !!exported })) {
      setMessage("Select the vault key and encrypted sync connections files.");
      return;
    }
    const id = attempt.current = Symbol();
    const session = sessionId();
    const active = () => attempt.current === id && session === sessionId() && !sessionExpired();
    try {
      if (copy) {
        await backUp(keys, { kind: "manual", id: targets[copy].repo.branch }, active);
        if (!active() || !transition({ type: "COPIED" })) return;
      }
      await runVerification(copy ? "deep" : mode, keys, active,
        !copy && original && exported ? { key: original, connections: exported } : undefined);
      if (active()) transition({ type: "DONE" });
    } catch (reason) {
      if (active()) transition({ type: "FAILED" });
      if (active()) setMessage(reason instanceof StorageError ? reason.message :
        mode === "recovery" && !copy ? "Check your vault key and export all current sync connections, then retry." :
        "Could not complete the check. Finish syncing and retry.");
    } finally {
      if (attempt.current === id) {
        if (key.current) key.current.value = "";
        if (connections.current) connections.current.value = "";
        attempt.current = undefined;
      }
    }
  }

  return <>
    <label className="field">Check type
      <select className={select} value={mode} disabled={!!busy} onChange={e => {
        transition({ type: "MODE", mode: e.target.value as Check }); setMessage("");
      }}>
        {checks.map(c => <option key={c} value={c}>{titles[c]}</option>)}
      </select>
    </label>
    <p className="hint">{help[mode]}</p>
    {mode === "recovery" && <>
      <label className="field">Vault key file<input type="file" disabled={!!busy} className="w-full text-xs" ref={key} accept=".json,application/json"/></label>
      <label className="field">Encrypted sync connections<input type="file" disabled={!!busy} className="w-full text-xs" ref={connections} accept=".json,application/json"/></label>
      <p className="hint">Find your key under Settings → Vault backup and export your sync connections under Import and export.</p>
    </>}
    <Button className="w-full" disabled={!!busy || !ready} onClick={() => run()}>
      {busy || "Run " + titles[mode].toLowerCase()}
    </Button>
    {!ready && <p className="hint">Wait for sync to finish or reconnect your primary.</p>}
    {(message || error) && <p role="alert">{message || error}</p>}
    {last && !busy && !message && !error && <VerificationResult {...last} names={names} deepWarnings={warnings}
      retry={canUpdate && !last.report.localBehind ? i => run(i) : undefined}/>}
    <label className="field">Scheduled deep verification
      <select value={state.schedule ?? "off"} disabled={!!busy} className={select} onChange={e => {
        const schedule = e.target.value as Schedule;
        void save(previous => ({ ...previous, schedule })).catch(() => setMessage("Could not save the schedule."));
      }}>
        <option value="off">Off</option><option value="daily">Daily</option>
        <option value="weekly">Weekly</option><option value="monthly">Every 30 days</option>
      </select>
    </label>
    <p className="hint">With backups enabled, Keyvault checks them after sync while the panel is open and unlocked. When a deep check is due, it replaces the quick check. Storage reads may cost money.</p>
    <details className="hint space-y-2">
      <summary className="text-action cursor-pointer">Last verified by location</summary>
      {targets.map(({ repo, checked }, i) => {
        const stamp = lastCheck(state, config, repo);
        return <div key={i} className="border-t pt-2">
          <p className="break-all font-medium text-foreground">{i ? "Backup" : "Primary"} · {names[i]}</p>
          <p>Last verified · {new Date(Math.max(checked, stamp?.verified ?? 0)).toLocaleString()}</p>
          <p>Full read · {stamp?.deep ? new Date(stamp.deep).toLocaleString() : "Never"}</p>
          {stamp?.recovery && <p>Recovery rehearsal · {new Date(stamp.recovery).toLocaleString()}</p>}
          {stamp?.needsDeep && <p className="text-amber-300">Run deep verification again.</p>}
        </div>;
      })}
    </details>
  </>;
}
