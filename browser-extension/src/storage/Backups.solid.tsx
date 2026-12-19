/** @jsxImportSource @solidjs/web */
import { createActor } from "xstate";
import { createEffect, createSignal, createUniqueId, For, Show } from "solid-js";
import { createWorkflow } from "../components/solidActor";
import { backupMachine } from "../machines/backups.machine";
import { focusCancel } from "../components/panelFocus";
import { Button } from "../components/controls.solid";
import { failure } from "../github/api";
import { createReceipt } from "../github/history";
import { backUp, removeCopy, type Primary, type BackupCopy } from "../github/storage";
import type { Keys } from "../sync/browserSync";
import { createSessionGuard } from "../components/solidStore";
import { readPending } from "../utils/loginIndex";
import { download } from "../utils/utility";
import { CloudAccessForm } from "./CloudSetup.solid";
import { locationLabel, providerName, type Destination } from "./types";

function Copy(props: {
  flagged: boolean; copy: BackupCopy; keys: Keys; current: boolean; label: string; onRemoved: () => void;
}) {
  const { state, transition } = createWorkflow(createActor(backupMachine));
  const action = () => state().matches("idle") ? undefined : state().value;
  const [error, setError] = createSignal("");
  const active = createSessionGuard();
  const id = () => props.copy.repo.branch;
  const target = () => props.copy.repo.destination!;
  const name = () => providerName(target()) + " " + props.label;
  const prefix = createUniqueId();
  const context = [prefix + "-name", prefix + "-destination", prefix + "-status"].join(" ");
  const warning = context + " " + prefix + "-warning";
  let trigger!: HTMLButtonElement;
  let cancel!: HTMLButtonElement;
  let review!: HTMLDivElement;
  let returning = false;
  createEffect(action, step => {
    if (step === "remove") focusCancel(cancel, review);
    else if (returning && trigger.isConnected) {
      trigger.closest("details")!.open = true;
      trigger.focus();
    }
    returning = false;
  });
  function cancelRemoval() {
    returning = transition({ type: "CANCEL" });
  }

  async function run(type: "COPY" | "CHECKPOINT" | "CONFIRM", task: (alive: () => boolean) => Promise<void>) {
    if (!active() || !transition({ type })) return;
    setError("");
    try {
      await task(active);
      if (active()) transition({ type: "DONE" });
    } catch (reason) {
      if (!active()) return;
      if (type === "CONFIRM" && document.activeElement === document.body) returning = true;
      transition({ type: "FAILED" });
      setError(failure(reason));
    }
  }
  return <article aria-labelledby={prefix + "-name"} class="rounded-lg bg-background p-3 space-y-2">
    <div class="row">
      <h3 id={prefix + "-name"} class="font-medium">{name()}</h3>
      <span id={prefix + "-status"} role="status" class={target().kind === "s3" && props.current && !props.copy.error && !props.flagged ? "text-xs text-emerald-300" : "text-xs text-amber-300"}>
        {target().kind === "drive" ? "Unavailable" : action() === "working" ? "Working…" : props.copy.error || props.flagged ? "Needs attention" : props.current ? "Up to date" : "Waiting"}
      </span>
    </div>
    <p id={prefix + "-destination"} class="hint break-all">{props.copy.repo.name}</p>
    <p class="hint">Revision {props.copy.point.count} · {new Date(props.copy.checked).toLocaleString()}</p>
    {props.flagged && !props.copy.error && <p class="hint text-amber-300">Open Verify backups to review this copy.</p>}
    {(error() || props.copy.error) && <p role="alert">{error() || props.copy.error}</p>}
    {target().kind === "drive" && <p class="hint">This preview backup has stopped. Verify another copy before removing this connection. Remote files stay in place.</p>}
    {target().kind === "s3" && props.copy.error && !action() && <p class="hint">For expired credentials, choose Manage backup → Update access.</p>}
    {!action() && <>
      {target().kind === "s3" && <Button aria-describedby={context} variant="secondary" class="w-full" onClick={() => run("COPY", active =>
        backUp(props.keys, { kind: "manual", id: id() }, active))}>Back up now</Button>}
      <details class="hint space-y-2">
        <summary aria-describedby={context} class="text-action leading-6">Manage backup</summary>
        <Button aria-describedby={context} variant="outline" class="w-full" disabled={!props.copy.point.count} onClick={() => run("CHECKPOINT", async active => {
          const { copy, keys } = props;
          const rows = (await readPending()).slice(0, copy.point.count);
          if (!active()) return;
          const receipt = await createReceipt(copy.repo, keys, rows, copy.point);
          if (active()) download(receipt, "keyvault-" + copy.repo.destination!.kind + "-" + copy.repo.branch.slice(0, 8) + "-" + copy.point.count + ".json");
        })}>Download backup checkpoint</Button>
        {target().kind === "s3" && <Button aria-describedby={context} variant="ghost" class="w-full" onClick={() => transition({ type: "RENEW" })}>Update access</Button>}
        <Button ref={node => { trigger = node; }} aria-describedby={context} variant="ghost" class="w-full text-rose-300"
          onClick={() => transition({ type: "REMOVE" })}>Remove backup</Button>
      </details>
    </>}
    {action() === "renew" && <>
      <CloudAccessForm kind={target().kind} target={target()} label="Verify and save" describedBy={context}
        onConnect={async (_, access, active) => {
          await backUp(props.keys, { kind: "renew", access, id: id() }, active);
          setError(""); transition({ type: "DONE" });
        }}/>
      <Button aria-describedby={context} variant="ghost" onClick={() => transition({ type: "CANCEL" })}>Cancel</Button>
    </>}
    {action() === "remove" && <div ref={node => { review = node; }} class="space-y-2" onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      cancelRemoval();
    }}>
      <p id={prefix + "-warning"} class="hint">Stop updates from this browser and forget its saved access. Files already uploaded stay in place.</p>
      <Button ref={node => { cancel = node; }} aria-describedby={warning} variant="ghost" class="w-full" onClick={cancelRemoval}>Cancel</Button>
      <Button aria-describedby={warning} variant="outline" class="w-full" onClick={() => run("CONFIRM", async active => {
        await removeCopy(props.keys, id(), active);
        props.onRemoved();
      })}>Stop backing up</Button>
    </div>}
  </article>;
}

