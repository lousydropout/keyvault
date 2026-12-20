/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, onCleanup, Show } from "solid-js";
import { createActor } from "xstate";
import { createWorkflow } from "../components/solidActor";
import { verificationMachine } from "../machines/backups.machine";
import { checks, titles, type Check } from "../../../shared/backupHealth";
import { SettingsGroup } from "../components/SettingsGroup.solid";
import { SyncStatus } from "../components/SyncStatus.solid";
import { verificationSummary, VerificationResult, type Props as ResultProps } from "../components/VerificationResult.solid";
import { Button } from "../components/controls.solid";
import { backUp, type Primary } from "../github/storage";
import type { StorageSetter } from "../hooks/useBrowserStore";
import type { Keys } from "../sync/browserSync";
import { sessionExpired, sessionId } from "../utils/localVault";
import { locationLabel, StorageError } from "./types";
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
  const last = createMemo(() => currentReport(props.state, props.config, props.pending));
  const warning = () => !!props.error || locations(props.config).some(({ repo }) =>
    lastCheck(props.state, props.config, repo)?.needsDeep) || last()?.report.results.some(problem) ||
    (last() && (props.pending > 0 || last()?.report.localBehind));
  return <SettingsGroup title="Verify backups" icon="clipboard" detail={
    <SyncStatus tone={warning() ? "warning" : last() ? "active" : "off"}>
      {warning() ? "Needs attention" : last() ? (last()!.report.results.length > 1 ? "All backups match" : "Primary verified") :
        "Check contents or rehearse recovery"}
    </SyncStatus>}>
    <CheckForm {...props}/>
  </SettingsGroup>;
}

