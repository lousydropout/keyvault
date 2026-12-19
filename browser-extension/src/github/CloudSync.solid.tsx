/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SnapshotFrom, EventFrom } from "xstate";
import type { primaryMachine } from "../machines/primary.machine";
import { mountSolid } from "../components/mountSolid";
import { SettingsGroup } from "../components/SettingsGroup.solid";
import { SyncStatus } from "../components/SyncStatus.solid";
import { Button, Icon } from "../components/controls.solid";
import type { StorageSetter } from "../hooks/useBrowserStore";
import type { Keys } from "../sync/browserSync";
import type { Cred } from "../utils/credentials";
import { contactData, contactMethod, displayFingerprint, trustLabel } from "../utils/contacts";
import { factorWarnings, type Conflict } from "./history";
import { changeAccess, type Primary } from "./storage";
import { Connect } from "./Connect.solid";
import Backups from "../storage/Backups.solid";
import { BackupChecks } from "../storage/BackupChecks.solid";
import { CloudAccessForm } from "../storage/CloudSetup.solid";
import type { VerificationState } from "../storage/verification";

type Props = {
  config: Primary; keys: Keys; health: VerificationState; saveHealth: StorageSetter<VerificationState>;
  healthReady: boolean; healthMessage: string; flagged: Set<string>;
  provider: string; name: string; status: string; checked: number; pending: number;
  busy: boolean; connected: boolean; needsUpgrade: boolean; error: string;
  state: SnapshotFrom<typeof primaryMachine>; review: { conflicts: Conflict[]; version: string } | null;
  transition: (event: EventFrom<typeof primaryMachine>) => boolean;
  sync: (resolve?: boolean) => Promise<void>; disconnect: () => Promise<void>;
  saveReceipt: () => Promise<void>; clearError: () => void;
};

function Review(props: { label: string; children: JSX.Element }) {
  const [visible, setVisible] = createSignal(false);
  return <details class="hint" onToggle={e => setVisible(e.currentTarget.open)}>
    <summary class="text-action">{props.label}</summary>
    <Show when={visible()}>{props.children}</Show>
  </details>;
}

function Revision({ row }: { row: Cred }) {
  if (row.type === 4 || row.type === 5) return <Review
    label={"Review " + (row.type === 4 ? "note" : "site icon") + " · " + new Date(row.timestamp).toLocaleString()}>
    {row.isDeleted ? <p>Deleted</p> : <>
      <p><bdi>{row.title}</bdi></p>
      {row.type === 4 ? <pre class="whitespace-pre-wrap break-all">{row.body}</pre> :
        <img alt="Site icon" width={32} height={32} src={row.body}/>}
    </>}
  </Review>;
  if (row.type === 3 && row.method === contactMethod) {
    const contact = contactData(row);
    return <div class="space-y-1">
      <p><bdi>{row.name}</bdi> · {trustLabel[contact.trust]}</p>
      <code class="text-xs">{displayFingerprint(row.address)}</code>
      <p class="hint">A contact kept after a conflict will be untrusted until you verify it again.</p>
    </div>;
  }
  return <div class="space-y-1">
    <p class="hint">{new Date(row.timestamp).toLocaleString()}</p>
    <p>{row.type === 0 ? row.url + (row.isDeleted ? " · Deleted" : " · " + row.username) : "Credential " + row.id}</p>
    {row.type === 0 && !row.isDeleted && <Review label="Review login">
      <p>{row.description}</p>
      {row.linkedSites?.map(site => <p>Additional website · <bdi>{site}</bdi></p>)}
      {row.otp && <p>{row.otp.type === "hotp" ? "HOTP · Next counter " + row.otp.counter : "TOTP"}</p>}
      {row.passkeys?.map(passkey => <p>Passkey · {passkey.rpId} · {passkey.id.slice(0, 8)}</p>)}
      {row.password && <Review label="Show password"><code>{row.password}</code></Review>}
    </Review>}
  </div>;
}

function Conflicts(props: Props) {
  return <section class="surface space-y-3">
    <h2>Changes on two devices</h2>
    <p class="hint">Choose which version to use. Both versions stay in encrypted history.</p>
    <For each={props.review?.conflicts}>{(conflict, index) => <div class="space-y-2">
      <For each={["local", "remote"] as const}>{side => {
        const chosen = () => props.state.context.choices[index()] === side;
        return <div class="rounded-lg p-3 bg-background space-y-2">
          <Revision row={conflict[side]}/>
          {factorWarnings(conflict, side).map(warning => <p class="hint text-amber-200">{warning}</p>)}
          <Button size="sm" variant={chosen() ? "default" : "secondary"} aria-pressed={chosen()}
            disabled={props.busy} onClick={() => props.transition({ type: "CHOOSE", index: index(), side })}>
            {chosen() && <Icon name="check" size={14}/>}{side === "local" ? "Keep this device" : "Keep " + props.provider + " version"}
          </Button>
        </div>;
      }}</For>
    </div>}</For>
    <Button disabled={!props.state.can({ type: "RESOLVE" })} onClick={() => props.sync(true)}>Resolve and sync</Button>
  </section>;
}

