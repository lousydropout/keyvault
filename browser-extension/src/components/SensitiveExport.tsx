import { useId, useRef, useState } from "react";
import { Download, QrCode } from "lucide-react";
import { exportSensitive, sessionId, vaultFrequency } from "../utils/localVault";
import { SecretInput } from "./SecretInput";
import { Button } from "./ui/button";

type Props = {
  qr?: boolean;
  csv?: boolean;
  connections?: boolean;
  disabled?: boolean;
  download?: () => void;
  prepare?: () => Promise<() => void>;
};

export function SensitiveExport({ qr, csv, connections, disabled, download, prepare }: Props) {
  const [session, setSession] = useState<number>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const attempt = useRef<symbol>();
  const id = useId();
  const label = connections ? "Export sync connections" : qr ? "Show setup QR" : csv ? "Download CSV" : "Download vault backup";
  const action = qr ? "Verification" : "Download";
  const device = vaultFrequency() === "device";
  function cancel() {
    attempt.current = undefined;
    setSession(undefined);
    setBusy(false);
    setError(false);
  }

  if (session === undefined || session !== sessionId() || disabled || (!download && !prepare))
    return <Button type="button" variant={qr ? "ghost" : csv ? "outline" : "secondary"} className="w-full"
      disabled={disabled || (!download && !prepare)} onClick={() => { cancel(); setSession(sessionId()); }}>
      {qr ? <QrCode size={15}/> : <Download size={15}/>}{label}
    </Button>;

  return <form className="space-y-2" aria-label={label}
    onKeyDown={event => { if (event.key === "Escape") cancel(); }}
    onSubmit={async event => {
      event.preventDefault();
      if (attempt.current) return;
      const form = event.currentTarget;
      const token = attempt.current = Symbol();
      const proof = device ? { deviceConfirmed: true as const } : { password: String(new FormData(form).get("password") ?? "") };
      form.reset();
      setBusy(true);
      setError(false);
      try {
        const active = () => attempt.current === token && form.isConnected;
        await exportSensitive(session, proof, () => { if (active()) download?.(); }, prepare && (async () => {
          if (!active()) throw new Error("Cancelled");
          const release = await prepare();
          return () => { if (active()) release(); };
        }));
        if (attempt.current === token) cancel();
      } catch {
        if (attempt.current !== token) return;
        attempt.current = undefined;
        setBusy(false);
        setError(true);
      }
    }}>
    <p className="hint text-amber-200">{connections ? "Anyone with this file and your vault key can use the saved storage credentials." : qr ? "Anyone who scans this QR can generate your codes. Stop screen sharing first." : csv
      ? "Anyone with this CSV can read your passwords."
      : "Anyone with this key file and your encrypted records can read your vault."}</p>
    {device ? <p className="hint">This browser has no vault passphrase. Confirm only on a trusted device.</p> :
      <SecretInput id={id} label="Local vault passphrase" name="password" required autoFocus disabled={busy} />}
    {error && <p role="alert">{device ? action + " failed. Reopen your vault and try again." :
      action + " failed. Check your passphrase and try again."}</p>}
    <Button className="w-full" type="submit" disabled={busy}>{busy ? "Checking…" : qr ? "Reveal for 30 seconds" : "Confirm download"}</Button>
    <Button className="w-full" type="button" variant="ghost" onClick={cancel}>Cancel export</Button>
  </form>;
}
