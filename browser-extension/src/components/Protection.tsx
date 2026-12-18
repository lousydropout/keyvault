import { useWorkflow } from "../hooks/useWorkflow";
import { protectionMachine } from "../machines/settings.machine";
import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { intervals, duration, type Frequency } from "@/utils/unlockPolicy";
import { changeProtection, HEADER, newRecoveryCode, vaultFrequency } from "@/utils/localVault";
import { SecretInput, useSecretVisibility } from "./SecretInput";
import { CopyButton } from "./CopyButton";
import { Button } from "./ui/button";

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

export function ProtectionChoice({ value, change, disabled, adding = false }: {
  value: Frequency; change: (value: Frequency) => void; disabled: boolean; adding?: boolean;
}) {
  const enabled = value !== "device";
  return <section className="space-y-3">
    {!adding && <div role="group" aria-label="Browser protection" className="segments w-full">
      <button type="button" aria-pressed={enabled} disabled={disabled} onClick={() => !enabled && change("idle")}>Passphrase</button>
      <button type="button" aria-pressed={!enabled} disabled={disabled} onClick={() => change("device")}>No passphrase</button>
    </div>}
    {enabled ? <>
      <label className="field">Ask for passphrase
        <select aria-label="Ask for passphrase" value={value} disabled={disabled}
          className="w-full min-w-0 rounded-lg border border-input bg-background px-2 h-10 text-sm"
          onChange={event => change(event.target.value as Frequency)}>
          {Object.entries(intervals).filter(([id]) => canDetectLock || id !== "screen")
            .map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <p className="hint">{duration(value)
        ? "Counts from your last unlock, even across restarts. This profile saves a key on disk. Anyone using it can open the vault until it locks."
        : value === "idle" ? "Locks after five minutes without activity or when you close the panel."
        : value === "screen" ? "Requires Chrome’s idle permission to detect screen lock or screensaver. Also locks when Chrome restarts or the extension reloads."
        : "Reopen the panel without typing until the browser fully exits or the extension reloads. Closing a window may leave the browser running."}</p>
    </> : <div className="surface space-y-3 text-sm">
      <p className="font-medium text-amber-200">Anyone using this browser profile can open your vault.</p>
      <p className="hint">Keyvault keeps the local encryption key in this profile. There’s no vault lock or local recovery code. Remote copies stay encrypted. Keep a vault backup for restore.</p>
      <p className="hint">If a site requires passkey verification, you’ll need to add a passphrase or use another passkey provider.</p>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" required disabled={disabled} />
        I understand this browser can open my vault without a passphrase</label>
    </div>}
  </section>;
}

export function NewProtection({ code, busy }: { code: string; busy: boolean }) {

  return <>
    <SecretInput id="vault-password" label="New passphrase" name="password" required minLength={15}
      disabled={busy} placeholder="At least 15 characters" autoComplete="new-password" />
    <SecretInput id="vault-confirm" label="Confirm passphrase" name="confirm" required disabled={busy} autoComplete="new-password" />
    <RecoveryCode code={code} busy={busy} />
  </>;
}

export function RecoveryCode({ code, busy, replacing = false }: { code: string; busy: boolean; replacing?: boolean }) {
  const recovery = useSecretVisibility("recovery code", busy);
  return <section className="surface space-y-3">
      <div className="row">
        <h2 className="flex gap-2 items-center"><KeyRound size={16} className="text-violet-300" />{replacing ? "New recovery code" : "Recovery code"}</h2>
        <div className="flex">{recovery.toggle}<CopyButton value={code} label="Copy recovery code" /></div>
      </div>
      {replacing && <p className="hint">Saving replaces the old code and locks other panels. Previously copied vault files and keys still work.</p>}
      {recovery.visible && <code className="block break-all select-all rounded-lg bg-background p-3 text-violet-200">{code}</code>}
      <p className="hint">Show or copy this code and save it separately. It resets a forgotten passphrase only while this browser’s data exists. Keep a vault backup for other devices.</p>
      <label className="flex items-center gap-2 cursor-pointer"><input className="w-4 h-4" type="checkbox" required disabled={busy} /> I saved my recovery code</label>
    </section>;
}

export function ProtectionSettings() {
  const current = vaultFrequency();
  const [flow, transition] = useWorkflow(protectionMachine);
  const editing = !flow.matches("closed");
  const [value, setValue] = useState(current);
  const [code, setCode] = useState("");
  const busy = flow.matches("saving");
  const [error, setError] = useState("");
  const adding = current === "device";
  const rotating = !adding && !!code;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!rotating && current === value)) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password"));
    if (adding && password !== data.get("confirm")) return setError("Passphrases do not match.");
    if (!transition({ type: "SAVE" })) return;
    setError("");
    try {
      if (!await requestLockAccess(value)) {
        transition({ type: "FAILED" });
        return setError("Allow computer lock detection or choose a different interval.");
      }
      await changeProtection(value, password, code);
      transition({ type: "SAVED" });
      setCode("");
      window.dispatchEvent(new Event("keyvault-protection-changed"));
    } catch { transition({ type: "FAILED" }); setError("Could not save protection. Check your current passphrase and browser storage."); }
    finally {
      if (current === "screen" || value === "screen") void releaseLockAccess();
    }
  }
  return <section className="surface space-y-3">
    <h2 className="flex items-center gap-2"><ShieldCheck size={16} className="text-violet-300" />Browser protection</h2>
    {!editing ? <>
      <p className="hint">{adding ? "No passphrase. Anyone using this profile can open the vault." : "Passphrase · " + intervals[current]}</p>
      <Button variant="secondary" className="w-full" onClick={() => {
        setError(""); setValue(adding ? "idle" : current); setCode(adding ? newRecoveryCode() : ""); transition({ type: "EDIT" });
      }}>{adding ? "Add passphrase" : "Change protection"}</Button>
      {!adding && <Button variant="outline" className="w-full" onClick={() => {
        setError(""); setValue(current); setCode(newRecoveryCode()); transition({ type: "EDIT" });
      }}>Rotate recovery code</Button>}
    </> : <form className="space-y-3" onSubmit={submit}>
      {rotating ? <RecoveryCode replacing code={code} busy={busy} /> :
        <ProtectionChoice value={value} change={v => { setValue(v); setError(""); }} disabled={busy} adding={adding} />}
      {adding && value !== "device" && <NewProtection code={code} busy={busy} />}
      {!adding && (rotating || value !== current) && <>
        {value === "device" && <p className="hint">Removing protection also invalidates the old recovery code.</p>}
        <SecretInput id="current-passphrase" label="Current passphrase" name="password" required disabled={busy} autoComplete="current-password" />
      </>}
      {error && <p className="text-red-300 text-sm" role="alert">{error}</p>}
      <Button className="w-full" type="submit" disabled={busy || (!rotating && value === current)}>{busy ? "Saving…" : rotating ? "Save new recovery code" : value === "device" ? "Remove passphrase" : "Save protection"}</Button>
      <Button className="w-full" type="button" variant="ghost" disabled={busy} onClick={() => { setCode(""); transition({ type: "CANCEL" }); }}>Cancel</Button>
    </form>}
  </section>;
}
