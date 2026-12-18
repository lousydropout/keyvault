import { ArrowDownToLine, ArrowUpFromLine, Terminal } from "lucide-react";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CopyButton } from "@/components/CopyButton";
import { SecretInput } from "@/components/SecretInput";
import { SettingsGroup } from "@/components/SettingsGroup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStoreSelection } from "@/hooks/useBrowserStore";
import { useLoginIndex } from "@/hooks/useLoginIndex";
import { inboxField, sessionExpired, sessionId } from "@/utils/localVault";
import { loginSite } from "@/utils/credentialOrigin";
import { withCurrentLogins } from "@/utils/loginStore";
import { connectTransfer, inbox, type Progress, type Received, type Secret } from "@/utils/browserTransfer";
import { shortId, type Role } from "../../../shared/browserTransfer";

type Props = { vaultKey: CryptoKey | null };
type Summary = Omit<Received, "value">;
const summaries = (rows: Received[]): Summary[] => rows.map(({ id, label, received }) => ({ id, label, received }));
const readItem = (id: string) => inbox().update(rows => {
  const item = rows.find(row => row.id === id);
  if (!item) throw Error("Secret removed");
  return { label: item.label, value: item.value };
});

export function BrowserTransfer(props: Props) {
  return <SettingsGroup title="Browser transfer" icon={Terminal} detail="Send or receive a secret on this computer">
    <TransferPanel {...props} />
  </SettingsGroup>;
}

