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
  const warningId = id + "-warning";
  const errorId = id + "-error";
  const label = () => props.connections ? "Export sync connections" : props.qr ? "Show setup QR" : props.csv ? "Download CSV" : "Download vault backup";
  const action = () => props.qr ? "Verification" : "Download";
  const device = vaultFrequency() === "device";
  const disabled = () => props.disabled || (!props.download && !props.prepare);
  const open = () => session() !== undefined && session() === sessionId() && !disabled();
  const [opening, setOpening] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const shouldRestoreFocus = () => !device && document.hasFocus() &&
    (document.activeElement === document.body || document.activeElement === trigger);
  // Opening the form or disabling its controls during verification can drop
  // focus. Don't override a move to Cancel or a different window.
  function focusPassphrase(node: HTMLElement) {
    if (device) return;
    queueMicrotask(() => {
      if (node.isConnected && shouldRestoreFocus())
        node.closest("form")?.querySelector<HTMLInputElement>('[name="password"]')?.focus();
    });
  }
  onCleanup(() => { attempt = undefined; });
  function cancel() {
    attempt = undefined;
    setOpening(false);
    setSession(undefined);
    transition({ type: "CANCEL" });
  }
  function begin() {
    if (open()) return;
    cancel();
    transition({ type: "OPEN" });
    if (props.csv && !device) {
      // Orca can silently relocate focus when the trigger disappears in the
      // same update. Expose the field focus for a frame before removing it.
      setOpening(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setOpening(false)));
    }
    setSession(sessionId());
  }
  return <>
    <Show when={!open() || opening()}>
      <Button variant={props.qr ? "ghost" : props.csv ? "outline" : "secondary"} class={opening() ? "sr-only" : "w-full"}
        ref={node => { trigger = node; }} disabled={disabled()} onClick={begin}>
        <Icon name={props.qr ? "qr" : "download"} size={15}/>{label()}
      </Button>
    </Show>
    <Show when={open()}>
    <form class="space-y-2" aria-label={label()} ref={focusPassphrase}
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
    <p id={warningId} class="hint text-amber-200">{props.connections ? "Anyone with this file and your vault key can use the saved storage credentials." : props.qr ? "Anyone who scans this QR can generate your codes. Stop screen sharing first." : props.csv
      ? "Anyone with this CSV can read your passwords."
      : "Anyone with this key file and your encrypted records can read your vault."}</p>
    {device ? <p id={id + "-device"} class="hint">This browser has no vault passphrase. Confirm only on a trusted device.</p> :
      <SecretInput id={id} label="Local vault passphrase" name="password" required disabled={busy()}
        aria-describedby={props.csv && state().matches("retry") ? errorId + " " + warningId : warningId} />}
    {/* Returning to the described field already announces the failure. Keep
        the alert when focus moved elsewhere or there is no passphrase. */}
    {state().matches("retry") && <p id={errorId} class="text-sm text-rose-300"
      role={props.csv && shouldRestoreFocus() ? undefined : "alert"} ref={focusPassphrase}>{device ? action() + " failed. Reopen your vault and try again." :
      action() + " failed. Check your passphrase and try again."}</p>}
    <Button class="w-full" type="submit" disabled={busy()} aria-describedby={device ? warningId + " " + id + "-device" : warningId}>
      {busy() ? "Checking…" : props.qr ? "Reveal for 30 seconds" : "Confirm download"}
    </Button>
    <Button class="w-full" type="button" variant="ghost" onClick={cancel}>Cancel export</Button>
  </form>
    </Show>
  </>;
}

export const mountSensitiveExport = mountSolid<Props>(props => <SensitiveExport {...props()} />);
