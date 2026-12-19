/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, Show, onSettled } from "solid-js";
import { createOperation } from "@/components/solidActor";
import { createSelection } from "@/components/solidStore";
import { mountSolid } from "@/components/mountSolid";
import { Button, SecretInput, CopyButton, Icon, inputClass } from "@/components/controls.solid";
import { SettingsGroup } from "@/components/SettingsGroup.solid";
import { watchLoginIndex } from "@/utils/watchLoginIndex";
import type { LoginSummary } from "@/utils/loginIndex";
import { ConnectionList, ReviewConnections, createConnections, createIncoming } from "./SyncConnections.solid";
import { readConnections } from "@/storage/connectionTransfer";
import { primaryField } from "@/github/storage";
import type { Keys } from "@/sync/browserSync";
import { inboxField, sessionExpired, sessionId } from "@/utils/localVault";
import { loginSite } from "@/utils/credentialOrigin";
import { withCurrentLogins } from "@/utils/loginStore";
import { connectTransfer, inbox, type Progress, type Received, type TransferItem } from "@/utils/browserTransfer";
import { shortId, type Role } from "../../../shared/browserTransfer";

export type Props = { vaultKey: CryptoKey | null; keys?: Keys | null };
type Summary = Omit<Received, "value">;
const summaries = (rows: Received[]): Summary[] => rows.map(({ id, label, received }) => ({ id, label, received }));
const readItem = (id: string) => inbox().update(rows => {
  const item = rows.find(row => row.id === id);
  if (!item) throw Error("Secret removed");
  return { label: item.label, value: item.value };
});

export function BrowserTransfer(props: Props) {
  return <SettingsGroup title="Browser transfer" icon="terminal" detail="Secrets and sync connections on this computer">
    <TransferPanel {...props} />
  </SettingsGroup>;
}