function CheckForm(props: Props) {
  const { state: flow, transition } = createWorkflow(createActor(verificationMachine));
  const mode = () => flow().context.mode;
  const busy = () => flow().matches("copying") ? "Updating backup…" : flow().matches("checking") ? "Verifying vault history…" : "";
  const [message, setMessage] = createSignal("");
  let key: HTMLInputElement | undefined;
  let connections: HTMLInputElement | undefined;
  let attempt: symbol | undefined;
  function clearFiles() {
    if (key) key.value = "";
    if (connections) connections.value = "";
  }
  function releaseFiles() {
    clearFiles();
    key = connections = undefined;
  }
  onCleanup(() => { attempt = undefined; releaseFiles(); });
  const targets = createMemo(() => locations(props.config));
  const names = createMemo(() => targets().map(({ repo }) => repo.destination?.kind === "drive" ? repo.destination.account :
    repo.destination ? repo.name : repo.owner + "/" + repo.name));
  const result = createMemo<ResultProps | undefined>(() => {
    if (busy() || message() || props.error) return;
    const last = currentReport(props.state, props.config, props.pending);
    if (!last) return;
    return { ...last, names: names(),
      deepWarnings: targets().map(({ repo }) => !!lastCheck(props.state, props.config, repo)?.needsDeep),
      retry: props.canUpdate && !last.report.localBehind ? index => run(index) : undefined };
  });

  // Keep the live region mounted while the keyed report is replaced. Renaming
  // the focused button can interrupt the screen reader's completion message.
  const announcement = createMemo(() => {
    const snapshot = result();
    return snapshot ? titles[snapshot.report.mode] + ". " + verificationSummary(snapshot).title : busy();
  });

  async function run(copy?: number) {
    if (attempt || !props.ready || (copy && !props.canUpdate)) return;
    setMessage("");
    const { keys } = props;
    const selected = mode();
    const rehearse = !copy && selected === "recovery";
    const original = rehearse && key?.files?.[0], exported = rehearse && connections?.files?.[0];
    if (!transition(copy ? { type: "UPDATE" } : { type: "RUN", files: !!original && !!exported })) {
      setMessage("Select the vault key and encrypted sync connections files.");
      return;
    }
    const id = attempt = Symbol();
    const session = sessionId();
    const active = () => attempt === id && session === sessionId() && !sessionExpired();
    try {
      if (copy) {
        await backUp(keys, { kind: "manual", id: targets()[copy].repo.branch }, active);
        if (!active() || !transition({ type: "COPIED" })) return;
      }
      await runVerification(copy ? "deep" : selected, keys, active,
        original && exported ? { key: original, connections: exported } : undefined);
      if (active()) transition({ type: "DONE" });
    } catch (reason) {
      if (active()) transition({ type: "FAILED" });
      if (active()) setMessage(reason instanceof StorageError ? reason.message :
        selected === "recovery" && !copy ? "Check your vault key and export all current sync connections, then retry." :
        "Could not complete the check. Finish syncing and retry.");
    } finally {
      if (attempt === id) {
        clearFiles();
        attempt = undefined;
      }
    }
  }

  return <>
    <label class="field">Check type
      <select class={select} value={mode()} disabled={!!busy()} onChange={e => {
        const next = e.currentTarget.value as Check;
        if (next !== mode() && transition({ type: "MODE", mode: next })) {
          releaseFiles();
          setMessage("");
        }
      }}>
        {checks.map(c => <option value={c}>{titles[c]}</option>)}
      </select>
    </label>
    <p class="hint">{help[mode()]}</p>
    {mode() === "recovery" && <>
      <label class="field">Vault key file<input type="file" disabled={!!busy()} class="w-full text-xs" ref={node => { key = node; }} accept=".json,application/json"/></label>
      <label class="field">Encrypted sync connections<input type="file" disabled={!!busy()} class="w-full text-xs" ref={node => { connections = node; }} accept=".json,application/json"/></label>
      <p class="hint">Find your key under Settings → Vault backup and export your sync connections under Import and export.</p>
    </>}
    <Button class="w-full" disabled={!!busy() || !props.ready} onClick={() => run()}>
      {"Run " + titles[mode()].toLowerCase()}
    </Button>
    {!props.ready && <p class="hint">Wait for sync to finish or reconnect your primary.</p>}
    {(message() || props.error) && <p role="alert">{message() || props.error}</p>}
    <div class={busy() ? "hint" : "sr-only"} role="status" aria-atomic="true">{announcement()}</div>
    <Show keyed when={result()}>{snapshot => <VerificationResult {...snapshot}/>}</Show>
    <label class="field">Scheduled deep verification
      <select value={props.state.schedule ?? "off"} disabled={!!busy()} class={select} onChange={e => {
        const schedule = e.currentTarget.value as Schedule;
        void props.save(previous => ({ ...previous, schedule })).catch(() => setMessage("Could not save the schedule."));
      }}>
        <option value="off">Off</option><option value="daily">Daily</option>
        <option value="weekly">Weekly</option><option value="monthly">Every 30 days</option>
      </select>
    </label>
    <p class="hint">With backups enabled, Keyvault checks them after sync while the panel is open and unlocked. When a deep check is due, it replaces the quick check. Storage reads may cost money.</p>
    <details class="hint space-y-2">
      <summary class="text-action cursor-pointer">Last verified by location</summary>
      {targets().map(({ repo, checked }, i) => {
        const stamp = lastCheck(props.state, props.config, repo);
        return <div class="border-t pt-2">
          <p class="break-all font-medium text-foreground">{locationLabel(i, targets().length - 1)} · {names()[i]}</p>
          <p>Last verified · {new Date(Math.max(checked, stamp?.verified ?? 0)).toLocaleString()}</p>
          <p>Full read · {stamp?.deep ? new Date(stamp.deep).toLocaleString() : "Never"}</p>
          {stamp?.recovery && <p>Recovery rehearsal · {new Date(stamp.recovery).toLocaleString()}</p>}
          {stamp?.needsDeep && <p class="text-amber-300">Run deep verification again.</p>}
        </div>;
      })}
    </details>
  </>;
}
