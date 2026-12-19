/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, lazy, Loading, Show, untrack } from "solid-js";
import { createActor } from "xstate";
import { createOperation, createWorkflow } from "../components/solidActor";
import { mountSolid } from "../components/mountSolid";
import { cloudSetupMachine } from "../machines/cloudSetup.machine";
import { SensitiveExport } from "../components/SensitiveExport.solid";
import { Button, Icon, inputClass, SecretInput } from "../components/controls.solid";
import { createSessionGuard } from "../components/solidStore";
import { createSetupBackup, readBackup, readCheckpoint, type SetupProps } from "./setupSession";
import { failure } from "../github/api";
import { install } from "../github/storage";
import { createVaultBackup, type VaultBackup } from "../sync/vaultKeys";
import { download } from "../utils/utility";
import { driveScope, driveToken, google, hasDriveClient } from "./drive";
import { location } from "./objects";
import { grant } from "./provider";
import { bucket } from "./s3";
import { StorageError, type CloudAccess, type Destination } from "./types";

const S3Setup = lazy(() => import("./S3Setup.solid"));

type AccessProps = {
  allowSetup?: boolean;
  kind: Destination["kind"]; target?: Destination; label: string; disabled?: boolean;
  onConnect: (destination: Destination, access: CloudAccess, active: () => boolean) => Promise<void>;
};

export function CloudAccessForm(props: AccessProps) {
  const [cli, setCli] = createSignal(false);
  const s3 = untrack(() => props.kind === "s3");
  const target = untrack(() => props.target);
  const [url, setUrl] = createSignal(target?.kind === "s3" ? target.url : "");
  const [region, setRegion] = createSignal(target?.kind === "s3" ? target.region : "us-east-1");
  const [manual, setManual] = createSignal(!s3 && !hasDriveClient());
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const alive = createSessionGuard();
  const canProvision = () => s3 && props.allowSetup && !target && import.meta.env.MODE !== "firefox";

  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (props.disabled || !alive() || !begin()) return;
    setError("");
    const form = event.currentTarget;
    const values = new FormData(form);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    const active = () => alive() && form.isConnected;
    // Capture the setup revision before yielding to the browser permission prompt.
    const connect = props.onConnect;
    try {
      const endpoint = s3 ? bucket(url().trim(), region().trim()) : undefined;
      if (!await chrome.permissions.request(grant(endpoint?.url)))
        throw new StorageError("Allow access to this storage host to continue.");
      if (!active()) return;
      if (endpoint) {
        await connect(endpoint, { kind: "s3", id: field("id"), secret: field("secret"), session: field("session") }, active);
      } else {
        const access = { kind: "drive" as const, token: manual() ? field("token") : undefined };
        if (!manual()) await driveToken(true);
        if (!active()) return;
        const destination = target ?? { kind: "drive", account: await google(access, active).account() };
        if (active()) await connect(destination, access, active);
      }
    } catch (reason) { if (active()) setError(failure(reason)); }
    finally { done(); }
  }

  return <Show when={!cli()} fallback={<Loading fallback={<p role="status">Opening S3 setup…</p>}>
    <S3Setup close={() => setCli(false)} disabled={props.disabled} label={props.label} onConnect={props.onConnect}/>
  </Loading>}>
    <form class="space-y-3" onSubmit={submit}>
      {s3 ? <>
        {canProvision() && <Button class="w-full" type="button" variant="secondary" disabled={busy() || props.disabled}
          onClick={() => setCli(true)}>Set up with AWS CLI</Button>}
        <p class="hint">{canProvision() ? "Or enter a private bucket manually." : "Use a private bucket."} Use a dedicated path and keys limited to it.</p>
        <details class="hint space-y-2"><summary class="text-action">Required permissions</summary>
          <p>Allow GetObject and PutObject under keyvault-v1/ in that path. S3 may need ListBucket to recognize a new vault. The service must enforce If-Match and If-None-Match and return ETags.</p>
        </details>
        <label class="field">Bucket URL with optional prefix
          <input class={inputClass} type="url" required value={url()} disabled={busy() || !!target} placeholder="https://bucket.s3.us-east-1.amazonaws.com/vault"
            autocomplete="off" spellcheck={false} onInput={e => setUrl(e.currentTarget.value)} />
        </label>
        <label class="field">Signing region
          <input class={inputClass} required value={region()} disabled={busy() || !!target} onInput={e => setRegion(e.currentTarget.value)} />
        </label>
        <p class="hint">Keep this URL and region for restore. Check the host before granting access. It receives signed requests and any session token.</p>
        <SecretInput required id="cloud-id" name="id" label="Access key ID" disabled={busy()}/>
        <SecretInput required id="cloud-secret" name="secret" label="Secret access key" disabled={busy()}/>
        <SecretInput id="cloud-session" name="session" label="Session token (temporary keys only)" disabled={busy()}/>
      </> : <>
        <p class="hint">Keyvault stores encrypted files in hidden Drive app data. Restore needs the same Google account and Google Cloud project.</p>
        {hasDriveClient() && <label class="hint flex items-center gap-2">
          <input type="checkbox" checked={manual()} disabled={busy()} onChange={e => setManual(e.currentTarget.checked)}/>Use a temporary token</label>}
        {manual() ? <>
          <p class="hint">Use a temporary OAuth access token from your Drive project. When it expires, reconnect in Sync.</p>
          <details class="hint space-y-2">
            <summary class="text-action">How to get a token</summary>
            <p>Enable the Drive API in Google Cloud. Create a Desktop OAuth client and use it with Google’s OAuth tools to request only the scope below. Paste the access token here. Keep the client file and refresh token private.</p>
            <p>For automatic renewal, build Keyvault with a Chrome Extension OAuth client ID. See the user guide for setup.</p>
          </details>
          <code class="text-xs break-all">{driveScope}</code>
          <SecretInput required id="cloud-token" name="token" label="Drive access token" disabled={busy()}/>
        </> : <p class="hint">Continue to Google to allow access to Keyvault’s app data.</p>}
      </>}
      <p class="hint">Access settings are protected locally. Your provider can see file sizes and update times.</p>
      {error() && <p role="alert">{error()}</p>}
      <Button class="w-full" type="submit" disabled={busy() || props.disabled}>{busy() ? "Checking storage…" : props.label}</Button>
    </form>
  </Show>;
}

