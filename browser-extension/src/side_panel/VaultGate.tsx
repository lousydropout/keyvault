import { FormEvent, ReactNode, useEffect, useState } from "react";
import { closeVault, hasVault, newRecoveryCode, unlockVault } from "@/utils/localVault";
import { Lock, ShieldCheck, KeyRound } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { Button } from "@/components/ui/button";
import { SecretInput, useSecretVisibility } from "@/components/SecretInput";

export function VaultGate({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<"loading" | "create" | "unlock" | "recover" | "open">("loading");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recovery = useSecretVisibility("recovery code", busy || mode !== "create");
  useEffect(() => {
    hasVault().then(exists => {
      if (!exists) setCode(newRecoveryCode());
      setMode(exists ? "unlock" : "create");
    }).catch(() => setError("Unable to read this vault. Reopen the panel to retry."));
    const channel = new BroadcastChannel("keyvault-lock");
    let timer: ReturnType<typeof setTimeout>;
    function lock() {
      clearTimeout(timer);
      closeVault();
      setMode(previous => previous === "open" ? "unlock" : previous);
    }
    function activity() {
      clearTimeout(timer);
      timer = setTimeout(lock, 5 * 60_000);
    }
    function lockAll() { lock(); channel.postMessage("lock"); }
    channel.onmessage = lock;
    window.addEventListener("keyvault-lock", lockAll);
    window.addEventListener("pagehide", lock);
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("keyvault-open", activity);
    return () => {
      clearTimeout(timer);
      channel.close();
      closeVault();
      window.removeEventListener("keyvault-lock", lockAll);
      window.removeEventListener("pagehide", lock);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("keyvault-open", activity);
    };
  }, []);
  const brand = <header className="row px-4 pt-3 pb-2">
    <div className="flex gap-2 items-center">
      <img src="../icons/icon32.png" alt="" width={24} height={24} />
      <strong className="text-base tracking-tight">Keyvault</strong>
      <span className="text-xs text-muted-foreground">v{globalThis.chrome?.runtime?.getManifest?.().version}</span>
    </div>
    {mode === "open" && <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground p-2 -mr-2"
      onClick={() => window.dispatchEvent(new Event("keyvault-lock"))}><Lock size={14} />Lock vault</button>}
  </header>;
  if (mode === "open") return <>{brand}{children}</>;
  if (mode === "loading") return <p className="p-6">{error || "Opening local storage…"}</p>;
  const creating = mode === "create";
  const changing = mode !== "unlock";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || mode === "loading" || mode === "open") return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password"));
    if (changing && password !== data.get("confirm")) return setError("Passphrases do not match.");
    setBusy(true);
    setError("");
    try {
      await unlockVault(mode, password, creating ? code : String(data.get("code")).trim());
      setCode("");
      setMode("open");
      window.dispatchEvent(new Event("keyvault-open"));
    } catch {
      setError(creating ? "Setup failed. Reopen the panel and check available browser storage." :
        "Could not open this vault. Check your passphrase or recovery code and the stored data.");
    } finally { setBusy(false); }
  }
  return <>{brand}<form key={mode} onSubmit={submit} className="page mx-auto max-w-sm mt-4">
    <div className="bg-accent text-violet-300 p-3 rounded-xl w-fit"><ShieldCheck size={26} /></div>
    <div className="space-y-2">
      <h1>{creating ? "Protect this browser" : changing ? "Recover local vault" : "Unlock Keyvault"}</h1>
      <p className="hint">{creating ? "Your passphrase protects logins and sync tokens stored in this browser. Your existing logins and GitHub settings stay in place." :
        changing ? "Enter the recovery code you saved when you set up this browser." : "Enter your local passphrase to access your vault."}</p>
    </div>
    {mode === "recover" && <SecretInput id="recovery-code" label="Local recovery code" name="code" required disabled={busy} />}
    <SecretInput id="vault-password" label={changing ? "New passphrase" : "Passphrase"}
      name="password" required disabled={busy} minLength={changing ? 15 : 1}
      placeholder={changing ? "At least 15 characters" : ""} autoComplete={changing ? "new-password" : "current-password"} />
    {changing && <SecretInput id="vault-confirm" label="Confirm passphrase" name="confirm"
      required disabled={busy} autoComplete="new-password" />}
    {creating && <section className="surface space-y-3">
      <div className="row">
        <h2 className="flex items-center gap-2"><KeyRound size={16} className="text-violet-300" />Recovery code</h2>
        <div className="flex">
          {recovery.toggle}
          <CopyButton value={code} label="Copy recovery code" />
        </div>
      </div>
      {recovery.visible && <code className="block break-all select-all rounded-lg bg-background p-3 text-violet-200">{code}</code>}
      <p className="hint">Show or copy this code and save it separately. It resets a forgotten passphrase only while this browser’s data exists. Keep a vault backup for other devices.</p>
      <label className="flex items-center gap-2 cursor-pointer"><input className="w-4 h-4" required type="checkbox" /> I saved my recovery code</label>
    </section>}
    {error && <p role="alert">{error}</p>}
    <Button disabled={busy} type="submit"><Lock size={16} />{busy ? "Working…" : creating ? "Encrypt local vault" : changing ? "Reset passphrase" : "Unlock"}</Button>
    {!creating && <Button type="button" variant="outline" disabled={busy} onClick={() => {
      setError(""); setMode(changing ? "unlock" : "recover");
    }}>{changing ? "Back to unlock" : "Use recovery code"}</Button>}
    <p className="hint text-center">Locks after five minutes of inactivity.</p>
  </form></>;
}
