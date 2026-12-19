/** @jsxImportSource @solidjs/web */
import { startPage } from "@/components/panelFocus";
import { createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { createActor } from "xstate";
import { createActorSnapshot } from "@/components/solidActor";
import { Button, Icon, SecretInput } from "@/components/controls.solid";
import { vaultAccessMachine } from "@/machines/vaultAccess.machine";
import browser from "webextension-polyfill";
import { closeVault, HEADER, TIMED_ACCESS, lockVault, logoutVault, newRecoveryCode, recordActivity, remainingTime, resumeVault, sameVault, sessionExpired, sessionId, unlockVault, vaultFrequency } from "@/utils/localVault";
import { NewProtection, RecoveryCode, ProtectionChoice, releaseLockAccess, requestLockAccess } from "@/components/Protection.solid";
import { duration, sessionField } from "@/utils/unlockPolicy";
import { PrivacyNotice } from "@/components/PrivacyNotice.solid";

type Approval = { origin: string; unlock: () => void; cancel: (native: boolean) => void };
export function VaultGate(props: { dashboard: (logout: () => Promise<void>) => JSX.Element; approval?: Approval }) {
  const actor = createActor(vaultAccessMachine);
  const state = createActorSnapshot(actor);
  const send = actor.send.bind(actor);
  const busy = () => state().matches("submitting");
  const [code, setCode] = createSignal("");
  const approval = props.approval;
  const cancelApproval = approval?.cancel;
  onSettled(() => {
    function startSetup(loggedOut = false) {
      closeVault();
      if (cancelApproval) return cancelApproval(false);
      setCode(newRecoveryCode());
      send({ type: "SETUP", loggedOut });
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout>;

    const channel = new BroadcastChannel("keyvault-lock");
    function close() {
      clearTimeout(timer);
      closeVault();
      send({ type: "LOCK" });
      cancelApproval?.(false);
      if (actor.getSnapshot().context.form !== "create") setCode("");
    }
    function lock(expired = false) {
      clearTimeout(timer);
      void lockVault(expired).catch(() => send({ type: "REVOKE_FAILED" }));
      send({ type: "LOCK" });
      if (actor.getSnapshot().context.form !== "create") setCode("");
      if (!expired) channel.postMessage("lock");
      cancelApproval?.(false);
    }
    function schedule() {
      clearTimeout(timer);
      if (!actor.getSnapshot().matches("open")) return;
      const policy = vaultFrequency();
      if (policy === "idle" || duration(policy)) {
        if (sessionExpired()) return lock(true);
        // Check wall time on wake and avoid the browser's ~24 day timer limit.
        timer = setTimeout(schedule, Math.min(remainingTime(), 86_400_000));
      }
    }
    function activity() {
      recordActivity();
      if (vaultFrequency() === "idle" || sessionExpired()) schedule();
    }
    function wake() { if (sessionExpired()) schedule(); }
    function lockAll() { lock(); }
    function protectionEdit() { send({ type: "EDIT_PROTECTION" }); }
    function protectionChanged() {
      send({ type: "PROTECTION_CHANGED" });
      schedule();
    }
    function headerChanged(changes: Record<string, browser.Storage.StorageChange>, area: string) {
      const field = sessionField(vaultFrequency());
      if (area === "session" && field && changes[field]?.oldValue && !changes[field].newValue) close();
      if (area === "local" && duration(vaultFrequency()) && changes[TIMED_ACCESS]?.oldValue && !changes[TIMED_ACCESS].newValue) close();
      if (area !== "local" || !changes[HEADER]) return;
      const next = changes[HEADER].newValue;
      if (next === undefined) {
        clearTimeout(timer);
        startSetup(true);
      } else {
        // Wait for the writer to finish installing its header before comparing
        // identities. Invalidate panels holding a previous local data key.
        void navigator.locks.request("keyvault:local-vault", () => {
          if (!live || sameVault(next)) return;
          close();
          setCode("");
          if ((next as { version: number }).version === 2) initialize();
          else send({ type: "REPLACED" });
        });
      }
    }
    function initialize() {
      send({ type: "RELOAD" });
      const attempt = actor.getSnapshot();
      void resumeVault().then(result => {
        if (!live || actor.getSnapshot() !== attempt) return;
        if (result === "create") startSetup();
        else if (result === "unlock") send({ type: "LOCK" });
        else {
          send({ type: "RESUMED" });
          schedule();
        }
      }).catch(() => {
        if (live && actor.getSnapshot() === attempt) send({ type: "LOAD_FAILED" });
      });
    }
    browser.storage.onChanged.addListener(headerChanged);
    initialize();
    channel.onmessage = close;
    window.addEventListener("keyvault-lock", lockAll);
    window.addEventListener("pagehide", close);
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("keyvault-open", schedule);
    window.addEventListener("keyvault-protection-edit", protectionEdit);
    window.addEventListener("keyvault-protection-changed", protectionChanged);
    return () => {
      live = false;
      browser.storage.onChanged.removeListener(headerChanged);
      clearTimeout(timer);
      channel.close();
      closeVault();
      window.removeEventListener("keyvault-lock", lockAll);
      window.removeEventListener("pagehide", close);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("keyvault-protection-edit", protectionEdit);
      window.removeEventListener("keyvault-protection-changed", protectionChanged);
      window.removeEventListener("keyvault-open", schedule);
    };
  });
  async function logout() {
    // Unmount the dashboard before clearing its persisted navigation and data.
    // The header removal event returns every panel to setup on success.
    if (!actor.getSnapshot().matches("open")) return;
    send({ type: "LOGOUT" });
    try {
      await logoutVault();
      void releaseLockAccess();
    } catch {
      closeVault();
      send({ type: "CLEAR_FAILED" });
    }
  }
  const Brand = () => <header class="row flex-wrap px-4 pt-3 pb-2">
    <div class="flex gap-2 items-center">
      <img src="../icons/icon128.png" alt="" width={24} height={24} />
      <strong class="text-base tracking-tight">Keyvault</strong>
      <span class="text-xs text-muted-foreground">v{globalThis.chrome?.runtime?.getManifest?.().version}</span>
    </div>
    {state().matches("open") && vaultFrequency() !== "device" && <button class="flex ml-auto items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground p-2 -mr-2"
      onClick={() => window.dispatchEvent(new Event("keyvault-lock"))}><Icon name="lock" size={14} />Lock vault</button>}
  </header>;
  // Key the subtree by lifecycle, never by the submission state. A failed
  // attempt retains its form. Lock and recovery must destroy the old inputs.
  return <>
    <Show when={state().matches("open") || state().matches("editing") || busy()}><Brand /></Show>
    <Show keyed when={state().matches("open") && state().context.generation}>
      {generation => generation > 0 && props.dashboard(logout)}
    </Show>
    {/* Keep the live region mounted when a successful save remounts the dashboard. */}
    <div role="status" aria-live="polite">
      <Show when={state().matches({ open: "updated" })}>
        <p class="fixed bottom-4 inset-x-4 z-50 pointer-events-none text-center bg-accent text-sm rounded-lg shadow-lg p-3">Browser protection updated.</p>
      </Show>
    </div>
    <Show when={state().matches("clearing")}><p role="status" class="p-6">Clearing this browser’s vault…</p></Show>
    <Show when={state().matches("loading") || state().matches("failed")}>
      <p role={state().matches("failed") ? "alert" : "status"} class="p-6">{state().context.error || "Opening local storage…"}</p>
    </Show>
    <Show keyed when={(state().matches("editing") || busy()) && state().context.form}>
      {mode => accessForm(mode)}
    </Show>
  </>;

  function accessForm(mode: "create" | "recover" | "unlock") {
    const creating = mode === "create";
    const changing = mode !== "unlock";
    const frequency = () => state().context.frequency;
    const device = () => creating && frequency() === "device";
    async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
      event.preventDefault();
      const snapshot = actor.getSnapshot();
      if (snapshot !== state() || !snapshot.matches("editing") || snapshot.context.form !== mode) return;
      const { frequency } = snapshot.context;
      const device = creating && frequency === "device";
      const eventForm = event.currentTarget;
      const data = new FormData(eventForm);
      const password = String(data.get("password") ?? "");
      if (!device && changing && password !== data.get("confirm")) {
        send({ type: "MISMATCH" });
        // The new alert can push the focused button below the viewport.
        // Implicit submission from a field should leave that field in view.
        const button = event.submitter;
        if (creating && button) queueMicrotask(() => {
          if (button.isConnected && document.hasFocus() && document.activeElement === button)
            button.scrollIntoView?.({ block: "nearest" });
        });
        return;
      }
      send({ type: "SUBMIT" });
      const attempt = actor.getSnapshot();
      try {
        if (creating) {
          const before = sessionId();
          const granted = await requestLockAccess(frequency);
          if (actor.getSnapshot() !== attempt || sessionId() !== before) return;
          if (!granted) return send({ type: "DENIED" });
        }
        await unlockVault(mode, password, creating ? code() : String(data.get("code")).trim(), frequency, mode === "recover" ? code() : "");
        if (actor.getSnapshot() !== attempt || !eventForm.isConnected) return;
        approval?.unlock();
        setCode("");
        send({ type: "OPENED" });
        window.dispatchEvent(new Event("keyvault-open"));
      } catch {
        if (actor.getSnapshot() === attempt) send({ type: "OPEN_FAILED" });
      } finally {
        if (mode !== "unlock") void releaseLockAccess();
      }
    }
    return <form onSubmit={submit} class="page mx-auto max-w-sm mt-4">
      <div class="bg-accent text-violet-300 p-3 rounded-xl w-fit"><Icon name="shield" size={26} /></div>
      <div class="space-y-2">
        {approval && <p class="hint break-all">Passkey request from <strong>{approval.origin}</strong></p>}
        <h1 ref={heading => { if (!creating) startPage(heading); }} tabindex={-1}>{creating ? "Protect this browser" : changing ? "Recover local vault" : "Unlock Keyvault"}</h1>
        <p class="hint">{creating && state().context.loggedOut ? "Local vault cleared. Choose how to open it here, then select your storage provider and choose Restore." :
          creating ? "Choose how to open Keyvault in this profile. Your existing logins and storage settings stay in place." :
          changing ? "Enter your current recovery code and save the replacement below. Resetting restores the five-minute lock." : "Enter your local passphrase to access your vault."}</p>
      </div>
      {creating ? <>
        <ProtectionChoice value={frequency()} change={frequency => send({ type: "CHOOSE", frequency })} disabled={busy()} />
        {!device() && <NewProtection code={code()} busy={busy()} />}
      </> : <>
        {mode === "recover" && <SecretInput id="recovery-code" label="Local recovery code" name="code" required disabled={busy()} />}
        <SecretInput id="vault-password" label={changing ? "New passphrase" : "Passphrase"}
          aria-describedby={!changing && state().context.error ? "vault-access-error" : undefined}
          name="password" required disabled={busy()} minLength={changing ? 15 : 1}
          placeholder={changing ? "At least 15 characters" : ""} autoComplete={changing ? "new-password" : "current-password"} />
        {changing && <SecretInput id="vault-confirm" label="Confirm passphrase" name="confirm" required disabled={busy()} autoComplete="new-password" />}
        {mode === "recover" && <RecoveryCode replacing code={code()} busy={busy()} />}
      </>}
      {state().context.error && <p id="vault-access-error" role="alert" ref={message => {
        // Submission briefly disables the field. Restore the retry point only
        // while this same unlock form still owns the error.
        if (!changing) queueMicrotask(() => {
          if (message.isConnected && document.hasFocus() && document.activeElement === document.body)
            message.closest("form")?.querySelector<HTMLInputElement>("[name=password]")?.focus();
        });
      }}>{state().context.error}</p>}
      {creating && <PrivacyNotice />}
      <Button class={creating ? "scroll-mb-2" : undefined} disabled={busy()} type="submit">{device() ? <Icon name="unlock" size={16} /> : <Icon name="lock" size={16} />}{busy() ? "Working…" : device() ? "Continue without passphrase" : creating ? "Encrypt local vault" : changing ? "Reset passphrase" : "Unlock"}</Button>
      {approval && <div class="row">
        <Button type="button" variant="ghost" onClick={() => approval.cancel(true)}>Use browser instead</Button>
        <Button type="button" variant="outline" class="shrink-0 whitespace-nowrap scroll-mb-1" onClick={() => approval.cancel(false)}>Deny</Button>
      </div>}
      {!approval && !creating && <Button type="button" variant="outline" disabled={busy()} onClick={() => {
        setCode(changing ? "" : newRecoveryCode()); send({ type: changing ? "BACK" : "RECOVER" });
      }}>{changing ? "Back to unlock" : "Use recovery code"}</Button>}

    </form>;
  }
}
