import { useActorRef } from "@xstate/react";
import { useWorkflow } from "../hooks/useWorkflow";
import { primaryMachine, syncScheduleMachine } from "../machines/primary.machine";
import { replicate } from "../storage/replicate";
import { siteIcons } from "../utils/cloudItems";
import { SiteIcons, useIconAccess } from "../side_panel/siteIcons";
import { Notes } from "../side_panel/notes";
import { PageMessages } from "../side_panel/pageMessages";
import { SettingsGroup } from "../components/SettingsGroup";
import { SyncStatus } from "../components/SyncStatus";
// Load Sync with the panel so an open vault never requests obsolete storage chunks after a rebuild.
import Backups from "../storage/Backups";
import { BackupChecks } from "../storage/BackupChecks";
import { currentReport, lastCheck, problem, type VerificationState } from "../storage/verification";
import { CloudAccessForm, CloudSetup } from "../storage/CloudSetup";
import { providerName } from "../storage/types";
import { Contacts } from "../side_panel/contacts";
import { GenerateKeypair } from "../side_panel/generateKeypair";
import { contactData, contactMethod, displayFingerprint, trustLabel } from "../utils/contacts";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightLeft, CheckCircle2, Cloud, DatabaseBackup, Github, MonitorSmartphone, RefreshCw } from "lucide-react";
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
import { backupHealthField, sessionId, sessionExpired } from "../utils/localVault";
import { readPending } from "../utils/loginIndex";
import { createReceipt, factorWarnings, type Conflict } from "./history";

function Revision({ row }: { row: Cred }) {
  if (row.type === 4 || row.type === 5) return <details className="hint">
    <summary className="text-action">Review {row.type === 4 ? "note" : "site icon"} · {new Date(row.timestamp).toLocaleString()}</summary>
    {row.isDeleted ? <p>Deleted</p> : <>
      <p><bdi>{row.title}</bdi></p>
      {row.type === 4 ? <pre className="whitespace-pre-wrap break-all">{row.body}</pre> :
        <img alt="Site icon" width={32} height={32} src={row.body}/>}
    </>}
  </details>;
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
      {row.linkedSites?.map(site => <p key={site}>Additional website · <bdi>{site}</bdi></p>)}
      {row.otp && <p>{row.otp.type === "hotp" ? "HOTP · Next counter " + row.otp.counter : "TOTP"}</p>}
      {row.passkeys?.map(passkey => <p key={passkey.id}>Passkey · {passkey.rpId} · {passkey.id.slice(0, 8)}</p>)}
      {row.password && <details><summary>Show password</summary><code>{row.password}</code></details>}
    </details>}
  </div>;
}

const summary = (rows: Cred[]) => ({
  count: rows.length, icons: siteIcons(rows),
  removed: new Set(rows.flatMap(row => row.type === 5 && row.isDeleted ? [row.id] : [])),
});