type Controller = ReturnType<typeof connectTransfer>;
function TransferPanel({ vaultKey }: Props) {
  const [items, , loaded, error] = useStoreSelection(inboxField, [] as Received[], summaries);
  const [progress, setProgress] = useState<Progress>();
  const [message, setMessage] = useState("");
  const [asking, setAsking] = useState(false);
  const [remove, setRemove] = useState("");
  const controller = useRef<Controller>();
  const attempt = useRef(0);
  useLayoutEffect(() => {
    setProgress(undefined);
    setAsking(false);
    return () => {
      attempt.current++;
      controller.current?.cancel();
      controller.current = undefined;
    };
  }, [vaultKey]);

  async function start(role: Role) {
    if (!vaultKey || asking || controller.current) return;
    const current = ++attempt.current;
    const session = sessionId();
    setMessage("");
    setRemove("");
    setAsking(true);
    try {
      const granted = await chrome.permissions.request({ permissions: ["nativeMessaging"] });
      if (current !== attempt.current || session !== sessionId() || sessionExpired()) return;
      if (!granted) return setMessage("Permission declined. Choose Send or Receive to try again.");
      controller.current = connectTransfer(vaultKey, role, setProgress, text => {
        if (current !== attempt.current) return;
        controller.current = undefined;
        setProgress(undefined);
        setMessage(text);
      });
    } catch { setMessage("Cannot start the transfer. Check the CLI installation and browser permissions."); }
    finally { if (current === attempt.current) setAsking(false); }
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
  const phase = progress?.phase;
  const full = (items?.length ?? 0) >= 100;
  return <div className="space-y-3">
    {message && <p role="status" className="text-violet-200">{message}</p>}
    {!progress ? <>
      <p className="hint">Open this section in two unlocked profiles with the same vault key. Choose Send in one and Receive in the other. Allow access to the local Keyvault helper when prompted.</p>
      <details className="hint">
        <summary className="text-violet-200 cursor-pointer">Set up the CLI on Linux</summary>
        <p className="mt-2">From a trusted Keyvault checkout run <code>bun run keyvault</code>. Choose <strong>Connect a browser</strong> for each browser and enter its extension ID.</p>
        <code className="block my-2 break-all select-all">{chrome.runtime.id}</code>
        <p>Update the helper after changing CLI versions or extension IDs.</p>
      </details>
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={!vaultKey || asking} onClick={() => start("send")}><ArrowUpFromLine size={16}/>Send</Button>
        <Button variant="secondary" disabled={!vaultKey || asking || !loaded || full || !!error}
          onClick={() => start("receive")}><ArrowDownToLine size={16}/>Receive</Button>
      </div>
      {asking && <p role="status">Check your browser for the permission prompt.</p>}
      {!vaultKey && <p className="hint">Open your vault with its key file to transfer secrets.</p>}
      {full && <p role="alert">Remove a received secret before accepting another.</p>}
      {error && <p role="alert">Could not open received secrets.</p>}
      {!!items?.length && <div className="border-t pt-3 space-y-2">
        <h3 className="font-semibold">Received secrets ({items.length})</h3>
        <p className="hint">Encrypted in this profile only. Logging out deletes these items. Copy places the secret on the system clipboard.</p>
        {items.map(item => <div key={item.id} className="rounded-lg bg-background px-3 pt-2">
          <bdi className="break-all">{item.label}</bdi>
          <p className="hint">{new Date(item.received).toLocaleString()}</p>
          <div className="row">
            {remove === item.id ? <>
              <button className="text-action" onClick={() => setRemove("")}>Cancel</button>
              <button className="text-rose-300 py-2" onClick={() => erase(item.id)}>Confirm delete</button>
            </> : <>
              <CopyButton text="Copy" label={"Copy " + item.label} value={async () => (await readItem(item.id)).value}/>
              <button className="text-rose-300 py-2" onClick={() => setRemove(item.id)}>Delete</button>
            </>}
          </div>
        </div>)}
      </div>}
    </> : <>
      <div className="rounded-lg bg-background p-3 space-y-1">
        <div className="row"><span>{progress.self.role === "send" ? "Send ID" : "Receive ID"}</span>
          <code className="text-violet-200 select-all">{shortId(progress.self)}</code></div>
        {progress.peer && <div className="row"><span>Other panel</span><code>{shortId(progress.peer)}</code></div>}
        <p className="hint">Expires at {new Date(progress.self.until).toLocaleTimeString()}. Keep both sections open.</p>
      </div>
      {phase === "opening" && <p role="status">Connecting to the CLI…</p>}
      {phase === "waiting" && <div className="hint space-y-2">
        <p>Choose <strong>Transfer a secret between browsers</strong> in the <code>bun run keyvault</code> menu and match both IDs.</p>
        <p>Prefer command-line flags? Run this once from the repository root. Replace the missing ID with the one in the other panel.</p>
        <code className="block select-all break-words">node agent-cli/dist/keyvault-browser.cjs send --from {progress.self.role === "send" ? shortId(progress.self) : "SEND_ID"} --to {progress.self.role === "receive" ? shortId(progress.self) : "RECEIVE_ID"}</code>
      </div>}
      {phase === "approve" && <>
        <p>Check that the other panel’s Send ID matches the one above. Accept one secret into this browser’s encrypted local storage?</p>
        <Button className="w-full" onClick={() => controller.current?.accept()}>Accept one secret</Button>
      </>}
      {phase === "pending" && <p role="status">Waiting for the other panel to accept…</p>}
      {phase === "receiving" && <p role="status">Accepted. Choose the secret in the sending panel.</p>}
      {phase === "choose" && <SendForm items={items ?? []} send={read => controller.current?.send(read)}/>}
      {phase === "busy" && <p role="status">Verifying transfer…</p>}
      {phase === "sent" && <p role="status">Waiting for confirmation…</p>}
      {(phase === "saved" || phase === "confirmed") && <p role="status">Delivery complete.</p>}
      <Button className="w-full" variant="outline" onClick={() => controller.current?.cancel()}>Cancel transfer</Button>
    </>}
  </div>;
}

function SendForm({ items, send }: { items: Summary[]; send: (read: () => Promise<Secret>) => void }) {
  const [choice, setChoice] = useState("new");
  const { logins } = useLoginIndex();
  const login = logins?.find(l => choice === "login/" + l.id + "/" + l.timestamp);
  const received = items.find(item => choice === item.id);
  const manual = choice === "new";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (manual) {
      const data = new FormData(form);
      send(async () => ({ label: String(data.get("label")), value: String(data.get("secret")) }));
    } else if (received) send(() => readItem(received.id));
    else if (login) send(async () => await withCurrentLogins(rows => {
      const row = rows.find(r => r.id === login.id && r.timestamp === login.timestamp);
      if (!row?.password) throw Error("Login changed");
      const site = loginSite(row.url);
      return { label: site.host ? site.site.slice(0, 100) : "Saved password", value: row.password };
    }));
  }
  return <form onSubmit={submit} className="space-y-3">
    <p className="hint">Same vault verified. Check the other panel’s Receive ID above before sending.</p>
    <label className="field">Secret to send
      <select className="rounded-lg border border-input bg-background p-2 w-full" value={choice}
        onChange={event => setChoice(event.target.value)}>
        <option value="new">New token or API key</option>
        {items.map(item => <option key={item.id} value={item.id}>Received · {item.label}</option>)}
        {logins?.filter(l => l.hasPassword).map(l => <option key={l.id} value={"login/" + l.id + "/" + l.timestamp}>
          Password · {l.url} · {l.username}</option>)}
      </select>
    </label>
    {manual && <>
      <label className="field">Label<Input name="label" required maxLength={100} placeholder="e.g. Staging API"/></label>
      <SecretInput id="transfer-token" name="secret" label="Token or API key" required maxLength={4096} />
    </>}
    {login && <p className="hint">Sends only the password and website label. Other account details stay here.</p>}
    {!manual && !login && !received && <p role="alert">This item changed. Select it again.</p>}
    <Button type="submit" disabled={!manual && !login && !received} className="w-full">Send secret</Button>
  </form>;
}