export function CloudSetup(props: SetupProps) {
  const moving = untrack(() => props.moving);
  const actor = createActor(cloudSetupMachine, { input: { moving } });
  const { state, transition } = createWorkflow(actor);
  const active = createSessionGuard();
  const kind = () => state().context.kind;
  const restore = () => state().context.mode === "restore";
  const busy = () => !state().matches("editing");
  const [candidate, setCandidate] = createSignal<VaultBackup>();
  const [receipt, setReceipt] = createSignal<File>();
  const name = () => kind() === "s3" ? "S3" : "Google Drive";
  const backup = createSetupBackup(moving, candidate);

  function save(key: VaultBackup) {
    if (!active()) return;
    download(key, "keyvault_backup.json");
    transition({ type: "DOWNLOADED" });
  }
  async function prepare() {
    if (!transition({ type: "PREPARE" })) return;
    try {
      const key = backup() ?? await createVaultBackup();
      if (active()) { setCandidate(key); save(key); }
    } catch { transition({ type: "INVALID" }); }
  }
  async function read(file?: File) {
    if (!transition({ type: file ? "READ" : "CLEAR" })) return;
    setCandidate(undefined);
    if (!file) return;
    try {
      const selected = await readBackup(file, active);
      if (active() && transition({ type: "VALIDATED" })) setCandidate(selected);
    } catch { transition({ type: "INVALID" }); }
  }
  const connect = createMemo<AccessProps["onConnect"]>(() => {
    const snapshot = state();
    const key = backup();
    const proof = receipt();
    return async (target, access, alive) => {
      if (!active() || !alive() || !key || key !== backup() || snapshot !== actor.getSnapshot() ||
          !transition({ type: "CONNECT" })) throw new StorageError("Setup changed. Review your choices and connect again.");
      try {
        const checkpoint = await readCheckpoint(proof);
        const repo = await location(target);
        if (!alive() || !active()) return;
        await install(snapshot.context.mode, repo, access, key, alive, checkpoint);
        if (active() && transition({ type: "INSTALLED" })) props.cancel();
      } catch (reason) {
        transition({ type: "FAILED" });
        throw reason;
      }
    };
  });
  return <main class="page mx-auto max-w-md">
    <button class="text-action flex gap-1 items-center" disabled={busy()} onClick={props.cancel}><Icon name="back" size={15}/>Back</button>
    <h1 class="flex gap-2 items-center"><Icon name="cloud" size={22}/>{moving ? "Move vault" : "Cloud storage"}</h1>
    <div class="grid grid-cols-2 gap-2">{(["s3","drive"] as const).map(option =>
      <Button disabled={busy()} aria-pressed={option === kind()} variant={option === kind() ? "default" : "secondary"}
        onClick={() => { if (kind() !== option) { setReceipt(undefined); transition({ type: "PROVIDER", kind: option }); } }}>{option === "s3" ? "S3 compatible" : "Google Drive"}</Button>)}</div>
    <section class="surface space-y-3">
      {moving ? <p class="hint">Copy this browser’s history to a new location. Sync here will switch to {name()}. Other devices and old copies stay in place. Wallet-only contacts stay local.</p> :
        <div class="grid grid-cols-2 gap-2">{[false,true].map(value =>
          <Button disabled={busy()} aria-pressed={value === restore()} variant={value === restore() ? "default" : "ghost"}
            onClick={() => {
              if (restore() === value) return;
              setCandidate(undefined); setReceipt(undefined);
              transition({ type: "MODE", mode: value ? "restore" : "create" });
            }}>{value ? "Restore" : "Create"}</Button>)}</div>}
      <h2>{restore() ? "1. Open your vault backup" : "1. Save your vault key"}</h2>
      {restore() ? <>
        <label class="field">Vault backup
          <input class={inputClass} type="file" disabled={busy()} onChange={e => void read(e.currentTarget.files?.[0])} />
        </label>
        <Show keyed when={kind()}>{provider => <label class="field" for={provider + "-checkpoint"}>Signed checkpoint (optional)
          <input class={inputClass} id={provider + "-checkpoint"} type="file" disabled={!state().can({ type: "CHECKPOINT", choice: "selected" })} onChange={e => {
            const file = e.currentTarget.files?.[0];
            if (transition({ type: "CHECKPOINT", choice: file ? "selected" : "missing" })) setReceipt(file);
          }}/>
        </label>}</Show>
        {!receipt() && <label class="hint flex gap-2 items-start"><input type="checkbox" disabled={!state().can({ type: "CHECKPOINT", choice: "skipped" })} checked={state().context.checkpoint === "skipped"}
          onChange={e => transition({ type: "CHECKPOINT", choice: e.currentTarget.checked ? "skipped" : "missing" })}/>Restore without a checkpoint. An older copy could be missing recent changes.</label>}
      </> : <>
        <p class="hint">Keep this private key separate from storage. You need it to restore, even if you remember your passphrase.</p>
        {moving ? <SensitiveExport disabled={!backup() || busy()} download={() => backup() && save(backup()!)}/> :
          <Button class="w-full" variant="secondary" disabled={busy()} onClick={prepare}><Icon name="download" size={15}/>Download vault backup</Button>}
        {state().context.keyReady && <p class="hint" role="status">Download requested. Check that you have the file before continuing.</p>}
      </>}
      {state().context.error && <p role="alert">{state().context.error}</p>}
    </section>
    <section class="surface space-y-3">
      <h2>2. Connect {name()}</h2>
      <Show keyed when={kind()}>{provider => <Show keyed when={state().context.mode}>{mode =>
        <CloudAccessForm allowSetup={mode !== "restore"} kind={provider} disabled={!backup() || !state().can({ type: "CONNECT" })}
          label={moving ? "Move to " + name() : restore() ? "Restore from " + name() : "Create " + name() + " vault"}
          onConnect={connect()}/>}
      </Show>}</Show>
    </section>
  </main>;
}

export const mountCloudSetup = mountSolid<SetupProps>(props => <CloudSetup {...props()} />);
