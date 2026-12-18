import { Contacts } from "../side_panel/contacts";
import { GenerateKeypair } from "../side_panel/generateKeypair";
import { contactData, contactMethod, displayFingerprint, trustLabel } from "../utils/contacts";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Github, RefreshCw } from "lucide-react";
import { Header, type View } from "../components/header";
import { Button } from "../components/ui/button";
import { PENDING_CREDS, VIEW } from "../constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal, useStoreSelection } from "../hooks/useBrowserStore";
import { useCryptoKeyManager } from "../hooks/useCryptoKey";
import { AutomaticPasskeys } from "../side_panel/passkeys";
import { Credentials } from "../side_panel/credentials";
import { AddCred, EditCred } from "../side_panel/loginForm";
import { Settings } from "../side_panel/settings";
import type { Cred } from "../utils/credentials";
import { failure } from "./api";
import { Connect } from "./Connect";
import { changeAccess, primaryField, syncPrimary, type Primary } from "./storage";
import { download } from "../utils/utility";
import { sessionId, sessionExpired } from "../utils/localVault";
import { readPending } from "../utils/loginIndex";
import { createReceipt, factorWarnings, type Resolution, type Conflict } from "./history";

function Revision({ row }: { row: Cred }) {
  if (row.type === 3 && row.method === contactMethod) {
    const contact = contactData(row);
    return <div className="space-y-1">
      <p><bdi>{row.name}</bdi> · {trustLabel[contact.trust]}</p>
      <code className="text-xs">{displayFingerprint(row.address)}</code>
      <p className="hint">A contact kept after a conflict will be untrusted until you verify it again.</p>
    </div>;
  }
  return <div className="space-y-1">
    <p className="hint">{new Date(row.timestamp).toLocaleString()}</p>
    <p>{row.type === 0 ? row.url + (row.isDeleted ? " · Deleted" : " · " + row.username) : "Credential " + row.id}</p>
    {row.type === 0 && !row.isDeleted && <details className="hint">
      <summary className="text-action">Review login</summary>
      <p>{row.description}</p>
      {row.otp && <p>{row.otp.type === "hotp" ? "HOTP · Next counter " + row.otp.counter : "TOTP"}</p>}
      {row.passkeys?.map(passkey => <p key={passkey.id}>Passkey · {passkey.rpId} · {passkey.id.slice(0, 8)}</p>)}
      {row.password && <details><summary>Show password</summary><code>{row.password}</code></details>}
    </details>}
  </div>;
}

const summary = (rows: Cred[]) => ({ count: rows.length });

