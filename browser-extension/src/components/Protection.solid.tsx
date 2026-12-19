/** @jsxImportSource @solidjs/web */
import { createSignal } from "solid-js";
import { createActor } from "xstate";
import { createWorkflow } from "./solidActor";
import { protectionMachine } from "../machines/settings.machine";
import { intervals, duration, type Frequency } from "@/utils/unlockPolicy";
import { changeProtection, HEADER, newRecoveryCode, sessionId, vaultFrequency } from "@/utils/localVault";
import { Button, CopyButton, createVisibility, Icon, SecretInput } from "./controls.solid";
import { mountSolid } from "./mountSolid";

const canDetectLock = import.meta.env.MODE !== "firefox";

export async function requestLockAccess(policy: Frequency) {
  if (policy !== "screen") return true;
  return chrome.permissions.request({ permissions: ["idle"] });
}

export async function releaseLockAccess() {
  if (canDetectLock && globalThis.chrome?.permissions && vaultFrequency() !== "screen" &&
      await chrome.permissions.contains({ permissions: ["idle"] })) {
    const stored = await chrome.storage.local.get(HEADER);
    if (stored[HEADER]?.frequency !== "screen") await chrome.permissions.remove({ permissions: ["idle"] });
  }
}

export type ChoiceProps = {
  value: Frequency; change: (value: Frequency) => void; disabled: boolean; adding?: boolean;
};
export function ProtectionChoice(props: ChoiceProps) {
  const enabled = () => props.value !== "device";
  return <section class="space-y-3">
    {!props.adding && <div role="group" aria-label="Browser protection" class="segments w-full">
      <button type="button" aria-pressed={enabled() ? "true" : "false"} disabled={props.disabled} onClick={() => !enabled() && props.change("idle")}>Passphrase</button>
      <button type="button" aria-pressed={enabled() ? "false" : "true"} disabled={props.disabled} onClick={() => props.change("device")}>No passphrase</button>
    </div>}
    {enabled() ? <>
      <label class="field">Ask for passphrase
        <select aria-label="Ask for passphrase" value={props.value} disabled={props.disabled}
          class="w-full min-w-0 rounded-lg border border-input bg-background px-2 h-10 text-sm"
          onChange={event => props.change(event.currentTarget.value as Frequency)}>
          {Object.entries(intervals).filter(([id]) => canDetectLock || id !== "screen")
            .map(([id, name]) => <option value={id}>{name}</option>)}
        </select>
      </label>
      <p class="hint">{duration(props.value)
        ? "Counts from your last unlock, even across restarts. This profile saves a key on disk. Anyone using it can open the vault until it locks."
        : props.value === "idle" ? "Locks after five minutes without activity or when you close the panel."
        : props.value === "screen" ? "Requires Chrome’s idle permission to detect screen lock or screensaver. Also locks when Chrome restarts or the extension reloads."
        : "Reopen the panel without typing until the browser fully exits or the extension reloads. Closing a window may leave the browser running."}</p>
    </> : <div class="surface space-y-3 text-sm">
      <p class="font-medium text-amber-200">Anyone using this browser profile can open your vault.</p>
      <p class="hint">Keyvault keeps the local encryption key in this profile. There’s no vault lock or local recovery code. Remote copies stay encrypted. Keep a vault backup for restore.</p>
      <p class="hint">If a site requires passkey verification, you’ll need to add a passphrase or use another passkey provider.</p>
      <label class="flex items-start gap-2"><input type="checkbox" class="mt-1 h-4 w-4 shrink-0" required disabled={props.disabled} />
        I understand this browser can open my vault without a passphrase</label>
    </div>}
  </section>;
}

export function NewProtection(props: { code: string; busy: boolean }) {
  return <>
    <SecretInput id="vault-password" label="New passphrase" name="password" required minLength={15}
      disabled={props.busy} placeholder="At least 15 characters" autoComplete="new-password" />
    <SecretInput id="vault-confirm" label="Confirm passphrase" name="confirm" required disabled={props.busy} autoComplete="new-password" />
    <RecoveryCode code={props.code} busy={props.busy} />
  </>;
}

