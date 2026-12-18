import { useWorkflow } from "../hooks/useWorkflow";
import { cacheSyncMachine } from "../machines/wallet.machine";
import { SettingsGroup } from "./SettingsGroup";
import { SyncStatus } from "./SyncStatus";
import { useEffect, useRef, useState } from "react";
import { Cloud, RefreshCw, ArrowRight } from "lucide-react";
import { useBrowserStoreLocal } from "../hooks/useBrowserStore";
import type { Encrypted } from "../utils/encryption";
import { cacheField, syncBrowser, type Connection, type Keys } from "../sync/browserSync";
import { SyncSetup } from "./SyncSetup";
import { Button } from "./ui/button";

type Props = {
  keys: Keys; wallet: string; chainId: number | null; history: Encrypted[]; pending: { count: number } | undefined;
  connection: Connection | null; visible: boolean; refresh: () => Promise<void>;
  report: (blocked: boolean) => void;
};

export function AutomaticSync({ keys, wallet, chainId, history, pending, connection, visible, refresh, report }: Props) {
  const [, save] = useBrowserStoreLocal<Connection | null>(cacheField, null);
  const [expanded, setExpanded] = useState(false);
  const [setup, setSetup] = useState(false);
  const [lastCheck, setLastCheck] = useState("");
  const [saveError, setSaveError] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof syncBrowser>>>();
  const [state, transition, actor] = useWorkflow(cacheSyncMachine);
  const busy = state.matches("syncing") || state.matches("queued");
  const trigger = useRef<(choice?: Parameters<typeof syncBrowser>[6]) => void>(() => {});
  const priorPending = useRef(pending);
  const [shown, setShown] = useState("");

  useEffect(() => {
    if (!connection) { report(false); setResult(undefined); setLastCheck(""); setError(""); return; }
    let alive = true;
    transition({ type: "START" });
    const run = async (choice?: Parameters<typeof syncBrowser>[6]) => {
      if (!alive || !transition({ type: choice ? "RESOLVE" : "RUN" })) return;
      if (actor.getSnapshot().matches("queued")) return;
      try {
        const next = await syncBrowser(keys, connection, wallet, chainId, history, () => alive, choice);
        if (!alive) return;
        setResult(next);
        if (!next.offline) setLastCheck(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
        report(next.conflicts.length > 0);
        setError("");
        if (next.count !== undefined && next.count > history.length) void refresh();
      } catch {
        if (alive) { setError("Sync paused. Check your vault, wallet and server settings."); report(true); }
      } finally {
        if (alive) {
          const again = actor.getSnapshot().matches("queued");
          transition({ type: "FINISH" });
          if (again) void run();
        }
      }
    };
    report(true);
    trigger.current = run;
    void refresh();
    const initial = window.setTimeout(run, 300);
    const interval = window.setInterval(() => { void refresh(); void run(); }, 60000);
    const wake = () => { if (!document.hidden) { void refresh(); void run(); } };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      alive = false;
      transition({ type: "STOP" });
      trigger.current = () => {};
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [keys, wallet, chainId, history, connection, refresh, report, transition, actor]);

  useEffect(() => {
    const changed = pending !== priorPending.current;
    priorPending.current = pending;
    if (!connection || !changed) return;
    const timer = window.setTimeout(() => trigger.current(), 800);
    return () => window.clearTimeout(timer);
  }, [pending, connection]);

  useEffect(() => {
    if (!visible) setExpanded(false);
    if (!visible || !connection) setShown("");
    if (!visible || connection) setSetup(false);
  }, [visible, connection]);

  async function turnOff() {
    try { await save(null); setSaveError(""); }
    catch { setSaveError("Could not turn off sync. Check browser storage and try again."); }
  }

  const conflict = !!result?.conflicts.length;
  const attention = !!error || conflict || result?.offline;
  const status = !connection ? "Off" : error ? "Paused" : conflict ? "Needs review" :
    result?.offline ? "Retrying" : busy || !result ? "Checking" : "On";

  if (!visible) return connection && attention
    ? <p role="status" className="mx-4 text-amber-200">Check Sync for {conflict ? "conflicting edits" : "a server issue"}.</p> : null;
  return <div className="mx-4">
    <SettingsGroup title="Automatic sync" icon={Cloud} open={expanded} onChange={next => {
      setExpanded(next);
      if (!next) { setSetup(false); setShown(""); }
    }} detail={<SyncStatus tone={!connection ? "off" : attention ? "warning" : busy || !result ? "working" : "active"}>
      <span role="status">{status}</span>{connection && " · Sync server"}
    </SyncStatus>}>
    {!connection ? setup ? <SyncSetup keys={keys} wallet={wallet} save={save} cancel={() => setSetup(false)} /> : <>
      <p className="hint">See pending edits in another browser before you publish them. Both browsers need the same vault and a sync server.</p>
      <p className="hint">Leave this off to keep using local storage and manual uploads. No new edits go to a sync server or Turso.</p>
      <Button variant="secondary" className="w-full" onClick={() => setSetup(true)}>
        Set up automatic sync <ArrowRight size={15} />
      </Button>
    </> : <>
      <div className="bg-background p-3 rounded-lg space-y-1">
        <p className="text-xs text-muted-foreground">Sync server</p>
        <p className="font-mono text-[13px] text-violet-200 break-all">{connection.endpoint}</p>
        {lastCheck && <p className="hint">Last successful check at {lastCheck}</p>}
      </div>
      <p className="hint">While this panel is open and unlocked, Keyvault syncs encrypted changes after edits and every minute. GitHub pushes and wallet transactions stay manual.</p>
      {result?.offline && <p role="status" className="text-amber-200">Server unavailable or access denied. Your edits stay local until the next successful sync.</p>}
      {error && <p role="alert">{error}</p>}
      {result?.conflicts.map(conflict => <div key={conflict.item} className="space-y-2">
        <p>Conflicting edits. Choose the version to keep. Both revisions stay in history.</p>
        {conflict.choices.map((cred, index) => {
          const id = conflict.heads[index];
          return <div key={id} className="break-all rounded bg-background p-2">
            <p>{new Date(cred.timestamp).toLocaleString()}</p>
            <p>{cred.type === 0 ? cred.url + (cred.isDeleted ? " · Deleted" : " · " + cred.username) : "Credential " + cred.id}</p>
            <button className="mr-3 underline" onClick={() => setShown(shown === id ? "" : id)}>{shown === id ? "Hide" : "Reveal details"}</button>
            {shown === id && <pre className="whitespace-pre-wrap">{JSON.stringify(cred, (field, value) => field === "secret" || field === "privateKey" ? "••••••" : value, 2)}</pre>}
            <Button size="sm" disabled={busy} onClick={() => { setShown(""); trigger.current({ conflict, index }); }}>Keep this version</Button>
          </div>;
        })}
      </div>)}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy} onClick={() => { trigger.current(); void refresh(); }}>
          <RefreshCw size={15} />{busy ? "Checking…" : "Sync now"}
        </Button>
        <Button variant="outline" onClick={turnOff}>Turn off</Button>
      </div>
      {saveError && <p role="alert">{saveError}</p>}
      <p className="hint">Turning off stops future checks in this profile. Copies already sent stay on the server.</p>
    </>}
    <details className="hint space-y-2">
      <summary className="text-action">How do I connect a second browser?</summary>
      <p>Load the same extension folder in a second profile. Use the same wallet address, import the first vault’s backup and connect to the same server URL. For a local test, use two profiles on this computer and keep the server running.</p>
    </details>
    </SettingsGroup>
  </div>;
}