export function GitHubDashboard() {
  const [config, , ready, failureReading] = useBrowserStoreLocal<Primary | null>(primaryField, null);
  const [health, saveHealth, healthReady, healthError] = useBrowserStoreLocal<VerificationState>(backupHealthField, {});
  const [interrupted, setInterrupted] = useState(0);
  const iconMode = useIconAccess();
  const [rows, , loaded, rowsError] = useStoreSelection(PENDING_CREDS, [], summary);
  const [, , , , , keys] = useCryptoKeyManager();
  const [view, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(0);
  const [state, transition, primary] = useWorkflow(primaryMachine);
  const clock = useActorRef(syncScheduleMachine);
  const mounted = useRef(true);
  const batches = useRef(new Set<() => void>());
  const [review, setReview] = useState<{ conflicts: Conflict[]; version: string } | null>(null);
  const moving = state.matches("moving");
  const busy = state.matches("syncing") || state.matches("disconnecting");
  const connected = !!config?.token && !moving;
  const needsUpgrade = !!config && !config.point.verified;
  const pending = (rows?.count ?? 0) - (config?.point.count ?? 0);
  useEffect(() => {
    mounted.current = true;
    const active = batches.current;
    return () => {
      mounted.current = false;
      for (const stop of active) stop();
      active.clear();
    };
  }, []);
  const sync = useCallback(async (resolve = false) => {
    if (!keys || !loaded || !connected || (resolve && !review)) return;
    const { choices } = primary.getSnapshot().context;
    if (!transition({ type: resolve ? "RESOLVE" : "SYNC" })) return;
    const choice = resolve && review ? {
      version: review.version,
      keep: Object.fromEntries(review.conflicts.map((row, i) => [row.id, choices[i]])),
    } : undefined;
    try {
      const result = await syncPrimary(keys, () => mounted.current, choice, (ids, hasBackups) => {
        if (!hasBackups || !mounted.current) return;
        const stop = replicate(keys, ids, interrupted => {
          batches.current.delete(stop);
          if (mounted.current) setInterrupted(interrupted ? Date.now() : 0);
        });
        batches.current.add(stop);
      });
      if (!mounted.current || !transition(result ? { type: "CONFLICT", count: result.conflicts.length } : { type: "SYNCED" })) return;
      setError("");
      setReview(result);
      if (!result) setChecked(Date.now());
    } catch (reason) {
      if (mounted.current && transition({ type: "FAILED" })) setError(failure(reason));
    }
  }, [keys, connected, loaded, primary, review, transition]);

  useEffect(() => {
    if (!connected || review) return;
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
  }, [sync, connected, review, clock]);

  useEffect(() => {
    clock.send({ type: pending > 0 ? "EDIT" : "CLEAN" });
  }, [rows, clock, sync, pending]);

  if (failureReading || rowsError || (ready && !config))
    return <p role="alert" className="page">Cannot open the vault. Check your local backup and reopen the panel.</p>;
  if (!config || !loaded || !keys) return <p role="status" className="page">Opening vault…</p>;
  const { repo } = config;
  const last = currentReport(health, config, pending);
  const automaticError = config.backups?.length && interrupted > (last?.time ?? 0)
    ? "Automatic verification was interrupted. Retry after sync." : "";
  const flagged = new Set(config.backups?.filter((copy, i) =>
    problem(last?.report.results[i + 1]) || lastCheck(health, config, copy.repo)?.needsDeep)
    .map(copy => copy.repo.branch));
  const behind = (config.backups ?? []).filter(copy =>
    flagged.has(copy.repo.branch) || copy.error || copy.point.digest !== config.point.digest);
  if (moving) return <CloudSetup moving cancel={() => { transition({ type: "RETURN" }); setChecked(0); setError(""); }} />;
  const target = repo.destination;
  const provider = providerName(target);
  const Icon = target ? Cloud : Github;
  const name = target ? repo.name : repo.owner + "/" + repo.name;
  const status = !connected ? "Disconnected" : busy ? (needsUpgrade ? "Updating GitHub storage…" : "Syncing…") :
    review ? "Needs review" : error ? "Sync paused" : needsUpgrade ? "Waiting to sync" :
    pending ? "Saved locally" : "Verified on " + provider;

  const tone = !connected ? "off" : busy ? "working" : review || error || needsUpgrade || pending ? "warning" : "active";

  async function saveReceipt() {
    if (!keys || !config || !primary.getSnapshot().matches("ready")) return;
    const started = sessionId();
    try {
      const receipt = await createReceipt(repo, keys, await readPending(), config.point);
      if (mounted.current && started === sessionId() && !sessionExpired())
        download(receipt, "keyvault-checkpoint-" + config.point.count + ".json");
    } catch (cause) { setError(failure(cause)); }
  }

  async function disconnect() {
    if (!transition({ type: "DISCONNECT" })) return;
    try {
      await changeAccess(null, () => mounted.current);
      transition({ type: "DISCONNECTED" }); setReview(null); setError("");
    } catch (reason) { transition({ type: "FAILED" }); setError(failure(reason)); }
  }

  return <>
    <Header github />
    <AutomaticPasskeys />
    {view !== "Sync" && <button className="flex items-center px-4 pt-3 gap-2 text-xs text-muted-foreground hover:text-violet-200"
      onClick={() => setView("Sync")}>
      <Icon size={14} /> {provider} · <span className={error || review || needsUpgrade || !connected ? "text-amber-300" : ""}>{status}</span>
      {behind.length > 0 && <span className="text-amber-300">· {flagged.size || behind.some(copy => copy.error) ? "Check backups" : "Backup pending"}</span>}
    </button>}
    {view === "Sync" ? <main className="page">
      <h1>Sync</h1>
      <SettingsGroup title={provider + " vault"} icon={Icon} defaultOpen
        detail={<SyncStatus tone={tone}>Primary · <span role="status">{status}</span></SyncStatus>}>
        <div className="rounded-lg bg-background p-3 space-y-1">
          <p className="font-medium break-all">{name}</p>
          <p className="hint">{target ? target.kind === "s3" ? "Signing region · " + target.region : "Hidden app data" : "Private repository · " + repo.branch}</p>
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
            <summary className="text-action">{target ? "Disconnect or update access" : "Disconnect or replace token"}</summary>
            <p>Disconnect stops sync and clears saved access from Keyvault. Local edits and remote files stay intact. Reconnect to resume sync.</p>
            <Button variant="outline" disabled={busy} onClick={disconnect}>Disconnect {provider}</Button>
          </details>
        </> : <>
          <p className="hint">Edits stay on this device. Reconnect {name} to resume.</p>
          {target ? <CloudAccessForm kind={target.kind} target={target} label={"Reconnect " + provider}
            onConnect={async (_, access, active) => { await changeAccess(access, active, keys); setError(""); }} /> :
          <Connect name={repo.name} onConnect={async ({token}) => { await changeAccess(token, () => mounted.current); setError(""); }} />}
        </>}
      </SettingsGroup>
      {review && <section className="surface space-y-3">
        <h2>Changes on two devices</h2>
        <p className="hint">Choose which version to use. Both versions stay in encrypted history.</p>
        {review.conflicts.map((c, index) => <div key={c.id} className="space-y-2">
          {(["local", "remote"] as const).map(side => <div key={side} className="rounded-lg p-3 bg-background space-y-2">
            <Revision row={c[side]}/>
            {factorWarnings(c, side).map((warning, index) =>
              <p className="hint text-amber-200" key={index}>{warning}</p>)}
            <Button size="sm" variant={state.context.choices[index] === side ? "default" : "secondary"} aria-pressed={state.context.choices[index] === side}
              disabled={busy} onClick={() => transition({ type: "CHOOSE", index, side })}>
              {state.context.choices[index] === side && <CheckCircle2 size={14}/>}{side === "local" ? "Keep this device" : "Keep " + provider + " version"}
            </Button>
          </div>)}
        </div>)}
        <Button disabled={!state.can({ type: "RESOLVE" })}
          onClick={() => sync(true)}>Resolve and sync</Button>
      </section>}
      <SettingsGroup title="Additional backups" icon={DatabaseBackup} detail={
        (["s3", "drive"] as const).map(kind => {
          const copies = config.backups?.filter(copy => copy.repo.destination?.kind === kind) ?? [];
          if (!copies.length && target?.kind === kind) return null;
          const name = kind === "s3" ? "S3" : "Google Drive";
          const problems = copies.filter(copy => copy.error || flagged.has(copy.repo.branch)).length;
          const pendingCopy = copies.some(copy => copy.point.digest !== config.point.digest);
          const state = !copies.length ? "Off" : problems ? "Needs attention" : !connected ? "Paused" : pendingCopy ? "Pending" : "Up to date";
          return <SyncStatus key={kind} tone={!copies.length ? "off" : problems || !connected || pendingCopy ? "warning" : "active"}>
            {name}{copies.length > 1 && " (" + copies.length + ")"} · {state}
          </SyncStatus>;
        })}>
        <Backups keys={keys} config={config} flagged={flagged} ready={connected && !busy && !review && !pending && !needsUpgrade && !error} />
      </SettingsGroup>
      <BackupChecks config={config} keys={keys} state={health} save={saveHealth} pending={pending}
        ready={healthReady && connected && !busy && !needsUpgrade}
        canUpdate={connected && !busy && !review && !pending && !needsUpgrade && !error}
        error={healthError ? "Could not read verification settings." : automaticError}/>
      <SettingsGroup title="Restore on another device" icon={MonitorSmartphone} detail="Sync connections and signed checkpoints">
        <p className="hint">To bring your primary and backups to another device, choose <strong>Settings → Import and export → Export sync connections</strong>. Keep the vault key separate. On the new device, choose <strong>Restore from connections file</strong> after local setup.</p>
        <p className="hint">Keep a signed checkpoint outside {provider}. On restore it detects missing or changed history through the saved revision. Save a new one after syncing important edits.</p>
        <Button variant="secondary" className="w-full" disabled={!loaded || busy || !!review || !!error || !connected || !!pending || !config.point.count || needsUpgrade}
          onClick={saveReceipt}>Download checkpoint</Button>
        {target ? <p className="hint">Keep your vault backup separately. Choose Use S3 or Google Drive → Restore with the original {target.kind === "s3" ? "bucket URL and region" : "Google account and app"}.</p> :
        <p className="hint">Download your private vault backup in Settings and keep it outside GitHub. In a new browser profile, choose Use GitHub → Restore and select this repository and the backup file.</p>}
      </SettingsGroup>
      <SettingsGroup title="Change primary storage" icon={ArrowRightLeft} detail="Move to S3 or Google Drive">
        <p className="hint">Sync first. Moving copies local history to a new destination. Other devices will keep using the old one.</p>
        <Button className="w-full" variant="secondary" disabled={busy || !!review || !!pending || needsUpgrade}
          onClick={() => transition({ type: "MOVE" })}>Move to S3 or Google Drive</Button>
      </SettingsGroup>
    </main> : view === "Secure notes" ? <Notes/> : view === "Page messages" ? <PageMessages github blocked={!!review?.conflicts.some(c => c.local.type === 3 || c.remote.type === 3)} /> :
      view === "Contacts" ? <Contacts github blocked={!!review?.conflicts.some(c => c.local.type === 3 || c.remote.type === 3)} /> :
      view === "Generate Keypair" ? <GenerateKeypair github /> :
      view === "Settings" ? <Settings github={{ repo: name, pending, status, provider }} /> :
      <SiteIcons.Provider value={rows && iconMode !== "hidden"
        ? { icons: rows.icons, removed: rows.removed, auto: iconMode === "automatic" } : undefined}>
        {view === "New Credential" ? <AddCred /> : view === "Edit Credential" ? <EditCred /> : <Credentials github />}
      </SiteIcons.Provider>}
  </>;
}
