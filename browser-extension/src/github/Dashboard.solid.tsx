/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show } from "solid-js";
import { createActor } from "xstate";
import browser from "webextension-polyfill";
import { Header } from "@/components/header.solid";
import { Icon } from "@/components/controls.solid";
import { createWorkflow } from "@/components/solidActor";
import { createField, createSelection, createSessionGuard } from "@/components/solidStore";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { primaryMachine, syncScheduleMachine } from "@/machines/primary.machine";
import { permission, supported, type IconMode } from "@/side_panel/iconAccess";
import { AutomaticPasskeys, PanelPages } from "@/side_panel/pages.solid";
import { createNavigation, createVaultKeys } from "@/side_panel/panelState";
import { CloudSetup } from "@/storage/CloudSetup.solid";
import { replicate } from "@/storage/replicate";
import { providerName } from "@/storage/types";
import { currentReport, lastCheck, problem, type VerificationState } from "@/storage/verification";
import type { Keys } from "@/sync/browserSync";
import { siteIcons } from "@/utils/cloudItems";
import type { Cred } from "@/utils/credentials";
import { backupHealthField, iconModeField } from "@/utils/localVault";
import { readPending } from "@/utils/loginIndex";
import { download } from "@/utils/utility";
import { failure } from "./api";
import { CloudSync } from "./CloudSync.solid";
import { verifyLocal, verifiedReceipt, createReceipt, type Conflict } from "./history";
import { changeAccess, primaryField, syncPrimary, type Primary } from "./storage";

const summary = (rows: Cred[]) => ({
  count: rows.length, icons: siteIcons(rows),
  removed: new Set(rows.flatMap(row => row.type === 5 && row.isDeleted ? [row.id] : [])),
});

function createIconAccess() {
  const mode = createField<IconMode>(iconModeField, "manual");
  createEffect(mode.value, current => {
    if (!supported || current !== "automatic") return;
    let active = true;
    const disable = () => {
      if (active) void mode.save(value => value === "automatic" ? "manual" : value);
    };
    const removed = (grant: { permissions?: readonly string[] }) => {
      if (grant.permissions?.includes("favicon")) disable();
    };
    browser.permissions.onRemoved.addListener(removed);
    void chrome.permissions.contains(permission).then(granted => { if (!granted) disable(); }, disable);
    return () => { active = false; browser.permissions.onRemoved.removeListener(removed); };
  });
  return () => mode.ready() ? mode.value() : "hidden";
}

export function CloudDashboard(props: { logout: () => void }) {
  const config = createField<Primary | null>(primaryField, null);
  const rows = createSelection(PENDING_CREDS, [] as Cred[], summary);
  const vault = createVaultKeys();
  // A provider switch must dispose the previous review, timers and replicas.
  // Updating the checkpoint in the same repository keeps the session alive.
  const identity = createMemo(() => {
    const primary = config.value();
    if (!primary || !rows.ready() || !vault.keys()) return null;
    return JSON.stringify([primary.vault, primary.repo.id, primary.repo.branch]);
  });
  const failed = () => config.error() || rows.error() || vault.error() || (config.ready() && !config.value());
  return <Show keyed when={identity()} fallback={failed()
    ? <p role="alert" class="page">Cannot open the vault. Check your local backup and reopen the panel.</p>
    : <p role="status" class="page">Opening vault…</p>}>
    {id => id && <PrimaryVault config={config.value()!} rows={rows.value()!} keys={vault.keys()!} logout={props.logout}/>}
  </Show>;
}

type Props = { config: Primary; rows: ReturnType<typeof summary>; keys: Keys; logout: () => void };