export default function Backups(props: { flagged: Set<string>; config: Primary; keys: Keys; ready: boolean }) {
  const [kind, setKind] = createSignal<Destination["kind"]>();
  let intro!: HTMLParagraphElement;
  let add: HTMLButtonElement | undefined;
  function afterRemoval() {
    // The removed card is gone. Do not steal focus after navigation or a slow write.
    if (document.activeElement !== document.body || !intro.isConnected) return;
    const next = add?.isConnected && !add.disabled ? add : intro;
    next.focus();
  }
  return <>
    <p ref={node => { intro = node; }} tabindex={-1} class="hint">{providerName(props.config.repo.destination)} stays primary. This browser automatically copies verified changes to each backup after sync. Backups never change your primary vault.</p>
    <For each={props.config.backups} keyed={copy => copy.repo.branch}>{(copy, index) =>
      <Copy copy={copy()} keys={props.keys} label={locationLabel(index() + 1, props.config.backups!.length)}
        onRemoved={afterRemoval} flagged={props.flagged.has(copy().repo.branch)}
        current={copy().point.digest === props.config.point.digest}/>}
    </For>
    {props.config.backups?.length ? <p class="hint">Keep your vault key and each backup’s checkpoint separately. To recover, choose Use S3 → Restore in a new profile.</p> : null}
    <Show keyed when={kind()}>{provider => <>
      <h3 class="font-medium">Add S3 backup</h3>
      <p class="hint">Use a separate location for this encrypted history, including deleted records. Keep the original vault key file.</p>
      <CloudAccessForm kind={provider} label="Save and back up" disabled={!props.ready}
        onConnect={async (target, access, active) => {
          await backUp(props.keys, { kind: "add", target, access }, active);
          setKind(undefined);
        }}/>
      <Button variant="ghost" onClick={() => setKind(undefined)}>Cancel</Button>
    </>}</Show>
    <Show when={!kind()}>
      <Button ref={node => { add = node; }} class="w-full" variant="secondary" disabled={!props.ready} onClick={() => setKind("s3")}>Add S3 backup</Button>
    </Show>
    {!props.ready && <p class="hint">Finish syncing the primary vault before adding a backup.</p>}
  </>;
}