type Controller = ReturnType<typeof connectTransfer>;
function TransferPanel(props: Props) {
  const { value: draft, ready, error: draftError } = createIncoming();
  const { value: items, ready: loaded, error } = createSelection(inboxField, [] as Received[], summaries);
  const [progress, setProgress] = createSignal<Progress>();
  const [message, setMessage] = createSignal("");
  const { busy: asking, begin, done } = createOperation();
  const [remove, setRemove] = createSignal("");
  let controller: Controller | undefined;
  let attempt: symbol | undefined;
  // Settings can refresh while the native helper waits for the peer.
  const activeKey = createMemo(() => props.vaultKey);
  createEffect(activeKey, () => {
    setProgress(undefined);
    done();
    return () => {
      attempt = undefined;
      controller?.cancel();
      controller = undefined;
    };
  });

  async function start(role: Role) {
    const vaultKey = props.vaultKey;
    if (!vaultKey || controller || !begin()) return;
    const current = attempt = Symbol();
    const session = sessionId();
    setMessage("");
    setRemove("");
    try {
      const granted = await chrome.permissions.request({ permissions: ["nativeMessaging"] });
      if (current !== attempt || session !== sessionId() || sessionExpired()) return;
      if (!granted) return setMessage("Permission declined. Choose Send or Receive to try again.");
      controller = connectTransfer(vaultKey, role, setProgress, text => {
        if (current !== attempt) return;
        controller = undefined;
        setProgress(undefined);
        setMessage(text);
      });
    } catch { setMessage("Cannot start the transfer. Check the CLI installation and browser permissions."); }
    finally { if (current === attempt) done(); }
  }

  async function erase(id: string) {
    try {
      await inbox().update(rows => {
        const index = rows.findIndex(row => row.id === id);
        if (index >= 0) rows.splice(index, 1);
      });
      setRemove("");
      setMessage("Deleted from this browser.");
    } catch { setMessage("Could not delete. Reopen Browser transfer and retry."); }
  }
  const phase = () => progress()?.phase;
  const full = () => (items()?.length ?? 0) >= 100;
  return <div class="space-y-3">
    {message() && <p role="status" class="text-violet-200">{message()}</p>}
    {!progress() && draft()?.source === "file" ? <p class="hint">Finish the pending import in Settings → Import and export before starting a transfer.</p> :
      !progress() && draft() ? <Show keyed when={draft()}>{pending =>
        <ReviewConnections keys={props.keys} draft={pending} done={setMessage}/>}</Show> : !progress() ? <>
      <p class="hint">Open this section in two unlocked profiles with the same vault key. Choose Send in one and Receive in the other. Allow access to the local Keyvault helper when prompted.</p>
      {props.keys && <p class="hint">After pairing, choose <strong>All sync connections</strong> or one destination in the sending browser. For a new device, use <strong>Import and export → Sync connections</strong>.</p>}
      <details class="hint">
        <summary class="text-violet-200 cursor-pointer">Set up the CLI on Linux</summary>
        <p class="mt-2">From a trusted Keyvault checkout run <code>bun run keyvault</code>. Choose <strong>Connect a browser</strong> for each browser and enter its extension ID.</p>
        <code class="block my-2 break-all select-all">{chrome.runtime.id}</code>
        <p>Update the helper after changing CLI versions or extension IDs.</p>
      </details>
      <div class="grid grid-cols-2 gap-2">
        <Button disabled={!props.vaultKey || asking()} onClick={() => start("send")}><Icon name="upload" size={16}/>Send</Button>
        <Button variant="secondary" disabled={!props.vaultKey || asking() || !loaded() || !ready() || full() || !!error()}
          onClick={() => start("receive")}><Icon name="download" size={16}/>Receive</Button>
      </div>
      {asking() && <p role="status">Check your browser for the permission prompt.</p>}
      {!props.vaultKey && <p class="hint">Open your vault with its key file to transfer secrets.</p>}
      {full() && <p role="alert">Remove a received secret before accepting another.</p>}
      {(draftError() || error()) && <p role="alert">Could not open received items.</p>}
      {!!items()?.length && <div class="border-t pt-3 space-y-2">
        <h3 class="font-semibold">Received secrets ({items()!.length})</h3>
        <p class="hint">Encrypted in this profile only. Logging out deletes these items. Copy places the secret on the system clipboard.</p>
        {items()!.map(item => <div class="rounded-lg bg-background px-3 pt-2">
          <bdi class="break-all">{item.label}</bdi>
          <p class="hint">{new Date(item.received).toLocaleString()}</p>
          <div class="row">
            {remove() === item.id ? <>
              <button class="text-action" onClick={() => setRemove("")}>Cancel</button>
              <button class="text-rose-300 py-2" onClick={() => erase(item.id)}>Confirm delete</button>
            </> : <>
              <CopyButton text="Copy" label={"Copy " + item.label} value={async () => (await readItem(item.id)).value}/>
              <button class="text-rose-300 py-2" onClick={() => setRemove(item.id)}>Delete</button>
            </>}
          </div>
        </div>)}
      </div>}
    </> : <>
      {phase() !== "opening" && <div class="rounded-lg bg-background p-3 space-y-1">
        <div class="row"><span>{progress()!.self.role === "send" ? "Send ID" : "Receive ID"}</span>
          <code class="text-violet-200 select-all">{shortId(progress()!.self)}</code></div>
        {progress()!.peer && <div class="row"><span>Other panel</span><code>{shortId(progress()!.peer!)}</code></div>}
        <p class="hint">Expires at {new Date(progress()!.self.until).toLocaleTimeString()}. Keep both sections open.</p>
      </div>}
      {phase() === "opening" && <p role="status">Connecting to the CLI…</p>}
      {phase() === "waiting" && <div class="hint space-y-2">
        <p>In the other browser, open <strong>Settings → Browser transfer → {progress()!.self.role === "send" ? "Receive" : "Send"}</strong>.</p>
        <p>Once both IDs are visible, choose <strong>Transfer secrets or sync connections</strong> in the <code>bun run keyvault</code> menu. Refresh connections if needed and match both IDs.</p>
        <details><summary class="cursor-pointer text-violet-200">Use command-line flags</summary>
        <p>Run this once from the repository root. Replace the missing ID with the one in the other panel.</p>
        <code class="block select-all break-words">node agent-cli/dist/keyvault-browser.cjs send --from {progress()!.self.role === "send" ? shortId(progress()!.self) : "SEND_ID"} --to {progress()!.self.role === "receive" ? shortId(progress()!.self) : "RECEIVE_ID"}</code>
        </details>
      </div>}
      {phase() === "approve" && <>
        <p>Check that the other panel’s Send ID matches the one above. Accept one encrypted transfer? You can review sync connections before applying them.</p>
        <Button class="w-full" onClick={() => controller?.accept()}>Accept transfer</Button>
      </>}
      {phase() === "pending" && <p role="status">Waiting for the other panel to accept…</p>}
      {phase() === "receiving" && <p role="status">Accepted. Choose what to send in the other browser.</p>}
      {phase() === "choose" && <SendForm vault={props.keys?.scope.vault} items={items() ?? []} send={read => controller?.send(read)}/>}
      {phase() === "busy" && <p role="status">Verifying transfer…</p>}
      {phase() === "sent" && <p role="status">Waiting for confirmation…</p>}
      {(phase() === "saved" || phase() === "confirmed") && <p role="status">Delivery complete.</p>}
      <Button class="w-full" variant="outline" onClick={() => controller?.cancel()}>Cancel transfer</Button>
    </>}
  </div>;
}

