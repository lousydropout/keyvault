import { createContext, FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import browser from "webextension-polyfill";
import { closeVault, HEADER, TIMED_ACCESS, lockVault, logoutVault, newRecoveryCode, remainingTime, resumeVault, sameVault, sessionExpired, unlockVault, vaultFrequency } from "@/utils/localVault";
import { Lock, LockOpen, ShieldCheck } from "lucide-react";
import { NewProtection, RecoveryCode, ProtectionChoice, releaseLockAccess, requestLockAccess } from "@/components/Protection";
import { duration, idleTimeout, sessionField, type Frequency } from "@/utils/unlockPolicy";
import { PrivacyNotice } from "@/components/PrivacyNotice";
import { Button } from "@/components/ui/button";
import { SecretInput } from "@/components/SecretInput";

export const LogoutContext = createContext<(() => void) | null>(null);

type Approval = { origin: string; unlock: () => void; cancel: (native: boolean) => void };
export function VaultGate({ children, approval }: { children: ReactNode; approval?: Approval }) {
  const [mode, setMode] = useState<"loading" | "create" | "unlock" | "recover" | "open" | "clearing">("loading");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loggedOut, setLoggedOut] = useState(false);
  const creatingHere = useRef(false);
  const [generation, setGeneration] = useState(0);
  const [updated, setUpdated] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("idle");
  function startSetup() {
    if (approval) return approval.cancel(false);
    closeVault();
    setCode(newRecoveryCode());
    setFrequency("idle");
    setError("");
    setBusy(false);
    setMode("create");
  }
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let notice: ReturnType<typeof setTimeout>;
    const channel = new BroadcastChannel("keyvault-lock");
    function close() {
      clearTimeout(timer);
      closeVault();
      if (approval) return approval.cancel(false);
      setMode(previous => previous === "open" ? "unlock" : previous);
    }
    function lock(expired = false) {
      clearTimeout(timer);
      void lockVault(expired).catch(() => setError("Could not clear remembered access. Reopen Settings to check protection."));
      setMode(previous => previous === "open" ? "unlock" : previous);
      if (!expired) channel.postMessage("lock");
      approval?.cancel(false);
    }
    function schedule() {
      clearTimeout(timer);
      const policy = vaultFrequency();
      if (policy === "idle") timer = setTimeout(() => lock(true), idleTimeout);
      else if (duration(policy)) {
        if (sessionExpired()) return lock(true);
        // Check wall time on wake and avoid the browser's ~24 day timer limit.
        timer = setTimeout(schedule, Math.min(remainingTime(), 86_400_000));
      }
    }
    function activity() {
      if (vaultFrequency() === "idle" || sessionExpired()) schedule();
    }
    function wake() { if (sessionExpired()) schedule(); }
    function lockAll() { lock(); }
    function opened() { setGeneration(n => n + 1); schedule(); }
    function protectionChanged() {
      opened();
      setUpdated(true);
      clearTimeout(notice);
      notice = setTimeout(() => setUpdated(false), 4000);
    }
    function headerChanged(changes: Record<string, browser.Storage.StorageChange>, area: string) {
      const field = sessionField(vaultFrequency());
      if (area === "session" && field && changes[field]?.oldValue && !changes[field].newValue) close();
      if (area === "local" && duration(vaultFrequency()) && changes[TIMED_ACCESS]?.oldValue && !changes[TIMED_ACCESS].newValue) close();
      if (area !== "local" || !changes[HEADER]) return;
      const next = changes[HEADER].newValue;
      if (next === undefined) {
        clearTimeout(timer);
        setLoggedOut(true);
        startSetup();
      } else if (!creatingHere.current) {
        // Wait for the writer to finish installing its header before comparing
        // identities. Invalidate panels holding a previous local data key.
        void navigator.locks.request("keyvault:local-vault", () => {
          if (!live || sameVault(next)) return;
          close();
          setCode("");
          if ((next as { version: number }).version === 2) initialize();
          else setMode("unlock");
        });
      }
    }
    function initialize() {
      setMode("loading");
      void resumeVault().then(result => {
        if (!live) return;
        if (result === "create") startSetup();
        else {
          setMode(result);
          if (result === "open") schedule();
        }
      }).catch(() => {
        if (live) setError("Unable to open the local vault. Check this profile’s storage and keep your backup files.");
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
    window.addEventListener("keyvault-open", opened);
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
      clearTimeout(notice);
      window.removeEventListener("keyvault-protection-changed", protectionChanged);
      window.removeEventListener("keyvault-open", opened);
    };
  }, []);
  async function logout() {
    // Unmount the dashboard before clearing its persisted navigation and data.
    // The header removal event returns every panel to setup on success.
    setMode("clearing");
    try {
      await logoutVault();
      void releaseLockAccess();
    } catch {
      closeVault();
      setMode("unlock");
      setError("Could not clear this browser’s vault. Unlock to retry or reopen the panel.");
    }
  }
  const brand = <header className="row px-4 pt-3 pb-2">
    <div className="flex gap-2 items-center">
      <img src="../icons/icon32.png" alt="" width={24} height={24} />
      <strong className="text-base tracking-tight">Keyvault</strong>
      <span className="text-xs text-muted-foreground">v{globalThis.chrome?.runtime?.getManifest?.().version}</span>
    </div>
    {mode === "open" && vaultFrequency() !== "device" && <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground p-2 -mr-2"
      onClick={() => window.dispatchEvent(new Event("keyvault-lock"))}><Lock size={14} />Lock vault</button>}
  </header>;
  if (mode === "open") return <LogoutContext.Provider key={generation} value={logout}>
    {brand}{children}
    {updated && <p role="status" className="fixed bottom-4 inset-x-4 z-50 pointer-events-none text-center bg-accent text-sm rounded-lg shadow-lg p-3">Browser protection updated.</p>}
  </LogoutContext.Provider>;
  if (mode === "clearing") return <p role="status" className="p-6">Clearing this browser’s vault…</p>;
  if (mode === "loading") return <p className="p-6">{error || "Opening local storage…"}</p>;
  const creating = mode === "create";
  const changing = mode !== "unlock";
  const device = creating && frequency === "device";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || mode === "loading" || mode === "open" || mode === "clearing") return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    if (!device && changing && password !== data.get("confirm")) return setError("Passphrases do not match.");
    creatingHere.current = true;
    setBusy(true);
    setError("");
    try {
      if (creating && !await requestLockAccess(frequency)) return setError("Allow computer lock detection or choose a different interval.");
      await unlockVault(mode, password, creating ? code : String(data.get("code")).trim(), frequency, mode === "recover" ? code : "");
      approval?.unlock();
      setCode("");
      setMode("open");
      window.dispatchEvent(new Event("keyvault-open"));
    } catch {
      setError(creating ? "Setup failed. Reopen the panel and check available browser storage." :
        "Could not open this vault. Check your passphrase or recovery code and the stored data.");
    } finally {
      if (mode !== "unlock") void releaseLockAccess();
      creatingHere.current = false;
      setBusy(false);
    }
  }
  return <>{brand}<form key={mode} onSubmit={submit} className="page mx-auto max-w-sm mt-4">
    <div className="bg-accent text-violet-300 p-3 rounded-xl w-fit"><ShieldCheck size={26} /></div>
    <div className="space-y-2">
      {approval && <p className="hint break-all">Passkey request from <strong>{approval.origin}</strong></p>}
      <h1>{creating ? "Protect this browser" : changing ? "Recover local vault" : "Unlock Keyvault"}</h1>
      <p className="hint">{creating && loggedOut ? "Local vault cleared. Choose how to open it here, then select your storage provider and choose Restore." :
        creating ? "Choose how to open Keyvault in this profile. Your existing logins and storage settings stay in place." :
        changing ? "Enter your current recovery code and save the replacement below. Resetting restores the five-minute lock." : "Enter your local passphrase to access your vault."}</p>
    </div>
    {creating ? <>
      <ProtectionChoice value={frequency} change={v => { setFrequency(v); setError(""); }} disabled={busy} />
      {!device && <NewProtection code={code} busy={busy} />}
    </> : <>
      {mode === "recover" && <SecretInput id="recovery-code" label="Local recovery code" name="code" required disabled={busy} />}
      <SecretInput id="vault-password" label={changing ? "New passphrase" : "Passphrase"}
        name="password" required disabled={busy} minLength={changing ? 15 : 1}
        placeholder={changing ? "At least 15 characters" : ""} autoComplete={changing ? "new-password" : "current-password"} />
      {changing && <SecretInput id="vault-confirm" label="Confirm passphrase" name="confirm" required disabled={busy} autoComplete="new-password" />}
      {mode === "recover" && <RecoveryCode replacing code={code} busy={busy} />}
    </>}
    {error && <p role="alert">{error}</p>}
    {creating && <PrivacyNotice />}
    <Button disabled={busy} type="submit">{device ? <LockOpen size={16} /> : <Lock size={16} />}{busy ? "Working…" : device ? "Continue without passphrase" : creating ? "Encrypt local vault" : changing ? "Reset passphrase" : "Unlock"}</Button>
    {approval && <div className="row">
      <Button type="button" variant="ghost" onClick={() => approval.cancel(true)}>Use browser instead</Button>
      <Button type="button" variant="outline" onClick={() => approval.cancel(false)}>Deny</Button>
    </div>}
    {!approval && !creating && <Button type="button" variant="outline" disabled={busy} onClick={() => {
      setError(""); setCode(changing ? "" : newRecoveryCode()); setMode(changing ? "unlock" : "recover");
    }}>{changing ? "Back to unlock" : "Use recovery code"}</Button>}

  </form></>;
}
