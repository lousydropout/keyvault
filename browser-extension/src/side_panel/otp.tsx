import { useOperation } from "../hooks/useOperation";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { QrScanner } from "@/components/QrScanner";
import { SecretInput } from "@/components/SecretInput";
import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { Input } from "@/components/ui/input";
import { openLogin, openOtp, type LoginSummary } from "@/utils/loginIndex";
import { updatePasswordCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { advanceHotp, otpCode, parseOtp, type Otp } from "@/utils/otp";

export function useOtpEditor(original?: Otp) {
  const [scan, setScan] = useState(false);
  const [scanError, setScanError] = useState("");
  const [input, setInput] = useState("");
  const [type, setType] = useState<Otp["type"]>("totp");
  const [counter, setCounter] = useState("0");
  const [removed, setRemoved] = useState(false);
  const link = /^otpauth:/i.test(input.trim());
  let value = removed ? undefined : original;
  let error = "";
  if (input.trim()) {
    try { value = parseOtp(input, type, counter); }
    catch (e) { error = (e as Error).message; }
  }
  if (original?.type === "hotp" && value?.type === "hotp" && original.secret === value.secret &&
      BigInt(value.counter) < BigInt(original.counter)) {
    error = "This setup key has an older HOTP counter. Keep the current counter or use a newer one.";
  }
  const field = <div className="flex flex-col gap-2">
    <label htmlFor="otp-key" className="font-medium">Authenticator</label>
    {original && <div className="flex justify-between text-sm">
      <span>{removed ? "Will be removed" : "Setup key saved"}</span>
      <button className="text-action" type="button" onClick={() => {
        setInput(""); setRemoved(!removed);
      }}>{removed ? "Undo" : "Remove"}</button>
    </div>}
    {!removed && <>
      <SecretInput id="otp-key" label="Authenticator setup key" externalLabel
        className="bg-card" placeholder={original ? "Replace key or otpauth:// link" : "Base32 key or otpauth:// link"}
        value={input} onChange={event => setInput(event.target.value)} />
      <button type="button" className="text-action self-start" onClick={() => { setScan(!scan); setScanError(""); }}>
        {scan ? "Close scanner" : "Scan setup QR"}
      </button>
      {scan && <QrScanner onRead={text => {
        try {
          if (!/^otpauth:/i.test(text)) throw new Error();
          parseOtp(text);
          setInput(text);
          setScan(false);
          setScanError("");
        } catch { setScanError("Scan a website setup QR. For Google transfers, use Settings → Transfer authenticators."); }
      }} />}
      {scan && scanError && <p role="alert">{scanError}</p>}
      {!link && input && <div className="flex items-end gap-3">
        <select aria-label="Code type" className="shrink-0 bg-card border border-input h-10 px-2 rounded-lg" value={type}
          onChange={event => setType(event.target.value as Otp["type"])}>
          <option value="totp">Time (TOTP)</option>
          <option value="hotp">Counter (HOTP)</option>
        </select>
        {type === "hotp" && <label className="min-w-0 flex-1 text-sm">Next counter
          <Input className="bg-card" inputMode="numeric" value={counter}
            onChange={event => setCounter(event.target.value)} /></label>}
      </div>}
      {error ? <p className="text-red-300 text-sm" role="alert">{error}</p> : value &&
        <p className="hint">{value.type.toUpperCase()} · {value.algorithm} · {value.digits} digits · {value.type === "hotp"
          ? "Next counter " + value.counter : value.period + " seconds"}</p>}
      {value?.type === "hotp" && <p className="text-sm text-amber-200">Generate codes on one device. Sync before switching devices.</p>}
    </>}
  </div>;
  return { field, value, valid: !error };
}

function Code({ code, copy }: { code: string; copy: () => Promise<string> }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 1500);
    return () => clearTimeout(timer);
  }, [status]);
  return <button type="button" aria-label="Copy one-time code" title="Copy one-time code" className="flex gap-3 items-center p-1 hover:text-white"
    onClick={async event => {
      const button = event.currentTarget;
      const session = sessionId();
      try {
        const value = await copy();
        if (!button.isConnected || session !== sessionId() || sessionExpired()) return;
        await navigator.clipboard.writeText(value);
        setStatus("Copied");
      } catch { setStatus("Copy failed"); }
    }}>
    <span className="text-lg font-mono tracking-wider">{status || code}</span>
    <Copy size={16} />
  </button>;
}

// A clock tick can refresh many cards. Open only one seed at a time.
let nextCode = Promise.resolve();
function currentCode(cred: LoginSummary) {
  const result = nextCode.then(async () => otpCode(await openOtp(cred)));
  nextCode = result.then(() => {}, () => {});
  return result;
}

function TimedCode({ cred, period }: { cred: LoginSummary; period: number }) {
  const [seconds, setSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [code, setCode] = useState("");
  const step = Math.floor(seconds / period);
  useEffect(() => {
    const tick = () => setSeconds(Math.floor(Date.now() / 1000));
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  useEffect(() => {
    let active = true;
    setCode("");
    void currentCode(cred).then(value => { if (active) setCode(value); })
      .catch(() => { if (active) setCode("Error"); });
    return () => { active = false; };
  }, [cred, step]);
  return <div className="flex items-center justify-between gap-3">
    <span>TOTP · {period - seconds % period}s</span>
    {code === "Error" ? <span role="alert">Code unavailable</span> :
      code && <Code code={code} copy={() => currentCode(cred)} />}
  </div>;
}

export function AuthenticatorCode({ cred }: { cred: LoginSummary }) {
  const [issued, setIssued] = useState<{ code: string; timestamp: number }>();
  const { busy, begin, done } = useOperation();
  const [failed, setFailed] = useState(false);
  const otp = cred.otp;
  if (!otp) return null;
  if (otp.type === "totp") return <TimedCode cred={cred} period={otp.period!} />;

  async function generate() {
    if (busy || !otp) return;
    if (!begin()) return;
    setFailed(false);
    setIssued(undefined);
    try {
      const login = await openLogin(cred);
      if (login.otp?.type !== "hotp") throw new Error("Invalid counter");
      const next = updatePasswordCred(login, { otp: advanceHotp(login.otp) });
      const code = await otpCode(login.otp);
      await withCurrentLogins((_, append) => append(next, login));
      setIssued({ code, timestamp: next.timestamp });
    } catch { setFailed(true); }
    finally { done(); }
  }
  const current = issued?.timestamp === cred.timestamp ? issued : undefined;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>HOTP</span>
      {current && <Code code={current.code} copy={async () => current.code} />}
      <button type="button" disabled={busy} onClick={generate} className="text-action">
        {busy ? "Saving…" : current ? "Next code" : "Generate code"}
      </button>
    </div>
    {failed && <p role="alert" className="text-red-300">Could not advance the counter. Check for newer changes.</p>}
  </>;
}
