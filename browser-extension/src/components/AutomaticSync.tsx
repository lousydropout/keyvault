import { useEffect, useRef, useState } from "react";
import { approve } from "../../../shared/signing";
import { useBrowserStoreLocal } from "../hooks/useBrowserStore";
import type { Cred } from "../utils/credentials";
import type { Encrypted } from "../utils/encryption";
import { cacheField, policyFor, syncBrowser, type Connection, type Keys } from "../sync/browserSync";
import { httpCache } from "../sync/httpCache";
import { Button } from "./ui/button";

type Props = {
  keys: Keys; wallet: string; chainId: number | null; history: Encrypted[]; pending: Cred[];
  connection: Connection | null; visible: boolean; refresh: () => Promise<void>;
  report: (blocked: boolean) => void;
};

export function AutomaticSync({ keys, wallet, chainId, history, pending, connection, visible, refresh, report }: Props) {
  const [, save] = useBrowserStoreLocal<Connection | null>(cacheField, null);
  const [endpoint, setEndpoint] = useState(connection?.endpoint ?? "");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof syncBrowser>>>();
  const [busy, setBusy] = useState(false);
  const trigger = useRef<(choice?: Parameters<typeof syncBrowser>[6]) => void>(() => {});
  const priorPending = useRef(pending);
  const [shown, setShown] = useState("");

  useEffect(() => {
    if (!connection) { report(false); setResult(undefined); setBusy(false); return; }
    let alive = true;
    let running = false;
    let again = false;
    let choice: Parameters<typeof syncBrowser>[6];
    const run = async () => {
      if (!alive) return;
      if (running) { again = true; return; }
      running = true;
      setBusy(true);
      try {
        const next = await syncBrowser(keys, connection, wallet, chainId, history, () => alive, choice);
        if (!alive) return;
        setResult(next);
        report(next.conflicts.length > 0);
        setError("");
        if (next.count !== undefined && next.count > history.length) void refresh();
      } catch {
        if (alive) { setError("Sync paused. Check the vault, wallet and service settings."); report(true); }
      } finally {
        choice = undefined;
        running = false;
        if (alive) setBusy(false);
        if (alive && again) { again = false; void run(); }
      }
    };
    report(true);
    trigger.current = selection => {
      if (selection && running) return;
      if (selection) choice = selection;
      void run();
    };
    void refresh();
    const initial = window.setTimeout(run, 300);
    const interval = window.setInterval(() => { void refresh(); void run(); }, 60000);
    const wake = () => { if (!document.hidden) { void refresh(); void run(); } };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      alive = false;
      trigger.current = () => {};
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [keys, wallet, chainId, history, connection, refresh, report]);

  useEffect(() => {
    const changed = pending !== priorPending.current;
    priorPending.current = pending;
    if (!connection || !changed) return;
    const timer = window.setTimeout(() => trigger.current(), 800);
    return () => window.clearTimeout(timer);
  }, [pending, connection]);

  useEffect(() => { if (!visible) setShown(""); }, [visible]);

  async function configure() {
    try {
      if (connection) await save(null);
      else {
        const url = new URL(endpoint.trim());
        httpCache(url.href, policyFor(keys), keys.signing);
        await save({ endpoint: url.href, wallet: wallet.toLowerCase(), vault: keys.scope.vault });
      }
      setError("");
    } catch { setError("Use an HTTPS or 127.0.0.1 URL ending in /sync."); }
  }

  async function exportPolicy() {
    const signed = await approve(keys.signing, policyFor(keys));
    const url = URL.createObjectURL(new Blob([JSON.stringify({ origin: location.origin, signed })], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "keyvault-cache-policy.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!visible) return connection && (error || result?.conflicts.length || result?.offline)
    ? <p role="status" className="mx-4 text-amber-200">Check Sync for {result?.conflicts.length ? "conflicting edits" : "a cache issue"}.</p> : null;
  return <details className="surface m-4 space-y-3 hint" open={!!connection}>
    <summary className="font-semibold text-foreground text-[15px]">Automatic sync</summary>
    <p>Share encrypted edits while the panel is unlocked. Blockchain publication still needs your wallet.</p>
    {!connection ? <>
      <p>Use a trusted cache service. The first successful transfer pins this profile to its URL. It can see update times and record sizes. Never enter a database token.</p>
      <Button size="sm" onClick={() => void exportPolicy().catch(() => setError("Could not export policy."))}>Download public service policy</Button>
      <input className="w-full rounded bg-background p-2" aria-label="Cache API URL" placeholder="https://example.com/sync"
        value={endpoint} onChange={event => setEndpoint(event.target.value)} />
    </> : <>
      <p className="break-all">{connection.endpoint}</p>
      <p role="status">{busy ? "Checking…" : result?.offline ? "Cache unavailable or rejected. Retrying automatically." :
        result ? "Cache checked." : "Waiting for sync."} {result && !result.verified && "Chain confirmation pending."}</p>
      <Button disabled={busy} size="sm" onClick={() => { trigger.current(); void refresh(); }}>Sync now</Button>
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
    </>}
    <Button className="w-full" variant="secondary" size="sm" disabled={!connection && !endpoint.trim()} onClick={configure}>{connection ? "Turn off" : "Enable sync"}</Button>
    {error && <p role="alert">{error}</p>}
  </details>;
}