export function RecoveryCode(props: { code: string; busy: boolean; replacing?: boolean }) {
  const recovery = createVisibility("recovery code", () => props.busy);
  return <section class="surface space-y-3">
      <div class="row">
        <h2 class="flex gap-2 items-center"><Icon name="key" size={16} class="text-violet-300" />{props.replacing ? "New recovery code" : "Recovery code"}</h2>
        <div class="flex">{recovery.toggle}<CopyButton value={props.code} label="Copy recovery code" /></div>
      </div>
      {props.replacing && <p class="hint">Saving replaces the old code and locks other panels. Previously copied vault files and keys still work.</p>}
      {recovery.visible() && <code class="block break-all select-all rounded-lg bg-background p-3 text-violet-200">{props.code}</code>}
      <p class="hint">Show or copy this code and save it separately. It resets a forgotten passphrase only while this browser’s data exists. Keep a vault backup for other devices.</p>
      <label class="flex items-center gap-2 cursor-pointer"><input class="w-4 h-4" type="checkbox" required disabled={props.busy} /> I saved my recovery code</label>
    </section>;
}

export function ProtectionSettings() {
  const initial = vaultFrequency();
  const [current, setCurrent] = createSignal(initial);
  const { state: flow, transition } = createWorkflow(createActor(protectionMachine));
  const editing = () => !flow().matches("closed");
  const [value, setValue] = createSignal(initial);
  const [code, setCode] = createSignal("");
  const busy = () => flow().matches("saving");
  const [error, setError] = createSignal("");
  const adding = () => current() === "device";
  const label = () => {
    const interval = current();
    return interval === "device" ? "No passphrase. Anyone using this profile can open the vault." : "Passphrase · " + intervals[interval];
  };
  const rotating = () => !adding() && !!code();
  function edit(rotate = false) {
    if (!transition({ type: "EDIT" })) return;
    window.dispatchEvent(new Event("keyvault-protection-edit"));
    setError("");
    setValue(adding() ? "idle" : current());
    setCode(adding() || rotate ? newRecoveryCode() : "");
  }
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (busy() || (!rotating() && current() === value())) return;
    const previous = current(), chosen = value(), recovery = code();
    const form = event.currentTarget;
    const session = sessionId();
    const data = new FormData(form);
    const password = String(data.get("password"));
    if (adding() && password !== data.get("confirm")) return setError("Passphrases do not match.");
    if (!transition({ type: "SAVE" })) return;
    setError("");
    try {
      if (!await requestLockAccess(chosen)) {
        transition({ type: "FAILED" });
        return setError("Allow computer lock detection or choose a different interval.");
      }
      if (!form.isConnected || session !== sessionId()) throw new Error("Session ended");
      await changeProtection(chosen, password, recovery);
      transition({ type: "SAVED" });
      setCode("");
      setCurrent(vaultFrequency());
      window.dispatchEvent(new Event("keyvault-protection-changed"));
    } catch { transition({ type: "FAILED" }); setError("Could not save protection. Check your current passphrase and browser storage."); }
    finally {
      if (previous === "screen" || chosen === "screen") void releaseLockAccess();
    }
  }
  return <section class="surface space-y-3">
    <h2 class="flex items-center gap-2"><Icon name="shield" size={16} class="text-violet-300" />Browser protection</h2>
    {!editing() ? <>
      <p class="hint">{label()}</p>
      <Button variant="secondary" class="w-full" onClick={() => edit()}>{adding() ? "Add passphrase" : "Change protection"}</Button>
      {!adding() && <Button variant="outline" class="w-full" onClick={() => edit(true)}>Rotate recovery code</Button>}
    </> : <form class="space-y-3" onSubmit={submit}>
      {rotating() ? <RecoveryCode replacing code={code()} busy={busy()} /> :
        <ProtectionChoice value={value()} change={v => { setValue(v); setError(""); }} disabled={busy()} adding={adding()} />}
      {adding() && value() !== "device" && <NewProtection code={code()} busy={busy()} />}
      {!adding() && (rotating() || value() !== current()) && <>
        {value() === "device" && <p class="hint">Removing protection also invalidates the old recovery code.</p>}
        <SecretInput id="current-passphrase" label="Current passphrase" name="password" required disabled={busy()} autoComplete="current-password" />
      </>}
      {error() && <p class="text-red-300 text-sm" role="alert">{error()}</p>}
      <Button class="w-full" type="submit" disabled={busy() || (!rotating() && value() === current())}>{busy() ? "Saving…" : rotating() ? "Save new recovery code" : value() === "device" ? "Remove passphrase" : "Save protection"}</Button>
      <Button class="w-full scroll-mb-2" type="button" variant="ghost" disabled={busy()} onClick={() => { setCode(""); transition({ type: "CANCEL" }); }}>Cancel</Button>
    </form>}
  </section>;
}

export const mountSettings = mountSolid(() => <ProtectionSettings />);
