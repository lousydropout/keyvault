/** @jsxImportSource @solidjs/web */
import { startPage } from "@/components/panelFocus";
import { createActor } from "xstate";
import { createSignal, onCleanup, Show } from "solid-js";
import { createWorkflow, createOperation } from "@/components/solidActor";
import { mountSolid } from "@/components/mountSolid";
import { createSelection } from "@/components/solidStore";
import { Button, inputClass } from "@/components/controls.solid";
import { SensitiveExport } from "@/components/SensitiveExport.solid";
import { reviewConnectionsMachine, restoreConnectionsMachine } from "../machines/recovery.machine";
import { incomingConnectionsField } from "@/utils/localVault";
import { failure } from "@/github/api";
import { applyConnections, primaryField, restoreConnections, type Primary } from "@/github/storage";
import { fileLimit, openFile, sealFile } from "@/storage/connectionFile";
import { connectionId, describe, discardConnections, readConnections, review, listConnections, type ConnectionDraft, stageConnections } from "@/storage/connectionTransfer";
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
export function ConnectionList(props: { rows: Rows }) {
  return <div class="space-y-2">
    <ul class="text-sm space-y-1">{props.rows.map(row => <li class="break-all">
      <strong class="text-violet-200">{row.role === "primary" ? "Primary" : "Backup"}</strong> · {row.name}
    </li>)}</ul>
  </div>;
}

async function permissions(rows: Rows, active: () => boolean) {
  if (rows.some(row => row.drive)) throw new StorageError("This file includes an unsupported preview provider. No changes were made.");
  const origins = [...new Set(rows.flatMap(r => r.url ? grant(r.url).origins : []))];
  if (origins.length && !await chrome.permissions.request({ origins }))
    throw new StorageError("Allow access to the listed storage hosts, then try again.");
  if (!active()) throw new StorageError("Reopen the vault and try again.");
}

export const createIncoming = () => createSelection(incomingConnectionsField, {} as ConnectionDraft, review);
export const createConnections = () => createSelection(primaryField, null as Primary | null, listConnections).value;

function createActive() {
  let mounted = true;
  const session = sessionId();
  onCleanup(() => { mounted = false; });
  return () => mounted && session === sessionId() && !sessionExpired();
}

export function ReviewConnections(props: {
  keys?: Keys | null; draft: NonNullable<ReturnType<typeof review>>; done: (message: string) => void;
}) {
  const existing = createSelection(primaryField, null as Primary | null, current).value;
  const [approved, setApproved] = createSignal("");
  const { state, transition } = createWorkflow(createActor(reviewConnectionsMachine));
  const busy = () => !state().matches("review");
  const [error, setError] = createSignal("");
  const active = createActive();
  const primary = () => props.draft.rows.find(row => row.role === "primary");
  const switching = () => !!primary() && primary()?.id !== existing()?.id;
  const matches = () => props.keys?.scope.vault === props.draft.vault && existing();
  async function finish(discard: boolean) {
    const { keys, draft, done } = props;
    const base = existing();
    const allowed = !!keys && !!matches() && !!base && (!switching() || approved() === base.id);
    if (!transition(discard ? { type: "DISCARD" } : { type: "APPLY", allowed })) return;
    setError("");
    try {
      if (discard) await discardConnections(draft.id);
      else if (keys && base && matches() && (!switching() || approved() === base.id)) {
        await permissions(draft.rows, active);
        if (!transition({ type: "AUTHORIZED" })) return;
        await applyConnections(keys, draft.id, base.id, active);
      } else throw Error();
      transition({ type: "SAVED" });
      done(discard ? "Pending connections discarded." : "Connections applied. Open Sync to check each destination.");
    } catch (reason) {
      setError(failure(reason) + " No connections were applied.");
      transition({ type: "FAILED" });
    }
  }
  return <section class="surface space-y-3">
    <h3 class="font-semibold">Review sync connections</h3>
    <ConnectionList rows={props.draft.rows}/>
    {matches() ? <>
      <p class="hint break-all">{switching() ? "This will replace " + existing()!.name + " as primary." :
        existing()!.name + " stays primary."} Matching connections get new access settings. Other backups stay connected.</p>
      {switching() && <label class="flex items-start gap-2"><input type="checkbox" disabled={busy()} checked={approved() === existing()!.id}
        onChange={e => setApproved(e.currentTarget.checked ? existing()!.id : "")}/>Change primary storage in this browser</label>}
      <p class="hint">Check each destination. Keyvault will contact these providers and verify the vault history before saving anything.</p>
      <Button class="w-full" disabled={busy() || (switching() && approved() !== existing()!.id)} onClick={() => finish(false)}>
        {busy() ? "Checking…" : "Verify and apply"}</Button>
    </> : <p class="hint">These connections require the same cloud vault in both browsers.</p>}
    {error() && <p role="alert">{error()}</p>}
    <Button variant="outline" class="w-full" disabled={busy()} onClick={() => finish(true)}>Discard connections</Button>
  </section>;
}

