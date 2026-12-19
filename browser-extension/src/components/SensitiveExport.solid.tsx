/** @jsxImportSource @solidjs/web */
import { mountSolid } from "./mountSolid";
import { createActor } from "xstate";
import { createWorkflow } from "./solidActor";
import { createSignal, onCleanup, Show } from "solid-js";
import { sensitiveExportMachine } from "../machines/credentials.machine";
import { exportSensitive, sessionId, vaultFrequency } from "../utils/localVault";
import { Button, Icon, SecretInput } from "./controls.solid";

export type Props = {
  qr?: boolean;
  csv?: boolean;
  connections?: boolean;
  disabled?: boolean;
  download?: () => void;
  prepare?: () => Promise<() => void>;
};

export function SensitiveExport(props: Props) {
  const [session, setSession] = createSignal<number>();
  const { state, transition } = createWorkflow(createActor(sensitiveExportMachine));
  const busy = () => state().matches("verifying");
  let attempt: symbol | undefined;
  const id = "authorize-" + crypto.randomUUID();
  const label = () => props.connections ? "Export sync connections" : props.qr ? "Show setup QR" : props.csv ? "Download CSV" : "Download vault backup";
  const action = () => props.qr ? "Verification" : "Download";
  const device = vaultFrequency() === "device";
  const disabled = () => props.disabled || (!props.download && !props.prepare);
  onCleanup(() => { attempt = undefined; });
  function cancel() {
    attempt = undefined;
    setSession(undefined);
    transition({ type: "CANCEL" });
  }
  return <Show when={session() !== undefined && session() === sessionId() && !disabled()} fallback={
    <Button variant={props.qr ? "ghost" : props.csv ? "outline" : "secondary"} class="w-full"
      disabled={disabled()} onClick={() => { cancel(); transition({ type: "OPEN" }); setSession(sessionId()); }}>
      <Icon name={props.qr ? "qr" : "download"} size={15}/>{label()}
    </Button>
  }>
    <form class="space-y-2" aria-label={label()}
    onKeyDown={event => { if (event.key === "Escape") cancel(); }}
    onSubmit={async event => {
      event.preventDefault();
      const started = session();
      const { download, prepare } = props;
      if (started === undefined || disabled() || attempt || !transition({ type: "SUBMIT" })) return;
      const form = event.currentTarget;
      const token = attempt = Symbol();
      const proof = device ? { deviceConfirmed: true as const } : { password: String(new FormData(form).get("password") ?? "") };
      form.reset();
      try {
        const active = () => attempt === token && form.isConnected && !disabled();
        await exportSensitive(started, proof, () => { if (active()) download?.(); }, prepare && (async () => {
          if (!active()) throw new Error("Cancelled");
          const release = await prepare();
          return () => { if (active()) release(); };
        }));
        if (attempt === token) { attempt = undefined; transition({ type: "DONE" }); setSession(undefined); }
      } catch {
        if (attempt !== token) return;
        attempt = undefined;
        transition({ type: "FAILED" });
      }
    }}>
    <p class="hint text-amber-200">{props.connections ? "Anyone with this file and your vault key can use the saved storage credentials." : props.qr ? "Anyone who scans this QR can generate your codes. Stop screen sharing first." : props.csv
      ? "Anyone with this CSV can read your passwords."
      : "Anyone with this key file and your encrypted records can read your vault."}</p>
    {device ? <p class="hint">This browser has no vault passphrase. Confirm only on a trusted device.</p> :
      <SecretInput id={id} label="Local vault passphrase" name="password" required autoFocus disabled={busy()} />}
    {state().matches("retry") && <p role="alert">{device ? action() + " failed. Reopen your vault and try again." :
      action() + " failed. Check your passphrase and try again."}</p>}
    <Button class="w-full" type="submit" disabled={busy()}>{busy() ? "Checking…" : props.qr ? "Reveal for 30 seconds" : "Confirm download"}</Button>
    <Button class="w-full" type="button" variant="ghost" onClick={cancel}>Cancel export</Button>
  </form>
  </Show>;
}

export const mountSensitiveExport = mountSolid<Props>(props => <SensitiveExport {...props()} />);