function PrimaryVault(props: Props) {
  const active = createSessionGuard();
  const { view, navigate } = createNavigation();
  const health = createField<VerificationState>(backupHealthField, {});
  const iconMode = createIconAccess();
  const [interrupted, setInterrupted] = createSignal(0);
  const [error, setError] = createSignal("");
  const [checked, setChecked] = createSignal(0);
  const [review, setReview] = createSignal<{ conflicts: Conflict[]; version: string } | null>(null);
  const primary = createActor(primaryMachine);
  const { state, transition } = createWorkflow(primary);
  const moving = () => state().matches("moving");
  const busy = () => state().matches("syncing") || state().matches("disconnecting");
  const connected = createMemo(() => !!props.config.token && !moving());
  const needsUpgrade = () => !props.config.point.verified;
  const pending = createMemo(() => props.rows.count - (props.config.compact?.count ?? props.config.point.count));
  const batches = new Set<() => void>();
  onCleanup(() => {
    for (const stop of batches) stop();
    batches.clear();
  });

  async function sync(resolve = false) {
    const current = review();
    if (!active() || !connected() || (resolve && !current)) return;
    const { choices } = primary.getSnapshot().context;
    if (!transition({ type: resolve ? "RESOLVE" : "SYNC" })) return;
    const choice = resolve && current ? {
      version: current.version,
      keep: Object.fromEntries(current.conflicts.map((row, i) => [row.id, choices[i]])),
    } : undefined;
    const keys = props.keys;
    try {
      const result = await syncPrimary(keys, active, choice, (ids, hasBackups) => {
        if (!hasBackups || !active()) return;
        const stop = replicate(keys, ids, interrupted => {
          batches.delete(stop);
          if (active()) setInterrupted(interrupted ? Date.now() : 0);
        });
        batches.add(stop);
      });
      if (!active() || !transition(result ? { type: "CONFLICT", count: result.conflicts.length } : { type: "SYNCED" })) return;
      setError("");
      setReview(result);
      if (!result) setChecked(Date.now());
    } catch (reason) {
      if (active() && transition({ type: "FAILED" })) setError(failure(reason));
    }
  }

  const clock = createActor(syncScheduleMachine);
  onSettled(() => {
    clock.start();
    return () => clock.stop();
  });
  const scheduled = createMemo(() => connected() && !review());
  createEffect(scheduled, enabled => {
    if (!enabled) return;
    const wake = () => clock.send({ type: "WAKE" });
    const poll = clock.on("poll", () => { if (!document.hidden) void sync(); });
    const flush = clock.on("flush", () => void sync());
    clock.send({ type: "START" });
    void sync();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clock.send({ type: "STOP" });
      poll.unsubscribe();
      flush.unsubscribe();
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  });
  // Same-count edits replace the summary object and restart the debounce.
  createEffect(() => [scheduled(), props.rows, pending()] as const, ([enabled, , count]) => {
    if (enabled) clock.send({ type: count > 0 ? "EDIT" : "CLEAN" });
  });

  const last = createMemo(() => currentReport(health.value(), props.config, pending()));
  const flagged = createMemo(() => new Set(props.config.backups?.filter((copy, i) =>
    problem(last()?.report.results[i + 1]) || lastCheck(health.value(), props.config, copy.repo)?.needsDeep)
    .map(copy => copy.repo.branch)));
  const behind = createMemo(() => (props.config.backups ?? []).filter(copy =>
    flagged().has(copy.repo.branch) || copy.error || copy.point.digest !== props.config.point.digest));
  const repo = () => props.config.repo;
  const provider = () => providerName(repo().destination);
  const name = () => repo().destination ? repo().name : repo().owner + "/" + repo().name;
  const status = () => !connected() ? "Disconnected" : busy() ? (needsUpgrade() ? "Updating GitHub storage…" : "Syncing…") :
    review() ? "Needs review" : error() ? "Sync paused" : needsUpgrade() ? "Waiting to sync" :
    pending() ? "Saved locally" : "Verified on " + provider();
  const healthMessage = () => health.error() ? "Could not read verification settings." :
    props.config.backups?.length && interrupted() > (last()?.time ?? 0)
      ? "Automatic verification was interrupted. Retry after sync." : "";

  async function saveReceipt() {
    if (!active() || !primary.getSnapshot().matches("ready")) return;
    const { config, keys } = props;
    try {
      const rows = await readPending();
      if (config.compact && rows.length !== config.compact.count) throw new Error("Sync before saving a checkpoint.");
      await verifyLocal(config.point, rows, config.compact);
      const receipt = config.compact ? await verifiedReceipt(config.repo, keys, config.point)
        : await createReceipt(config.repo, keys, rows, config.point);
      if (active()) download(receipt, "keyvault-checkpoint-" + config.point.count + ".json");
    } catch (cause) { if (active()) setError(failure(cause)); }
  }

  async function disconnect() {
    if (!active() || !transition({ type: "DISCONNECT" })) return;
    try {
      await changeAccess(null, active);
      if (!active()) return;
      transition({ type: "DISCONNECTED" });
      setReview(null);
      setError("");
    } catch (reason) {
      if (active() && transition({ type: "FAILED" })) setError(failure(reason));
    }
  }

  return <Show when={!moving()} fallback={<CloudSetup moving cancel={() => {
    transition({ type: "RETURN" });
    setChecked(0);
    setError("");
  }}/>}>
    <Header github view={view()} setView={navigate}/>
    <AutomaticPasskeys/>
    <Show when={view() === "Sync"} fallback={<button class="flex items-center px-4 pt-3 gap-2 text-xs text-muted-foreground hover:text-violet-200"
      onClick={() => navigate("Sync")}>
      <Icon name={repo().destination ? "cloud" : "github"} size={14}/> {provider()} · <span class={error() || review() || needsUpgrade() || !connected() ? "text-amber-300" : ""}>{status()}</span>
      {behind().length > 0 && <span class="text-amber-300">· {flagged().size || behind().some(copy => copy.error) ? "Check backups" : "Backup pending"}</span>}
    </button>}>
      <CloudSync config={props.config} keys={props.keys} health={health.value()} saveHealth={health.save} healthReady={health.ready()}
        flagged={flagged()} provider={provider()} name={name()} checked={checked()} status={status()} pending={pending()} state={state()}
        busy={busy()} connected={connected()} needsUpgrade={needsUpgrade()} error={error()} review={review()}
        sync={sync} transition={transition} saveReceipt={saveReceipt} disconnect={disconnect}
        healthMessage={healthMessage()} clearError={() => setError("")}/>
    </Show>
    <PanelPages view={view()} navigate={navigate} keys={props.keys} logout={props.logout}
      github={{ repo: name(), pending: pending(), status: status(), provider: provider() }}
      blocked={!!review()?.conflicts.some(c => c.local.type === 3 || c.remote.type === 3)}
      icons={iconMode() !== "hidden" ? { icons: props.rows.icons, removed: props.rows.removed, auto: iconMode() === "automatic" } : undefined}/>
  </Show>;
}
