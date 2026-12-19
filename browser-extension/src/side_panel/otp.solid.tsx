/** @jsxImportSource @solidjs/web */
import { revealError } from "../components/panelFocus";
import { createSignal, createMemo, createEffect, createUniqueId, onCleanup, onSettled, Show } from "solid-js";
import { createOperation } from "@/components/solidActor";
import { SecretInput, Icon, inputClass } from "@/components/controls.solid";
import { QrScanner } from "@/components/QrScanner.solid";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { openLogin, openOtp, type LoginSummary } from "@/utils/loginIndex";
import { updatePasswordCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { advanceHotp, otpCode, parseOtp, type Otp } from "@/utils/otp";

export function createOtpEditor(original?: Otp) {
  const [scan, setScan] = createSignal(false);
  const [scanError, setScanError] = createSignal("");
  const [input, setInput] = createSignal("");
  const [type, setType] = createSignal<Otp["type"]>("totp");
  const [counter, setCounter] = createSignal("0");
  const [removed, setRemoved] = createSignal(false);
  const parsed = createMemo(() => {
    const text = input().trim();
    let value = removed() ? undefined : original;
    let error = "";
    if (text) {
      try { value = parseOtp(input(), type(), counter()); }
      catch (e) { error = (e as Error).message; }
    }
    if (original?.type === "hotp" && value?.type === "hotp" && original.secret === value.secret &&
        BigInt(value.counter) < BigInt(original.counter)) {
      error = "This setup key has an older HOTP counter. Keep the current counter or use a newer one.";
    }
    return { link: /^otpauth:/i.test(text), value, error };
  });
  const field = <div class="flex flex-col gap-2">
    <label for="otp-key" class="font-medium">Authenticator</label>
    {original && <div class="flex justify-between text-sm">
      <span>{removed() ? "Will be removed" : "Setup key saved"}</span>
      <button class="text-action" type="button" onClick={() => {
        setInput(""); setRemoved(!removed());
      }}>{removed() ? "Undo" : "Remove"}</button>
    </div>}
    {!removed() && <>
      <SecretInput id="otp-key" label="Authenticator setup key" externalLabel
        aria-describedby={parsed().error ? "otp-error" : undefined}
        class="bg-card" placeholder={original ? "Replace key or otpauth:// link" : "Base32 key or otpauth:// link"}
        value={input()} onInput={event => setInput(event.currentTarget.value)} />
      <button type="button" class="text-action self-start" onClick={() => { setScan(!scan()); setScanError(""); }}>
        {scan() ? "Close scanner" : "Scan setup QR"}
      </button>
      {scan() && <QrScanner onRead={text => {
        try {
          if (!/^otpauth:/i.test(text)) throw new Error();
          parseOtp(text);
          setInput(text);
          setScan(false);
          setScanError("");
        } catch { setScanError("Scan a website setup QR. For Google transfers, use Settings → Import and export → Transfer authenticators."); }
      }} />}
      {scan() && scanError() && <p role="alert" ref={message => revealError(message)}>{scanError()}</p>}
      {!parsed().link && input() && <div class="flex flex-wrap items-end gap-3">
        <select aria-label="Code type" class="shrink-0 bg-card border border-input h-10 px-2 rounded-lg" value={type()}
          onChange={event => setType(event.currentTarget.value as Otp["type"])}>
          <option value="totp">Time (TOTP)</option>
          <option value="hotp">Counter (HOTP)</option>
        </select>
        {type() === "hotp" && <label class="min-w-0 flex-auto basis-52 field">Next counter
          <input class={inputClass} inputmode="numeric" value={counter()} aria-describedby={parsed().error ? "otp-error" : undefined}
            onInput={event => setCounter(event.currentTarget.value)} /></label>}
      </div>}
      {parsed().error ? <p id="otp-error" ref={message => revealError(message)} class="text-red-300 text-sm" role="alert">{parsed().error}</p> :
        <Show keyed when={parsed().value}>{value => <>
          <p class="hint">{value.type.toUpperCase()} · {value.algorithm} · {value.digits} digits · {value.type === "hotp"
            ? "Next counter " + value.counter : value.period + " seconds"}</p>
          {value.type === "hotp" && <p class="text-sm text-amber-200">Generate codes on one device. Sync before switching devices.</p>}
        </>}</Show>}
    </>}
  </div>;
  return { field, get value() { return parsed().value; }, get valid() { return !parsed().error; } };
}

function Code({ code, copy }: { code: string; copy: () => Promise<string> }) {
  const [status, setStatus] = createSignal("");
  const statusId = createUniqueId();
  createEffect(status, value => {
    if (!value) return;
    const timer = setTimeout(() => setStatus(""), 1500);
    return () => clearTimeout(timer);
  });
  return <>
    <button type="button" aria-label="Copy one-time code" title="Copy one-time code" aria-describedby={statusId}
      class="flex gap-3 items-center p-1 hover:text-white"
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
      <span class="text-lg font-mono tracking-wider">{status() || code}</span>
      <Icon name="copy" size={16} />
    </button>
    <span id={statusId} role="status" aria-live="polite" aria-atomic="true" class="sr-only">{status() && status() + " · One-time code"}</span>
  </>;
}

// A clock tick can refresh many cards. Open only one seed at a time.
let nextCode = Promise.resolve();
function currentCode(cred: LoginSummary) {
  const result = nextCode.then(async () => otpCode(await openOtp(cred)));
  nextCode = result.then(() => {}, () => {});
  return result;
}

function TimedCode(props: { cred: LoginSummary; period: number }) {
  const now = () => Math.floor(Date.now() / 1000);
  const [seconds, setSeconds] = createSignal(now());
  const [code, setCode] = createSignal("");
  const step = createMemo(() => Math.floor(seconds() / props.period));
  onSettled(() => {
    const tick = () => setSeconds(now());
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  });
  createEffect(() => [props.cred, step()] as const, ([cred]) => {
    let active = true;
    setCode("");
    void currentCode(cred).then(value => { if (active) setCode(value); })
      .catch(() => { if (active) setCode("Error"); });
    return () => { active = false; };
  });
  return <div class="flex items-center justify-between gap-3">
    <span>TOTP · {props.period - seconds() % props.period}s</span>
    {code() === "Error" ? <span role="alert">Code unavailable</span> :
      <Show keyed when={code()}>{value => <Code code={value} copy={() => currentCode(props.cred)} />}</Show>}
  </div>;
}

export function AuthenticatorCode(props: { cred: LoginSummary }) {
  return <Show when={props.cred.otp}>{otp => otp().type === "totp"
    ? <TimedCode cred={props.cred} period={otp().period!} /> : <CounterCode cred={props.cred} />}</Show>;
}

function CounterCode(props: { cred: LoginSummary }) {
  const [issued, setIssued] = createSignal<{ code: string; timestamp: number }>();
  const { busy, begin, done } = createOperation();
  const [failed, setFailed] = createSignal(false);
  let mounted = true;
  onCleanup(() => { mounted = false; });
  async function generate() {
    const cred = props.cred;
    const active = () => mounted && sessionId() === cred.session && !sessionExpired();
    if (!begin()) return;
    setFailed(false);
    setIssued(undefined);
    try {
      const login = await openLogin(cred);
      if (login.otp?.type !== "hotp") throw new Error("Invalid counter");
      const next = updatePasswordCred(login, { otp: advanceHotp(login.otp) });
      const code = await otpCode(login.otp);
      // The card may close or a different session may open while HMAC or
      // the queue lock is pending. Never consume a counter for that old view.
      if (!active()) return;
      await withCurrentLogins((_, append) => {
        if (active()) append(next, login);
      });
      if (active()) setIssued({ code, timestamp: next.timestamp });
    } catch { setFailed(true); }
    finally { done(); }
  }
  const current = () => issued()?.timestamp === props.cred.timestamp ? issued() : undefined;
  return <>
    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
      <span>HOTP</span>
      <Show keyed when={current()}>{value => <Code code={value.code} copy={async () => value.code}/>}</Show>
      <button type="button" disabled={busy()} onClick={generate} class="text-action min-h-8 rounded-lg px-2">
        {busy() ? "Saving…" : current() ? "Next code" : "Generate code"}
      </button>
    </div>
    {failed() && <p role="alert" class="text-red-300">Could not advance the counter. Check for newer changes.</p>}
  </>;
}