function BackupSummary(props: Props) {
  return <>{(["s3", "drive"] as const).map(kind => {
    const copies = props.config.backups?.filter(copy => copy.repo.destination?.kind === kind) ?? [];
    if (!copies.length && (kind === "drive" || props.config.repo.destination?.kind === kind)) return null;
    const name = kind === "s3" ? "S3" : "Google Drive";
    const problems = kind === "drive" || copies.some(copy => copy.error || props.flagged.has(copy.repo.branch));
    const pending = copies.some(copy => copy.point.digest !== props.config.point.digest);
    const state = kind === "drive" ? "Unavailable" : !copies.length ? "Off" : problems ? "Needs attention" : !props.connected ? "Paused" : pending ? "Pending" : "Up to date";
    return <SyncStatus tone={!copies.length ? "off" : problems || !props.connected || pending ? "warning" : "active"}>
      {name}{copies.length > 1 && " (" + copies.length + ")"} · {state}
    </SyncStatus>;
  })}</>;
}

export function CloudSync(props: Props) {
  const target = () => props.config.repo.destination;
  const tone = () => !props.connected ? "off" : props.busy ? "working" :
    props.review || props.error || props.needsUpgrade || props.pending ? "warning" : "active";
  const canUpdate = createMemo(() => props.connected && !props.busy && !props.review &&
    !props.pending && !props.needsUpgrade && !props.error);
  return <main class="page">
    <h1>Sync</h1>
    <SettingsGroup title={props.provider + " vault"} icon={target() ? "cloud" : "github"} defaultOpen
      detail={<SyncStatus tone={tone()}>Primary · <span role="status">{props.status}</span></SyncStatus>}>
      <div class="rounded-lg bg-background p-3 space-y-1">
        <p class="font-medium break-all">{props.name}</p>
        <p class="hint">{props.config.repo.destination?.kind === "s3" ? "Signing region · " + props.config.repo.destination.region :
          target() ? "Hidden app data" : "Private repository · " + props.config.repo.branch}</p>
        <p class="hint">{props.pending > 0 ? props.pending + (props.pending === 1 ? " local change waiting" : " local changes waiting") :
          "Last verified " + new Date(props.checked || props.config.checked).toLocaleString()}</p>
      </div>
      {props.error && <p role="alert">{props.error}</p>}
      {target()?.kind === "drive" ? <p role="alert">Drive sync is unavailable in this version. Save your vault key and a local export before moving to S3. Keep the original browser profile.</p> : props.connected ? <>
        <p class="hint">{props.needsUpgrade
          ? "The first sync automatically converts older GitHub vaults to numbered batches. Use Keyvault 0.6.1 or later on every device."
          : "Your encrypted vault syncs after edits and checks for changes every minute while this panel is open and unlocked."}</p>
        <Button class="w-full" disabled={props.busy || !!props.review} onClick={() => props.sync()}><Icon name="refresh" size={15}/>Sync now</Button>
        <details class="space-y-2 hint">
          <summary class="text-action">{target() ? "Disconnect or update access" : "Disconnect or replace token"}</summary>
          <p>Disconnect stops sync and clears saved access from Keyvault. Local edits and remote files stay intact. Reconnect to resume sync.</p>
          <Button variant="outline" disabled={props.busy} onClick={props.disconnect}>Disconnect {props.provider}</Button>
        </details>
      </> : <>
        <p class="hint">Edits stay on this device. Reconnect {props.name} to resume.</p>
        {target() ? <CloudAccessForm kind={target()!.kind} target={target()} label={"Reconnect " + props.provider}
          onConnect={async (_, access, active) => { await changeAccess(access, active, props.keys); props.clearError(); }} /> :
        <Connect name={props.config.repo.name} onConnect={async ({token}, active) => {
          await changeAccess(token, active); props.clearError();
        }} />}
      </>}
    </SettingsGroup>
    <Show when={props.review}><Conflicts {...props}/></Show>
    <SettingsGroup title="Additional backups" icon="database" detail={<BackupSummary {...props}/>}>
      <Backups keys={props.keys} config={props.config} flagged={props.flagged} ready={canUpdate()} />
    </SettingsGroup>
    <BackupChecks config={props.config} keys={props.keys} state={props.health} save={props.saveHealth} pending={props.pending}
      ready={props.healthReady && props.connected && !props.busy && !props.needsUpgrade}
      canUpdate={canUpdate()} error={props.healthMessage}/>
    <SettingsGroup title="Restore on another device" icon="monitor" detail="Sync connections and signed checkpoints">
      <p class="hint">To bring your primary and backups to another device, choose <strong>Settings → Import and export → Export sync connections</strong>. Keep the vault key separate. On the new device, choose <strong>Restore from connections file</strong> after local setup.</p>
      <p class="hint">Keep a signed checkpoint outside {props.provider}. On restore it detects missing or changed history through the saved revision. Save a new one after syncing important edits.</p>
      <Button variant="secondary" class="w-full" disabled={!canUpdate() || !props.config.point.count}
        onClick={props.saveReceipt}>Download checkpoint</Button>
      {target() ? <p class="hint">{target()?.kind === "s3" ? "Keep your vault backup separately. Choose Use S3 → Restore with the original bucket URL and region." : "This preview provider is unavailable. Keep your original vault key and checkpoint."}</p> :
      <p class="hint">Download your private vault backup in Settings and keep it outside GitHub. In a new browser profile, choose Use GitHub → Restore and select this repository and the backup file.</p>}
    </SettingsGroup>
    <SettingsGroup title="Change primary storage" icon="swap" detail="Move to S3">
      <p class="hint">Sync first. Moving copies local history to a new destination. Other devices will keep using the old one.</p>
      <Button class="w-full" variant="secondary" disabled={props.busy || !!props.review || !!props.pending || props.needsUpgrade}
        onClick={() => props.transition({ type: "MOVE" })}>Move to S3</Button>
    </SettingsGroup>
  </main>;
}

export const mountCloudSync = mountSolid<Props>(props => <CloudSync {...props()} />);
