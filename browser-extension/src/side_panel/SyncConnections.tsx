import { useOperation } from "../hooks/useOperation";
import { useWorkflow } from "../hooks/useWorkflow";
import { reviewConnectionsMachine, restoreConnectionsMachine } from "../machines/recovery.machine";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SensitiveExport } from "@/components/SensitiveExport";
import { failure } from "@/github/api";
import { applyConnections, primaryField, restoreConnections, type Primary } from "@/github/storage";
import { useConnections, useIncoming } from "@/hooks/useSyncConnections";
import { useStoreSelection } from "@/hooks/useBrowserStore";
import { fileLimit, openFile, sealFile } from "@/storage/connectionFile";
import { connectionId, describe, discardConnections, readConnections, type review, stageConnections } from "@/storage/connectionTransfer";
import { driveToken } from "@/storage/drive";
import { grant } from "@/storage/provider";
import { StorageError, providerName } from "@/storage/types";
import type { Keys } from "@/sync/browserSync";
import { openVaultKeys } from "@/sync/vaultKeys";
import { sessionExpired, sessionId } from "@/utils/localVault";

type Rows = ReturnType<typeof describe>[];
const current = (config: Primary | null) => config && ({
  id: connectionId(config.repo), name: providerName(config.repo.destination) + " · " +
    (config.repo.destination?.kind === "drive" ? config.repo.destination.account :
      config.repo.destination ? config.repo.name : config.repo.owner + "/" + config.repo.name),
});
export function ConnectionList({ rows }: { rows: Rows }) {
  return <div className="space-y-2">
    <ul className="text-sm space-y-1">{rows.map(row => <li key={row.id} className="break-all">
      <strong className="text-violet-200">{row.role === "primary" ? "Primary" : "Backup"}</strong> · {row.name}
    </li>)}</ul>
    {rows.some(row => row.signIn) && <p className="hint">Sign in to the same Google account on the receiving device.</p>}
  </div>;
}

async function permissions(rows: Rows, active: () => boolean) {
  const origins = [...new Set(rows.flatMap(r => r.url || r.drive ? grant(r.url).origins : []))];
  if (origins.length && !await chrome.permissions.request({ origins }))
    throw new StorageError("Allow access to the listed storage hosts, then try again.");
  if (active() && rows.some(row => row.signIn)) await driveToken(true);
  if (!active()) throw new StorageError("Reopen the vault and try again.");
}

function useActive() {
  const mounted = useRef(true);
  const session = sessionId();
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return () => mounted.current && session === sessionId() && !sessionExpired();
}

export function ReviewConnections({ keys, draft, done }: {
  keys?: Keys | null; draft: NonNullable<ReturnType<typeof review>>; done: (message: string) => void;
}) {
  const [existing] = useStoreSelection(primaryField, null as Primary | null, current);
  const [approved, setApproved] = useState("");
  const [reviewState, transition] = useWorkflow(reviewConnectionsMachine);
  const busy = !reviewState.matches("review");
  const [error, setError] = useState("");
  const active = useActive();
  const primary = draft.rows.find(row => row.role === "primary");
  const switching = !!primary && primary.id !== existing?.id;
  const matches = keys?.scope.vault === draft.vault && existing;
  async function finish(discard: boolean) {
    const allowed = !!keys && !!matches && !!existing && (!switching || approved === existing.id);
    if (!transition(discard ? { type: "DISCARD" } : { type: "APPLY", allowed })) return;
    setError("");
    try {
      if (discard) await discardConnections(draft.id);
      else if (keys && existing && matches && (!switching || approved === existing.id)) {
        await permissions(draft.rows, active);
        if (!transition({ type: "AUTHORIZED" })) return;
        await applyConnections(keys, draft.id, existing.id, active);
      } else throw Error();
      transition({ type: "SAVED" });
      done(discard ? "Pending connections discarded." : "Connections applied. Open Sync to check each destination.");
    } catch (reason) {
      setError(failure(reason) + " No connections were applied.");
      transition({ type: "FAILED" });
    }
  }
  return <section className="surface space-y-3">
    <h3 className="font-semibold">Review sync connections</h3>
    <ConnectionList rows={draft.rows}/>
    {matches ? <>
      <p className="hint break-all">{switching ? "This will replace " + existing.name + " as primary." :
        existing.name + " stays primary."} Matching connections get new access settings. Other backups stay connected.</p>
      {switching && <label className="flex items-start gap-2"><input type="checkbox" disabled={busy} checked={approved === existing.id}
        onChange={e => setApproved(e.target.checked ? existing.id : "")}/>Change primary storage in this browser</label>}
      <p className="hint">Check each destination. Keyvault will contact these providers and verify the vault history before saving anything.</p>
      <Button className="w-full" disabled={busy || (switching && approved !== existing.id)} onClick={() => finish(false)}>
        {busy ? "Checking…" : "Verify and apply"}</Button>
    </> : <p className="hint">These connections require the same cloud vault in both browsers.</p>}
    {error && <p role="alert">{error}</p>}
    <Button variant="outline" className="w-full" disabled={busy} onClick={() => finish(true)}>Discard connections</Button>
  </section>;
}