type Download = (file: unknown, name: string) => void;
export function ConnectionFiles(props: { keys: Keys; download: Download }) {
  const { value: draft, ready, error } = createIncoming();
  const options = createConnections();
  const [message, setMessage] = createSignal("");
  const { busy, begin, done } = createOperation();
  const active = createActive();
  async function prepare() {
    const { keys, download } = props;
    const source = options();
    if (!source?.complete) throw Error();
    const item = await readConnections(primaryField, keys.scope.vault, source.rows);
    const file = await sealFile(keys.key, item);
    return () => download(file, "keyvault_connections.encrypted.json");
  }
  async function load(file: File) {
    const keys = props.keys;
    if (!begin()) return;
    setMessage("");
    try {
      if (file.size > fileLimit) throw Error();
      const item = await openFile(keys.key, await file.text());
      await stageConnections(keys.scope.vault, item, () => { if (!active()) throw Error(); });
    } catch { setMessage("Could not import. Use an encrypted connections file from this vault and finish any pending import."); }
    finally { done(); }
  }
  return <section class="border-t pt-3 space-y-2">
    <h3 class="font-semibold">Sync connections</h3>
    <p class="hint">Move your primary and backups to another device. The encrypted file includes provider keys and tokens. Your logins stay in the vault. Keep the vault key file separate.</p>
    {options()?.complete ? <>
      <details class="hint">
        <summary class="cursor-pointer text-violet-200">Included connections ({options()!.rows.length})</summary>
        <ConnectionList rows={options()!.rows}/>
      </details>
      <SensitiveExport connections prepare={prepare} disabled={busy()}/>
    </> :
      <p class="hint">{options()?.rows.some(row => row.drive) ? "A preview connection is unavailable. Keep your old connection file. Verify a replacement before removing the unavailable connection." : "Reconnect and sync all destinations to export them together."}</p>}
    {message() && <p role="status">{message()}</p>}
    {error() && <p role="alert">Could not read pending settings.</p>}
      <Show keyed when={draft()} fallback={
      <label class="field">Import sync connections<input class={inputClass} type="file" accept=".json,application/json"
        disabled={busy() || !ready()} onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void load(file);
        }}/></label>
      }>{pending => <ReviewConnections keys={props.keys} draft={pending} done={setMessage}/>}</Show>
  </section>;
}

export function RestoreConnections(props: { close: () => void }) {
  let backup!: HTMLInputElement;
  let connections!: HTMLInputElement;
  const [rows, setRows] = createSignal<Rows>();
  const [error, setError] = createSignal("");
  const { state, transition } = createWorkflow(createActor(restoreConnectionsMachine));
  const busy = () => !state().matches("files") && !state().matches("review");
  const active = createActive();
  async function read() {
    const key = backup.files?.[0], file = connections.files?.[0];
    if (!key || key.size > 16384 || !file || file.size > fileLimit) throw Error();
    const secret = JSON.parse(await key.text());
    const keys = await openVaultKeys(secret, active);
    const item = await openFile(keys.key, await file.text());
    if (item.connections[0].role !== "primary") throw Error();
    return { secret, keys, item, preview: item.connections.map(describe) };
  }
  async function proceed() {
    const reviewed = rows();
    if (!transition({ type: reviewed ? "RESTORE" : "READ" })) return;
    setError("");
    try {
      if (reviewed) await permissions(reviewed, active);
      const { secret, keys, item, preview } = await read();
      if (!reviewed) { if (transition({ type: "REVIEW" })) setRows(preview); }
      else {
        if (JSON.stringify(reviewed) !== JSON.stringify(preview)) throw new StorageError("Files changed. Review them again.");
        if (!transition({ type: "VERIFIED" })) return;
        await restoreConnections(keys, secret, item, active);
        transition({ type: "SAVED" });
      }
    } catch (reason) {
      transition({ type: "FAILED" });
      setError(reviewed ? failure(reason) : "Choose a matching Keyvault backup and encrypted sync connections file.");
    }
  }
  return <div class="page space-y-3">
    <h1 ref={startPage} tabindex={-1}>Restore sync connections</h1>
    <p class="hint">Use the original vault key and a separate connections export. Review the destinations before Keyvault downloads your vault.</p>
    <fieldset disabled={busy()} class="space-y-3" onChange={() => { transition({ type: "CHANGE" }); setRows(undefined); setError(""); }}>
      <label class="field">Vault key file<input class={inputClass} ref={node => { backup = node; }} type="file" accept=".json,application/json"/></label>
      <label class="field">Encrypted connections file<input class={inputClass} ref={node => { connections = node; }} type="file" accept=".json,application/json"/></label>
    </fieldset>
    <Show when={rows()}>{items => <ConnectionList rows={items()}/>}</Show>
    {error() && <p role="alert">{error()}</p>}
    <Button class="w-full" disabled={busy()} onClick={proceed}>{busy() ? "Checking…" : rows() ? "Verify and restore" : "Review connections"}</Button>
    <Button variant="ghost" class="w-full" disabled={busy()} onClick={props.close}>Cancel</Button>
  </div>;
}

export const mountRestoreConnections = mountSolid<{ close: () => void }>(props => <RestoreConnections {...props()}/>);

export const mountConnectionFiles = mountSolid<{ keys: Keys; download: Download }>(props => <ConnectionFiles {...props()}/>);