function SendForm(props: {
  items: Summary[]; vault?: string; send: (read: () => Promise<TransferItem>) => void;
}) {
  const connections = createConnections();
  const [choice, setChoice] = createSignal("new");
  const [logins, setLogins] = createSignal<LoginSummary[]>();
  onSettled(() => watchLoginIndex(setLogins));
  const login = () => logins()?.find(l => choice() === "login/" + l.id + "/" + l.timestamp);
  const received = () => props.items.find(item => choice() === item.id);
  const manual = () => choice() === "new";
  const all = () => choice() === "sync/all";
  const options = () => props.vault ? connections()?.rows ?? [] : [];
  const selected = () => options().filter(row => all() ? connections()?.complete : choice() === "sync/" + row.id);
  const missing = () => !manual() && !login() && !received() && !selected().length;
  function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    const { vault, send } = props;
    const form = event.currentTarget;
    // A refreshed list can remove the selected option before the next click.
    const data = new FormData(form);
    if (missing() || data.get("choice") !== choice()) {
      setChoice("new");
      return;
    }
    const account = login(), item = received(), rows = selected(), complete = all();
    if (manual()) {
      send(async () => ({ label: String(data.get("label")), value: String(data.get("secret")) }));
    } else if (vault && rows.length) send(() => readConnections(primaryField, vault, rows, complete));
    else if (item) send(() => readItem(item.id));
    else if (account) send(async () => await withCurrentLogins(rows => {
      const row = rows.find(r => r.id === account.id && r.timestamp === account.timestamp);
      if (!row?.password) throw Error("Login changed");
      const site = loginSite(row.url);
      return { label: site.host ? site.site.slice(0, 100) : "Saved password", value: row.password };
    }));
  }
  return <form onSubmit={submit} class="space-y-3">
    <p class="hint">Same vault verified. Check the other panel’s Receive ID above before sending.</p>
    <label class="field">What to send
      <select name="choice" class="rounded-lg border border-input bg-background p-2 w-full min-w-0" value={choice()}
        onChange={event => setChoice(event.currentTarget.value)}>
        <option value="new">New token or API key</option>
        {!!options().length && <optgroup label="Sync connections">
          <option value="sync/all" disabled={!connections()?.complete}>All sync connections</option>
          {options().map(row => <option value={"sync/" + row.id}>
            {row.role === "primary" ? "Primary" : "Backup"} · {row.name}</option>)}
        </optgroup>}
        {props.items.map(item => <option value={item.id}>Received · {item.label}</option>)}
        {logins()?.filter(l => l.hasPassword).map(l => <option value={"login/" + l.id + "/" + l.timestamp}>
          Password · {l.url} · {l.username}</option>)}
      </select>
    </label>
    {props.vault && connections() && !connections()!.complete && <p class="hint">Reconnect and sync all destinations to send them together.</p>}
    {!!selected().length && <>
      <ConnectionList rows={selected()}/>
      <p class="hint">Shares access keys and tokens with the other browser. Revoking shared credentials affects both browsers. Review and apply there after delivery.</p>
    </>}
    {manual() && <>
      <label class="field">Label<input class={inputClass} name="label" required maxlength={100} placeholder="e.g. Staging API"/></label>
      <SecretInput id="transfer-token" name="secret" label="Token or API key" required maxlength={4096} />
    </>}
    {login() && <p class="hint">Sends only the password and website label. Other account details stay here.</p>}
    {missing() && <p role="alert">This item changed. Select it again.</p>}
    <Button type="submit" disabled={missing()} class="w-full">{selected().length ? "Send connections" : "Send secret"}</Button>
  </form>;
}

export const mountTransfer = mountSolid<Props>(props => <BrowserTransfer {...props()} />);
