import { FormEvent, ReactNode, useEffect, useState } from "react";
import { closeVault, hasVault, newRecoveryCode, unlockVault } from "@/utils/localVault";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function VaultGate({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<"loading" | "create" | "unlock" | "recover" | "open">("loading");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  if (mode === "open") return <>
    <div className="flex justify-end px-4 pt-2">
      <Button variant="outline" className="bg-transparent text-slate-200" onClick={() => window.dispatchEvent(new Event("keyvault-lock"))}>Lock vault</Button>
    </div>
    {children}
  </>;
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
  return <form key={mode} onSubmit={submit} className="mx-auto flex max-w-sm flex-col gap-4 p-6 text-slate-200">
    <h1 className="text-2xl font-semibold">{creating ? "Protect this browser" : changing ? "Recover local vault" : "Unlock Keyvault"}</h1>
    {creating && <>
      <p>Choose a local passphrase to encrypt existing and future vault data. Save this recovery code separately before continuing.</p>
      <code className="break-all select-all rounded bg-slate-800 p-3">{code}</code>
      <p>This code resets your passphrase while this browser’s data exists. Keep your vault backup file to restore on other devices.</p>
      <label><input required type="checkbox" /> I saved my recovery code</label>
    </>}
    {mode === "recover" && <label>Local recovery code<Input name="code" type="password" required autoComplete="off" /></label>}
    <label>{changing ? "New passphrase (15 characters minimum)" : "Passphrase"}
      <Input type="password" name="password" required minLength={changing ? 15 : 1} autoComplete={changing ? "new-password" : "current-password"} /></label>
    {changing && <label>Confirm passphrase<Input type="password" required name="confirm" autoComplete="new-password" /></label>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    <Button disabled={busy} type="submit">{busy ? "Working…" : creating ? "Encrypt local vault" : changing ? "Reset passphrase" : "Unlock"}</Button>
    {!creating && <Button type="button" variant="outline" disabled={busy} onClick={() => {
      setError(""); setMode(changing ? "unlock" : "recover");
    }}>{changing ? "Back to unlock" : "Use recovery code"}</Button>}
    <p className="text-sm text-slate-400">This panel locks after five minutes without keyboard or pointer input.</p>
  </form>;
}
