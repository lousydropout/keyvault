import { useWorkflow } from "../hooks/useWorkflow";
import { authenticatorMachine } from "../machines/settings.machine";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, FileUp } from "lucide-react";
import type { PasswordAdditionCred as Login } from "@/utils/credentials";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { withCurrentLogins } from "@/utils/loginStore";
import {
  addPart, duplicates, exportAuthenticators, importAuthenticators, loginEntry, maxBackupBytes,
  parseTransfer, planTransfer, type Entry, type Part, type Target,
} from "@/utils/otpTransfer";
import { QrScanner } from "./QrScanner";
import { Button } from "./ui/button";

type Props = {
  logins: Login[];
  vaultKey: CryptoKey | null;
  repo?: string;
  download: (data: object, name: string) => void;
  close: () => void;
};

const pageSize = 8;
type Preview = { entries: Entry[]; blocked: boolean[]; available: Login[]; targets: Target[] };

export function AuthenticatorTransfer({ logins, vaultKey, repo, download, close }: Props) {
  const [session] = useState(sessionId);
  const [parts, setParts] = useState<Part[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const targets = preview?.targets ?? [];
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [flow, transition] = useWorkflow(authenticatorMachine);
  const busy = flow.matches("saving") || flow.matches("reading") || flow.matches("exporting");
  const [saved, setSaved] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);
  const factors = logins.filter(row => row.otp);
  const count = targets.filter(target => target !== "skip").length;
  useEffect(() => { window.scrollTo(0, 0); }, [preview?.entries, offset]);
  const valid = () => page.current?.isConnected && session === sessionId() && !sessionExpired();

  function review(entries: Entry[]) {
    const blocked = duplicates(entries, logins);
    const targets: Target[] = blocked.map(skip => skip ? "skip" : "new");
    if (!transition({ type: "REVIEW" })) return;
    setPreview({ entries, blocked, targets, available: logins.filter(row => !row.otp) });
    setError("");
    setParts([]);
  }

  function scan(text: string) {
    try {
      const batch = addPart(parts, parseTransfer(text));
      setError("");
      if (batch.length === batch[0].size) review(batch.flatMap(part => part.entries));
      else setParts(batch);
    } catch {
      setError(parts.length ? "Scan a different QR from this same transfer, or start over." :
        "This QR is invalid or unsupported. Use a website setup QR or a Google Authenticator export.");
    }
  }

  async function backup(source?: File) {
    if (!vaultKey || busy) return;
    if (!transition({ type: source ? "READ" : "EXPORT" })) return;
    setError("");
    try {
      if (source) {
        if (source.size > maxBackupBytes) throw new Error();
        const entries = await importAuthenticators(vaultKey, await source.text());
        if (valid()) review(entries);
      } else {
        const encrypted = await exportAuthenticators(vaultKey, factors.map(loginEntry));
        if (valid()) download(encrypted, "keyvault-authenticators.json");
        transition({ type: "EXPORTED" });
      }
    } catch {
      transition({ type: "FAILED" });
      setError(source ? "Choose an intact authenticator backup encrypted with this vault’s key." :
        "Could not export authenticators. Use the full encrypted login export instead.");
    }
  }

  async function save() {
    if (!preview || !count || busy) return;
    if (!transition({ type: "SAVE", count })) return;
    try {
      await withCurrentLogins((current, append) => {
        if (!valid()) throw new Error();
        for (const { next, base } of planTransfer(preview.entries, targets, current)) append(next, base);
      });
      setError("");
      transition({ type: "SAVED" });
      setSaved(count);
      setPreview(undefined);
    } catch { transition({ type: "FAILED" }); setError("Could not save. Check for newer changes and start over."); }
  }

  return <main ref={page} className="page">
    <button type="button" className="text-action flex gap-2 items-center" disabled={busy} onClick={close}>
      <ArrowLeft size={16}/>Back to Settings
    </button>
    <h1>{saved ? "Transfer complete" : preview ? "Review authenticators" : "Transfer authenticators"}</h1>
    {saved ? <section className="surface space-y-3">
      <p role="status">Saved {saved} {saved === 1 ? "authenticator" : "authenticators"}.</p>
      <p>Check a code on each site before removing your old app. Generate HOTP codes on one device only.</p>
      <Button className="w-full" onClick={close}>Done</Button>
    </section> : preview ? <>
      <p className="hint">Save each code separately or attach it to a login without an authenticator. Check the account name before saving.</p>
      <p className="hint">{repo ? "Encrypted changes sync to " + repo + " when connected." :
        "Changes stay in the local queue until you sync."}</p>
      {preview.entries.some(row => row.otp.type === "hotp") &&
        <p className="hint text-amber-200">Check each HOTP counter. An older backup may be behind the site. Use only one device for HOTP.</p>}
      {preview.entries.slice(offset, offset + pageSize).map(({ issuer, account, otp }, index) => {
        const i = offset + index;
        const target = targets[i];
        return <section key={i} className="surface space-y-2 break-words">
          <h2><bdi>{issuer}</bdi></h2>
          <p><bdi>{account}</bdi></p>
          <p className="hint">{otp.type === "totp" ? "TOTP · " + otp.period + "s" : "HOTP · next " + otp.counter} · {otp.digits} digits · {otp.algorithm}</p>
          {preview.blocked[i] ? <p className="hint">Duplicate key · skipped. Existing settings and counters stay unchanged.</p> :
            <select className="bg-card border border-input h-10 rounded-lg px-2 w-full min-w-0" disabled={busy}
              aria-label={"Save " + issuer + " " + account} value={typeof target === "string" ? target : target.id}
              onChange={event => {
                const value = event.target.value;
                const next = preview.available.find(row => String(row.id) === value) ?? (value === "new" ? "new" : "skip");
                setPreview({ ...preview, targets: targets.map((t, n) => n === i ? next : t) });
              }}>
              <option value="new">Save separately</option>
              <option value="skip">Skip</option>
              {!!preview.available.length && <optgroup label="Attach to login">
                {preview.available.map(row => <option key={row.id} value={row.id}
                  disabled={row !== target && targets.includes(row)}>{row.url} · {row.username}</option>)}
              </optgroup>}
            </select>}
        </section>;
      })}
      {preview.entries.length > pageSize && <div className="row">
        <Button variant="outline" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Previous</Button>
        <span>{offset + 1}–{Math.min(offset + pageSize, preview.entries.length)} of {preview.entries.length}</span>
        <Button variant="outline" disabled={offset + pageSize >= preview.entries.length} onClick={() => setOffset(offset + pageSize)}>Next</Button>
      </div>}
      <Button disabled={busy || !count} onClick={save}>Save {count} {count === 1 ? "authenticator" : "authenticators"}</Button>
    </> : <>
      <section className="surface space-y-3">
        <h2>Import from QR</h2>
        {parts.length ? <p role="status">Received {parts.length} of {parts[0].size}. Scan the remaining QR codes from the same transfer.</p> :
          <p className="hint">In Google Authenticator, choose <strong>Transfer accounts → Export accounts</strong>, select accounts and continue. Or scan a site’s setup QR.</p>}
        {!busy && <QrScanner onRead={scan}/>}
        <p className="hint">Review accounts before saving. Delete any QR images afterward.</p>
      </section>
      {!parts.length && <section className="surface space-y-3">
        <h2>Encrypted backup · {factors.length}</h2>
        <p className="hint">Includes account labels, setup keys and counters. Restore with the same vault key. Keep the key file separate.</p>
        <Button className="w-full" variant="secondary" disabled={!vaultKey || !factors.length || busy}
          onClick={() => backup()}><Download size={15}/>Export authenticators</Button>
        <input ref={file} type="file" hidden accept=".json" aria-label="Authenticator backup" onChange={event => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (selected) void backup(selected);
        }} />
        <Button className="w-full" variant="outline" disabled={!vaultKey || busy}
          onClick={() => file.current?.click()}><FileUp size={15}/>Restore authenticators</Button>
        <p className="hint">To move one account to another app, choose <strong>Show setup QR</strong> on its login.</p>
      </section>}
    </>}
    {error && <p role="alert">{error}</p>}
    {(preview || !!parts.length) && <Button variant="ghost" disabled={busy} onClick={() => {
      transition({ type: "RESET" });
      setParts([]); setPreview(undefined); setOffset(0); setError("");
    }}>Start over</Button>}
  </main>;
}
