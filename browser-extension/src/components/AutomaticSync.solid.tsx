/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { createActor } from "xstate";
import { cacheSyncMachine } from "../machines/wallet.machine";
import { syncBrowser, type Connection, type Keys } from "../sync/browserSync";
import type { Encrypted } from "../utils/encryption";
import { Button, Icon } from "./controls.solid";
import { mountSolid } from "./mountSolid";
import { SettingsGroup } from "./SettingsGroup.solid";
import { createWorkflow } from "./solidActor";
import { createSessionGuard } from "./solidStore";
import { SyncSetup } from "./SyncSetup.solid";
import { SyncStatus } from "./SyncStatus.solid";

type Props = {
  keys: Keys; wallet: string; chainId: number | null; history: Encrypted[]; pending: { count: number } | undefined;
  connection: Connection | null; visible: boolean; refresh: () => Promise<void>;
  report: (blocked: boolean) => void;
  save: (connection: Connection | null) => Promise<void>;
};

type Result = Awaited<ReturnType<typeof syncBrowser>>;
type Choice = Parameters<typeof syncBrowser>[6];

function createScheduler(props: Props) {
  const active = createSessionGuard();
  const [lastCheck, setLastCheck] = createSignal("");
  const [error, setError] = createSignal("");
  const [result, setResult] = createSignal<Result>();
  const actor = createActor(cacheSyncMachine);
  const { state, transition } = createWorkflow(actor);
  const busy = () => state().matches("syncing") || state().matches("queued");
  let trigger: (choice?: Choice) => void = () => {};

  // The React host sends whole props. Keep unrelated renders, including tab
  // changes, from resetting the timer or interrupting an in-flight exchange.
  const keys = createMemo(() => props.keys);
  const wallet = createMemo(() => props.wallet);
  const chainId = createMemo(() => props.chainId);
  const history = createMemo(() => props.history);
  const connection = createMemo(() => props.connection);
  const refresh = createMemo(() => props.refresh);
  const report = createMemo(() => props.report);
  const pending = createMemo(() => props.pending);

  createEffect(() => [keys(), wallet(), chainId(), history(), connection(), refresh(), report()] as const,
    ([keys, wallet, chainId, history, connection, refresh, report]) => {
      setResult(undefined);
      setError("");
      setLastCheck("");
      report(!!connection);
      if (!connection) return;
      let alive = true;
      const current = () => alive && active();
      transition({ type: "START" });
      const run = async (choice?: Choice) => {
        if (!current() || !transition({ type: choice ? "RESOLVE" : "RUN" })) return;
        if (actor.getSnapshot().matches("queued")) return;
        try {
          const next = await syncBrowser(keys, connection, wallet, chainId, history, current, choice);
          if (!current()) return;
          setResult(next);
          if (!next.offline) setLastCheck(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
          report(next.conflicts.length > 0);
          setError("");
          if (next.count !== undefined && next.count > history.length) void refresh();
        } catch {
          if (current()) { setError("Sync paused. Check your vault, wallet and server settings."); report(true); }
        } finally {
          if (current()) {
            const again = actor.getSnapshot().matches("queued");
            transition({ type: "FINISH" });
            if (again) void run();
          }
        }
      };
      trigger = run;
      void refresh();
      const initial = window.setTimeout(run, 300);
      const poll = () => { if (current()) { void refresh(); void run(); } };
      const interval = window.setInterval(poll, 60000);
      const wake = () => { if (!document.hidden) poll(); };
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
      return () => {
        alive = false;
        transition({ type: "STOP" });
        trigger = () => {};
        window.clearTimeout(initial);
        window.clearInterval(interval);
        window.removeEventListener("online", wake);
        document.removeEventListener("visibilitychange", wake);
      };
    });

  let priorPending = props.pending;
  createEffect(() => [pending(), connection()] as const, ([pending, connection]) => {
    const changed = pending !== priorPending;
    priorPending = pending;
    if (!connection || !changed) return;
    const timer = window.setTimeout(() => trigger(), 800);
    return () => window.clearTimeout(timer);
  });
  return { result, lastCheck, error, busy, run: (choice?: Choice) => trigger(choice) };
}

function AutomaticSync(props: Props) {
  const sync = createScheduler(props);
  const conflict = () => !!sync.result()?.conflicts.length;
  const attention = () => !!sync.error() || conflict() || sync.result()?.offline;
  const status = () => !props.connection ? "Off" : sync.error() ? "Paused" : conflict() ? "Needs review" :
    sync.result()?.offline ? "Retrying" : sync.busy() || !sync.result() ? "Checking" : "On";

  return <Show when={props.visible} fallback={props.connection && attention() &&
    <p role="status" class="mx-4 text-amber-200">Check Sync for {conflict() ? "conflicting edits" : "a server issue"}.</p>}>
    <div class="mx-4">
      <SettingsGroup title="Automatic sync" icon="cloud"
        detail={<SyncStatus tone={!props.connection ? "off" : attention() ? "warning" : sync.busy() || !sync.result() ? "working" : "active"}>
          <span role="status">{status()}</span>{props.connection && " · Sync server"}
        </SyncStatus>}>
        <Show keyed when={props.connection} fallback={<Disconnected {...props} />}>
          {connection => <Connected endpoint={connection.endpoint} sync={sync} save={props.save} refresh={props.refresh} />}
        </Show>
        <details class="hint space-y-2">
          <summary class="text-action">How do I connect a second browser?</summary>
          <p>Load the same extension folder in a second profile. Use the same wallet address, import the first vault’s backup and connect to the same server URL. For a local test, use two profiles on this computer and keep the server running.</p>
        </details>
      </SettingsGroup>
    </div>
  </Show>;
}

function Disconnected(props: Props) {
  const [setup, setSetup] = createSignal(false);
  return <Show when={setup()} fallback={<>
    <p class="hint">See pending edits in another browser before you publish them. Both browsers need the same vault and a sync server.</p>
    <p class="hint">Leave this off to keep using local storage and manual uploads. No new edits go to a sync server or Turso.</p>
    <Button variant="secondary" class="w-full" onClick={() => setSetup(true)}>
      Set up automatic sync <Icon name="right" size={15} />
    </Button>
  </>}>
    <SyncSetup keys={props.keys} wallet={props.wallet} save={props.save} cancel={() => setSetup(false)} />
  </Show>;
}

function Connected(props: Pick<Props, "save" | "refresh"> & { endpoint: string; sync: ReturnType<typeof createScheduler> }) {
  const { result, busy, lastCheck, error, run } = props.sync;
  const [shown, setShown] = createSignal("");
  const [saveError, setSaveError] = createSignal("");

  async function turnOff() {
    try { await props.save(null); setSaveError(""); }
    catch { setSaveError("Could not turn off sync. Check browser storage and try again."); }
  }

  return <>
    <div class="bg-background p-3 rounded-lg space-y-1">
      <p class="text-xs text-muted-foreground">Sync server</p>
      <p class="font-mono text-[13px] text-violet-200 break-all">{props.endpoint}</p>
      {lastCheck() && <p class="hint">Last successful check at {lastCheck()}</p>}
    </div>
    <p class="hint">While this panel is open and unlocked, Keyvault syncs encrypted changes after edits and every minute. GitHub pushes and wallet transactions stay manual.</p>
    {result()?.offline && <p role="status" class="text-amber-200">Server unavailable or access denied. Your edits stay local until the next successful sync.</p>}
    {error() && <p role="alert">{error()}</p>}
    <For each={result()?.conflicts}>{conflict => <div class="space-y-2">
      <p>Conflicting edits. Choose the version to keep. Both revisions stay in history.</p>
      <For each={conflict.choices}>{(cred, index) => {
        const id = () => conflict.heads[index()];
        return <div class="break-all rounded bg-background p-2">
          <p>{new Date(cred.timestamp).toLocaleString()}</p>
          <p>{cred.type === 0 ? cred.url + (cred.isDeleted ? " · Deleted" : " · " + cred.username) : "Credential " + cred.id}</p>
          <button class="mr-3 underline" onClick={() => setShown(shown() === id() ? "" : id())}>{shown() === id() ? "Hide" : "Reveal details"}</button>
          {shown() === id() && <pre class="whitespace-pre-wrap">{JSON.stringify(cred, (field, value) => field === "secret" || field === "privateKey" ? "••••••" : value, 2)}</pre>}
          <Button size="sm" disabled={busy()} onClick={() => { setShown(""); run({ conflict, index: index() }); }}>Keep this version</Button>
        </div>;
      }}</For>
    </div>}</For>
    <div class="flex gap-2">
      <Button class="flex-1" disabled={busy()} onClick={() => { run(); void props.refresh(); }}>
        <Icon name="refresh" size={15} />{busy() ? "Checking…" : "Sync now"}
      </Button>
      <Button variant="outline" onClick={turnOff}>Turn off</Button>
    </div>
    {saveError() && <p role="alert">{saveError()}</p>}
    <p class="hint">Turning off stops future checks in this profile. Copies already sent stay on the server.</p>
  </>;
}

export const mountAutomaticSync = mountSolid<Props>(props => <AutomaticSync {...props()} />);