type Download = (file: unknown, name: string) => void;
export function ConnectionFiles({ keys, download }: { keys: Keys; download: Download }) {
  const [draft, , ready, error] = useIncoming();
  const options = useConnections();
  const [message, setMessage] = useState("");
  const { busy, begin, done } = useOperation();
  const active = useActive();
  async function prepare() {
    if (!options?.complete) throw Error();
    const item = await readConnections(primaryField, keys.scope.vault, options.rows, true);
    const file = await sealFile(keys.key, item);
    return () => download(file, "keyvault_connections.encrypted.json");
  }
  async function load(file: File) {
    if (!begin()) return;
    setMessage("");
    try {
      if (file.size > fileLimit) throw Error();
      const item = await openFile(keys.key, await file.text());
      await stageConnections(keys.scope.vault, item, "file", () => { if (!active()) throw Error(); });
    } catch { setMessage("Could not import. Use an encrypted connections file from this vault and finish any pending transfer."); }
    finally { done(); }
  }
  return <section className="border-t pt-3 space-y-2">
    <h3 className="font-semibold">Sync connections</h3>
    <p className="hint">Move your primary and backups to another device. The encrypted file includes provider keys and tokens. Your logins stay in the vault. Keep the vault key file separate.</p>
    {options?.complete ? <>
      <details className="hint">
        <summary className="cursor-pointer text-violet-200">Included connections ({options.rows.length})</summary>
        <ConnectionList rows={options.rows}/>
      </details>
      <SensitiveExport connections prepare={prepare} disabled={busy}/>
    </> :
      <p className="hint">Reconnect and sync all destinations to export them together.</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">Could not read pending settings.</p>}
    {draft?.source === "browser" ? <p className="hint">Finish the pending transfer in Settings → Browser transfer before importing a file.</p> :
      draft ? <ReviewConnections key={draft.id} keys={keys} draft={draft} done={setMessage}/> :
      <label className="field">Import sync connections<Input type="file" accept=".json,application/json"
        disabled={busy || !ready} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void load(file);
        }}/></label>}
  </section>;
}

export function RestoreConnections({ close }: { close: () => void }) {
  const backup = useRef<HTMLInputElement>(null);
  const connections = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Rows>();
  const [error, setError] = useState("");
  const [flow, transition] = useWorkflow(restoreConnectionsMachine);
  const busy = !flow.matches("files") && !flow.matches("review");
  const active = useActive();
  async function read() {
    const key = backup.current?.files?.[0], file = connections.current?.files?.[0];
    if (!key || key.size > 16384 || !file || file.size > fileLimit) throw Error();
    const secret = JSON.parse(await key.text());
    const keys = await openVaultKeys(secret, active);
    const item = await openFile(keys.key, await file.text());
    if (item.connections[0].role !== "primary") throw Error();
    return { secret, keys, item, preview: item.connections.map(describe) };
  }
  async function proceed() {
    if (!transition({ type: rows ? "RESTORE" : "READ" })) return;
    setError("");
    try {
      if (rows) await permissions(rows, active);
      const { secret, keys, item, preview } = await read();
      if (!rows) { if (transition({ type: "REVIEW" })) setRows(preview); }
      else {
        if (JSON.stringify(rows) !== JSON.stringify(preview)) throw new StorageError("Files changed. Review them again.");
        if (!transition({ type: "VERIFIED" })) return;
        await restoreConnections(keys, secret, item, active);
        transition({ type: "SAVED" });
      }
    } catch (reason) {
      transition({ type: "FAILED" });
      setError(rows ? failure(reason) : "Choose a matching Keyvault backup and encrypted sync connections file.");
    }
  }
  return <div className="page space-y-3">
    <h1>Restore sync connections</h1>
    <p className="hint">Use the original vault key and a separate connections export. Review the destinations before Keyvault downloads your vault.</p>
    <fieldset disabled={busy} className="space-y-3" onChange={() => { transition({ type: "CHANGE" }); setRows(undefined); setError(""); }}>
      <label className="field">Vault key file<Input ref={backup} type="file" accept=".json,application/json"/></label>
      <label className="field">Encrypted connections file<Input ref={connections} type="file" accept=".json,application/json"/></label>
    </fieldset>
    {rows && <ConnectionList rows={rows}/>}
    {error && <p role="alert">{error}</p>}
    <Button className="w-full" disabled={busy} onClick={proceed}>{busy ? "Checking…" : rows ? "Verify and restore" : "Review connections"}</Button>
    <Button variant="ghost" className="w-full" disabled={busy} onClick={close}>Cancel</Button>
  </div>;
}
