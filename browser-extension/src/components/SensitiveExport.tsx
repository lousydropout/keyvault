import { useId, useRef, useState } from "react";
import { Download } from "lucide-react";
import { exportSensitive, sessionId, vaultFrequency } from "../utils/localVault";
import { SecretInput } from "./SecretInput";
import { Button } from "./ui/button";

type Props = {
  csv?: boolean;
  disabled?: boolean;
  download?: () => void;
};

export function SensitiveExport({ csv, disabled, download }: Props) {
  const [session, setSession] = useState<number>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const attempt = useRef<symbol>();
  const id = useId();
  const label = csv ? "Download CSV" : "Download vault backup";
  const device = vaultFrequency() === "device";
  function cancel() {
    attempt.current = undefined;
    setSession(undefined);
    setBusy(false);
    setError(false);
  }

  if (session === undefined || session !== sessionId() || disabled || !download)
    return <Button type="button" variant={csv ? "outline" : "secondary"} className="w-full"
      disabled={disabled || !download} onClick={() => { cancel(); setSession(sessionId()); }}>
      <Download size={15}/>{label}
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
        await exportSensitive(session, proof, () => {
          if (attempt.current === token && form.isConnected) download();
        });
        if (attempt.current === token) cancel();
      } catch {
        if (attempt.current !== token) return;
        attempt.current = undefined;
        setBusy(false);
        setError(true);
      }
    }}>
    <p className="hint text-amber-200">{csv
      ? "Anyone with this CSV can read your passwords."
      : "Anyone with this key file and your encrypted records can read your vault."}</p>
    {device ? <p className="hint">This browser has no vault passphrase. Confirm only on a trusted device.</p> :
      <SecretInput id={id} label="Local vault passphrase" name="password" required autoFocus disabled={busy} />}
    {error && <p role="alert">{device ? "Download failed. Reopen your vault and try again." :
      "Download failed. Check your passphrase and try again."}</p>}
    <Button className="w-full" type="submit" disabled={busy}>{busy ? "Checking…" : "Confirm download"}</Button>
    <Button className="w-full" type="button" variant="ghost" onClick={cancel}>Cancel export</Button>
  </form>;
}
