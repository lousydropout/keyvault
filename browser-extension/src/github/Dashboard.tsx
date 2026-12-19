import { useActorRef } from "@xstate/react";
import { useWorkflow } from "../hooks/useWorkflow";
import { primaryMachine, syncScheduleMachine } from "../machines/primary.machine";
import { replicate } from "../storage/replicate";
import { siteIcons } from "../utils/cloudItems";
import { SiteIcons, useIconAccess } from "@/hooks/useSiteIcons";
import { Notes } from "../side_panel/notes";
import { PageMessages } from "../side_panel/pageMessages";
import { SolidScreen } from "../components/SolidScreen";
import { mountCloudSync } from "./CloudSync.solid";
import { currentReport, lastCheck, problem, type VerificationState } from "../storage/verification";
import { CloudSetup } from "../storage/CloudSetup";
import { providerName } from "../storage/types";
import { Contacts } from "../side_panel/contacts";
import { GenerateKeypair } from "../side_panel/generateKeypair";
import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, Github } from "lucide-react";
import type { View } from "../components/header";
import { mountHeader } from "../components/header.solid";
import { PENDING_CREDS, VIEW } from "../constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal, useStoreSelection } from "../hooks/useBrowserStore";
import { useCryptoKeyManager } from "../hooks/useCryptoKey";
import { AutomaticPasskeys } from "../side_panel/passkeys";
import { Credentials } from "../side_panel/credentials";
import { AddCred, EditCred } from "../side_panel/loginForm";
import { Settings } from "../side_panel/settings";
import type { Cred } from "../utils/credentials";
import { failure } from "./api";
import { changeAccess, primaryField, syncPrimary, type Primary } from "./storage";
import { download } from "../utils/utility";
import { backupHealthField, sessionId, sessionExpired } from "../utils/localVault";
import { readPending } from "../utils/loginIndex";
import { createReceipt, type Conflict } from "./history";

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
    <SolidScreen mount={mountHeader} props={{ github: true, view, setView }} />
    <AutomaticPasskeys />
    {view !== "Sync" && <button className="flex items-center px-4 pt-3 gap-2 text-xs text-muted-foreground hover:text-violet-200"
      onClick={() => setView("Sync")}>
      <Icon size={14} /> {provider} · <span className={error || review || needsUpgrade || !connected ? "text-amber-300" : ""}>{status}</span>
      {behind.length > 0 && <span className="text-amber-300">· {flagged.size || behind.some(copy => copy.error) ? "Check backups" : "Backup pending"}</span>}
    </button>}
    {view === "Sync" ? <SolidScreen key={config.vault + "/" + repo.branch} mount={mountCloudSync} props={{
      config, keys, health, saveHealth, healthReady, flagged, provider, name, checked, status, pending, state,
      busy, connected, needsUpgrade, error, review, sync, transition, saveReceipt, disconnect,
      healthMessage: healthError ? "Could not read verification settings." : automaticError || "",
      clearError: () => setError(""),
    }} /> : view === "Secure notes" ? <Notes/> : view === "Page messages" ? <PageMessages github blocked={!!review?.conflicts.some(c => c.local.type === 3 || c.remote.type === 3)} /> :
      view === "Contacts" ? <Contacts github blocked={!!review?.conflicts.some(c => c.local.type === 3 || c.remote.type === 3)} /> :
      view === "Generate Keypair" ? <GenerateKeypair github /> :
      view === "Settings" ? <Settings github={{ repo: name, pending, status, provider }} /> :
      <SiteIcons.Provider value={rows && iconMode !== "hidden"
        ? { icons: rows.icons, removed: rows.removed, auto: iconMode === "automatic" } : undefined}>
        {view === "New Credential" ? <AddCred /> : view === "Edit Credential" ? <EditCred /> : <Credentials github />}
      </SiteIcons.Provider>}
  </>;
}