export function GitHubDashboard() {
  const [config, , ready, failureReading] = useBrowserStoreLocal<Primary | null>(primaryField, null);
  const [rows, , loaded, rowsError] = useStoreSelection(PENDING_CREDS, [], summary);
  const [, , , , , keys] = useCryptoKeyManager();
  const [view, setView] = useBrowserStore<View>(VIEW, "All Credentials");
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(0);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  const [review, setReview] = useState<{ conflicts: Conflict[]; version: string } | null>(null);
  const [keep, setKeep] = useState<Resolution["keep"]>({});
  const connected = !!config?.token;
  const needsUpgrade = !!config && !config.point.verified;
  const pending = (rows?.count ?? 0) - (config?.point.count ?? 0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const sync = useCallback(async (choice?: Resolution) => {
    if (!keys || !loaded || !connected || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const result = await syncPrimary(keys, () => mounted.current, choice);
      if (!mounted.current) return;
      setError("");
      setReview(result);
      setKeep({});
      if (!result) setChecked(Date.now());
    } catch (reason) {
      setError(failure(reason));
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [keys, connected, loaded]);

  useEffect(() => {
    if (!connected || review) return;
    const check = () => { if (!document.hidden) void sync(); };
    void sync();
    const timer = window.setInterval(check, 60000);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [sync, connected, review]);

  useEffect(() => {
    if (!connected || review || pending <= 0) return;
    const timer = window.setTimeout(() => void sync(), 900);
    return () => window.clearTimeout(timer);
  }, [rows, sync, pending, connected, review]);

  if (failureReading || rowsError || (ready && !config))
    return <p role="alert" className="page">Cannot open the GitHub vault. Check your local backup and reopen the panel.</p>;
  if (!config || !loaded || !keys) return <p role="status" className="page">Opening GitHub vault…</p>;
  const { repo } = config;
  const name = repo.owner + "/" + repo.name;
  const status = !connected ? "Disconnected" : busy ? (needsUpgrade ? "Updating GitHub storage…" : "Syncing…") :
    review ? "Needs review" : error ? "Sync paused" : needsUpgrade ? "Waiting to sync" :
    pending ? "Saved locally" : "Verified on GitHub";

  async function saveReceipt() {
    if (!keys || !config || running.current) return;
    const started = sessionId();
    try {
      const receipt = await createReceipt(repo, keys, await readPending(), config.point);
      if (mounted.current && started === sessionId() && !sessionExpired())
        download(receipt, "keyvault-checkpoint-" + config.point.count + ".json");
    } catch (cause) { setError(failure(cause)); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await changeAccess(null, () => mounted.current);
      setReview(null); setError("");
    } catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  }

  return <>
    <Header github />
    <AutomaticPasskeys />
    {view !== "Sync" && <button className="flex items-center px-4 pt-3 gap-2 text-xs text-muted-foreground hover:text-violet-200"
      onClick={() => setView("Sync")}>
      <Github size={14} /> GitHub · <span className={error || review || needsUpgrade || !connected ? "text-amber-300" : ""}>{status}</span>
    </button>}
    {view === "Sync" ? <main className="page">
      <h1>Sync</h1>
      <section className="surface space-y-3">
        <div className="row">
          <h2 className="flex items-center gap-2"><Github size={18} className="text-violet-300"/>GitHub vault</h2>
          <span className="hint">Primary storage</span>
        </div>
        <div className="rounded-lg bg-background p-3 space-y-1">
          <p className="font-medium">{name}</p>
          <p className="hint">Private repository · {repo.branch}</p>
          <p className={error || review || needsUpgrade || !connected ? "text-amber-300" : "text-emerald-300"} role="status">{status}</p>
          <p className="hint">{pending > 0 ? pending + (pending === 1 ? " local change waiting" : " local changes waiting") :
            "Last verified " + new Date(checked || config.checked).toLocaleString()}</p>
        </div>
        {error && <p role="alert">{error}</p>}
        {connected ? <>
          <p className="hint">{needsUpgrade
            ? "The first sync automatically converts older GitHub vaults to numbered batches. Use Keyvault 0.6.1 or later on every device."
            : "Your encrypted vault syncs after edits and checks for changes every minute while this panel is open and unlocked."}</p>
          <Button className="w-full" disabled={busy || !!review} onClick={() => sync()}><RefreshCw size={15}/>Sync now</Button>
          <details className="space-y-2 hint">
            <summary className="text-action">Disconnect or replace token</summary>
            <p>Disconnect removes this token from the browser. Local edits and the private repository stay intact. Reconnect to resume sync.</p>
            <Button variant="outline" disabled={busy} onClick={disconnect}>Disconnect GitHub</Button>
          </details>
        </> : <>
          <p className="hint">Edits stay on this device. Reconnect {name} to resume.</p>
          <Connect name={repo.name} onConnect={async ({token}) => { await changeAccess(token, () => mounted.current); setError(""); }} />
        </>}
      </section>
      {review && <section className="surface space-y-3">
        <h2>Changes on two devices</h2>
        <p className="hint">Choose which version to use. Both versions stay in encrypted history.</p>
        {review.conflicts.map(c => <div key={c.id} className="space-y-2">
          {(["local", "remote"] as const).map(side => <div key={side} className="rounded-lg p-3 bg-background space-y-2">
            <Revision row={c[side]}/>
            {factorWarnings(c, side).map((warning, index) =>
              <p className="hint text-amber-200" key={index}>{warning}</p>)}
            <Button size="sm" variant={keep[c.id] === side ? "default" : "secondary"} aria-pressed={keep[c.id] === side}
              onClick={() => setKeep({...keep, [c.id]: side})}>
              {keep[c.id] === side && <CheckCircle2 size={14}/>}{side === "local" ? "Keep this device" : "Keep GitHub version"}
            </Button>
          </div>)}
        </div>)}
        <Button disabled={busy || review.conflicts.some(c => !keep[c.id])}
          onClick={() => sync({version: review.version, keep})}>Resolve and sync</Button>
      </section>}
      <section className="surface space-y-2">
        <h2>Restore on another device</h2>
        <p className="hint">Keep a signed checkpoint outside GitHub. On restore it detects missing or changed history through the saved revision. Save a new one after syncing important edits.</p>
        <Button variant="secondary" className="w-full" disabled={!loaded || busy || !!review || !!error || !connected || !!pending || !config.point.count || needsUpgrade}
          onClick={saveReceipt}>Download checkpoint</Button>
        <p className="hint">Download your private vault backup in Settings and keep it outside GitHub. In a new browser profile, choose Use GitHub → Restore and select this repository and the backup file.</p>
      </section>
    </main> : view === "Contacts" ? <Contacts github blocked={!!review?.conflicts.some(c => c.local.type === 3 || c.remote.type === 3)} /> :
      view === "Generate Keypair" ? <GenerateKeypair github /> :
      view === "Settings" ? <Settings github={{ repo: name, pending, status }} /> : view === "New Credential" ? <AddCred /> :
      view === "Edit Credential" ? <EditCred /> : <Credentials github />}
  </>;
}
