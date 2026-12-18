import { useWorkflow } from "../hooks/useWorkflow";
import { backupMachine } from "../machines/backups.machine";
import { useState } from "react";
import { Button } from "../components/ui/button";
import { failure } from "../github/api";
import { createReceipt } from "../github/history";
import { backUp, removeCopy, type Primary, type BackupCopy } from "../github/storage";
import type { Keys } from "../sync/browserSync";
import { sessionExpired, sessionId } from "../utils/localVault";
import { readPending } from "../utils/loginIndex";
import { download } from "../utils/utility";
import { CloudAccessForm } from "./CloudSetup";
import { providerName, type Destination } from "./types";

function Copy({ copy, keys, current, flagged }: { flagged: boolean; copy: BackupCopy; keys: Keys; current: boolean }) {
  const [state, transition] = useWorkflow(backupMachine);
  const action = state.matches("idle") ? undefined : state.value;
  const [error, setError] = useState("");
  const target = copy.repo.destination!;
  const name = providerName(target);
  const id = copy.repo.branch;
  async function run(type: "COPY" | "CHECKPOINT" | "CONFIRM", task: (alive: () => boolean) => Promise<void>) {
    if (!transition({ type })) return;
    const started = sessionId();
    const active = () => sessionId() === started && !sessionExpired();
    setError("");
    try { await task(active); transition({ type: "DONE" }); }
    catch (reason) { transition({ type: "FAILED" }); setError(failure(reason)); }
  }
  return <article aria-label={name + " backup"} className="rounded-lg bg-background p-3 space-y-2">
    <div className="row">
      <h3 className="font-medium">{name}</h3>
      <span role="status" className={current && !copy.error && !flagged ? "text-xs text-emerald-300" : "text-xs text-amber-300"}>
        {action === "working" ? "Working…" : copy.error || flagged ? "Needs attention" : current ? "Up to date" : "Waiting"}
      </span>
    </div>
    <p className="hint break-all">{copy.repo.name}</p>
    <p className="hint">Revision {copy.point.count} · {new Date(copy.checked).toLocaleString()}</p>
    {flagged && !copy.error && <p className="hint text-amber-300">Open Verify backups to review this copy.</p>}
    {(error || copy.error) && <p role="alert">{error || copy.error}</p>}
    {copy.error && !action && <p className="hint">For expired credentials, choose Manage backup → Update access.</p>}
    {!action && <>
      <Button variant="secondary" className="w-full" onClick={() => run("COPY", active =>
        backUp(keys, { kind: "manual", id }, active))}>Back up now</Button>
      <details className="hint space-y-2">
        <summary className="text-action">Manage backup</summary>
        <Button variant="outline" className="w-full" disabled={!copy.point.count} onClick={() => run("CHECKPOINT", async active => {
          const rows = (await readPending()).slice(0, copy.point.count);
          const receipt = await createReceipt(copy.repo, keys, rows, copy.point);
          if (active()) download(receipt, "keyvault-" + target.kind + "-" + id.slice(0, 8) + "-" + copy.point.count + ".json");
        })}>Download backup checkpoint</Button>
        <Button variant="ghost" className="w-full" onClick={() => transition({ type: "RENEW" })}>Update access</Button>
        <Button variant="ghost" className="w-full text-rose-300" onClick={() => transition({ type: "REMOVE" })}>Remove backup</Button>
      </details>
    </>}
    {action === "renew" && <CloudAccessForm kind={target.kind} target={target} label="Verify and save"
      onConnect={async (_, access, active) => {
        await backUp(keys, { kind: "renew", access, id }, active);
        setError(""); transition({ type: "DONE" });
      }}/>}
    {action === "remove" && <>
      <p className="hint">Stop updates from this browser and forget its saved access. Files already uploaded stay in place.</p>
      <Button variant="outline" className="w-full" onClick={() => run("CONFIRM", active => removeCopy(keys, id, active))}>Stop backing up</Button>
    </>}
    {(action === "renew" || action === "remove") &&
      <Button variant="ghost" onClick={() => transition({ type: "CANCEL" })}>Cancel</Button>}
  </article>;
}

export default function Backups({ config, keys, ready, flagged }: { flagged: Set<string>; config: Primary; keys: Keys; ready: boolean }) {
  const [kind, setKind] = useState<Destination["kind"]>();
  return <>
    <p className="hint">{providerName(config.repo.destination)} stays primary. This browser automatically copies verified changes to each backup after sync. Backups never change your primary vault.</p>
    {config.backups?.map(copy => <Copy key={copy.repo.branch} copy={copy} keys={keys} flagged={flagged.has(copy.repo.branch)}
      current={copy.point.digest === config.point.digest}/>)}
    {config.backups?.length ? <p className="hint">Keep your vault key and each backup’s checkpoint separately. To recover, choose Use S3 or Google Drive → Restore in a new profile.</p> : null}
    {kind ? <>
      <h3 className="font-medium">{kind === "s3" ? "Add S3 backup" : "Add Google Drive backup"}</h3>
      <p className="hint">Use a separate location for this encrypted history, including deleted records. Keep the original vault key file.</p>
      <CloudAccessForm allowSetup kind={kind} label="Save and back up" disabled={!ready}
        onConnect={async (target, access, active) => {
          await backUp(keys, { kind: "add", target, access }, active);
          setKind(undefined);
        }}/>
      <Button variant="ghost" onClick={() => setKind(undefined)}>Cancel</Button>
    </> : <>
      <Button className="w-full" variant="secondary" disabled={!ready} onClick={() => setKind("s3")}>Add S3 backup</Button>
      <Button className="w-full" variant="secondary" disabled={!ready} onClick={() => setKind("drive")}>Add Google Drive backup</Button>
    </>}
    {!ready && <p className="hint">Finish syncing the primary vault before adding a backup.</p>}
  </>;
}
