import { activeSite } from "../utils/activeSite";
import { Fingerprint } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { SecretInput } from "@/components/SecretInput";
import { credentialOrigin } from "@/utils/credentialOrigin";
import {
  createNewPasswordCred, flattenCredsByUrl, isPasswordAdditionCred, updatePasswordCred,
  type CredsByUrl, type PasswordAdditionCred,
} from "@/utils/credentials";
import { sessionId, sessionExpired, vaultFrequency, verifyPassphrase } from "@/utils/localVault";
import { withCurrentLogins } from "@/utils/loginStore";
import { createPasskey, matchesRequest, parsePasskeyRequest, signPasskey, type PasskeyRequest } from "@/utils/passkeys";

type Props = { tabId: number; origin: string; credsUrl: CredsByUrl };
type Prompt = { id: string; request: PasskeyRequest };

function matchingKeys(logins: PasswordAdditionCred[], request: PasskeyRequest) {
  return logins.flatMap(login => login.passkeys ?? []).filter(key => matchesRequest(request, key));
}

export function PasskeyControl({ tabId, origin, credsUrl }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [prompt, setPrompt] = useState<Prompt>();
  const [error, setError] = useState("");
  const port = useRef<chrome.runtime.Port>();
  const current = useRef<Prompt>();

  useEffect(() => {
    if (!enabled) return;
    const connection = chrome.tabs.connect(tabId, { name: "keyvault-passkeys", frameId: 0 });
    port.current = connection;
    let connected = false;
    function disconnect() {
      if (port.current !== connection) return;
      setError("Passkeys disconnected. Reload the site and try again.");
      setEnabled(false);
    }
    const timer = setTimeout(disconnect, 3000);
    connection.onDisconnect.addListener(disconnect);
    connection.onMessage.addListener(message => {
      if (port.current !== connection) return;
      if (message.type === "ready" && message.origin === origin) {
        clearTimeout(timer);
        connected = true;
        setReady(true);
        return;
      }
      const id = message.id;
      if (!connected || typeof id !== "string" || id.length !== 36) return;
      if (message.type === "cancel" && current.current?.id === id) {
        current.current = undefined;
        setPrompt(undefined);
      }
      if (message.type !== "request" || current.current) return;
      try {
        const request = parsePasskeyRequest(message.options, origin);
        current.current = { id, request };
        setPrompt(current.current);
        setError("");
      } catch {
        connection.postMessage({ id });
        setError("Keyvault could not verify this site or request.");
      }
    });
    return () => {
      clearTimeout(timer);
      current.current = undefined;
      port.current = undefined;
      connection.disconnect();
      setReady(false);
      setPrompt(undefined);
    };
  }, [enabled, origin, tabId]);

  function finish(target: Prompt, result: { response?: object; native?: boolean }) {
    if (!port.current || current.current !== target) return;
    port.current.postMessage({ id: target.id, ...result });
    current.current = undefined;
    setPrompt(undefined);
  }

  async function approve(target: Prompt, password: string, selection: string, base?: PasswordAdditionCred) {
    const { request } = target;
    const session = sessionId();
    function check() {
      if (sessionExpired() || session !== sessionId() || current.current !== target) throw new Error("Cancelled");
    }
    async function checkTab() {
      const active = await activeSite();
      if (active?.id !== tabId || credentialOrigin(active.origin) !== origin) throw new Error("Wrong site");
      check();
    }
    const verified = vaultFrequency() === "idle" || request.requireVerification === true;
    if (verified) await verifyPassphrase(password);
    await checkTab();
    if (request.kind === "create") {
      const { passkey, response } = await createPasskey(request, verified);
      await withCurrentLogins((logins, append) => {
        check();
        if (matchingKeys(logins, request).length) throw new Error("Excluded passkey");
        if (base) {
          append(updatePasswordCred(base, { passkeys: [...(base.passkeys ?? []), passkey] }), base);
        } else {
          append(createNewPasswordCred({
            url: origin, username: request.username, password: "", description: "", passkeys: [passkey],
          }));
        }
      });
      await checkTab();
      finish(target, { response });
    } else {
      const key = await withCurrentLogins(logins =>
        matchingKeys(logins, request).find(key => key.id === selection));
      check();
      if (!key) throw new Error("Passkey removed");
      const response = await signPasskey(request, key, verified);
      await checkTab();
      finish(target, { response });
    }
  }

  return <section className="text-sm space-y-2">
    {!prompt && <p className="hint">{origin}</p>}
    {!enabled ? <Button variant="outline" size="sm" className="bg-accent text-violet-200 border-violet-400/20 w-full" onClick={() => { setError(""); setEnabled(true); }}>
      <Fingerprint size={17} />Use passkeys on this tab
    </Button> : !prompt ? <div className="flex items-center justify-between gap-2">
      <p>{ready ? "Ready. Create a passkey or sign in on the site." : "Connecting…"}</p>
      <Button variant="outline" size="sm" className="border-purple-300/60 bg-transparent text-purple-200" onClick={() => setEnabled(false)}>Stop</Button>
    </div> :
      <PasskeyPrompt key={prompt.id} request={prompt.request}
        logins={flattenCredsByUrl(credsUrl).filter(isPasswordAdditionCred)}
        approve={(password, selection, base) => approve(prompt, password, selection, base)}
        cancel={native => finish(prompt, { native })} />}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>;
}

type PromptProps = {
  request: PasskeyRequest;
  logins: PasswordAdditionCred[];
  approve: (password: string, selection: string, base?: PasswordAdditionCred) => Promise<void>;
  cancel: (native: boolean) => void;
};

function PasskeyPrompt({ request, logins, approve, cancel }: PromptProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.scrollIntoView({ block: "nearest" }); }, []);
  const create = request.kind === "create";
  const keys = matchingKeys(logins, request);
  const candidates = logins.filter(login => credentialOrigin(login.url) === request.origin);
  const [selection, setSelection] = useState(() => create
    ? String(candidates.find(login => login.username === request.username)?.id ?? "new")
    : keys[0]?.id ?? "");
  const base = candidates.find(login => String(login.id) === selection);
  const blocked = request.requireVerification && vaultFrequency() === "device";
  const verify = vaultFrequency() === "idle" || request.requireVerification;
  const unavailable = create ? keys.length > 0 : !keys.length;
  const valid = create ? selection === "new" || !!base : keys.some(key => key.id === selection);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blocked || unavailable || !valid) return;
    const input = event.currentTarget.elements.namedItem("passphrase") as HTMLInputElement;
    const password = input?.value ?? "";
    if (input) input.value = "";
    setBusy(true);
    setError(false);
    try { await approve(password, selection, base); }
    catch { setBusy(false); setError(true); }
  }
  return <form ref={form} className="space-y-3 surface border-violet-400 scroll-mt-16" onSubmit={submit}>
    <h3 className="font-semibold text-base flex gap-2 items-center"><Fingerprint size={18} className="text-violet-300" />{create ? "Create a passkey" : "Sign in with a passkey"}</h3>
    <p className="break-all">{request.origin}</p>
    <p className="break-all">Passkey for <strong>{request.rpId}</strong>{create && <> · <bdi>{request.username}</bdi></>}</p>
    {blocked ? <p role="alert">This site requires verification. Add a passphrase in Settings or use the browser instead.</p> :
      unavailable ? <p role="alert">{create ? "This passkey is already registered." : "No matching passkeys in this vault."}</p> : <>
      <label className="field">{create ? "Save to" : "Account"}
        <select className="w-full rounded-lg border border-input bg-background p-2 h-10" value={selection} disabled={busy}
          onChange={event => setSelection(event.target.value)}>
          {create ? <>
            <option value="new">New login</option>
            {candidates.map(login => <option key={login.id} value={login.id}>{login.username}</option>)}
          </> : keys.map(key => <option key={key.id} value={key.id}>{key.username} · {new Date(key.createdAt).toLocaleDateString()}</option>)}
        </select>
      </label>
      {verify ? <SecretInput id="passkey-passphrase" label="Local vault passphrase" className="bg-background text-white"
        name="passphrase" required disabled={busy} /> :
        <p className="hint">Check the site and account before you confirm.</p>}
      {error && <p role="alert" className="text-red-300">Could not verify or complete this request. Check the passphrase and login.</p>}
      <Button type="submit" className="w-full" disabled={!valid || busy}>{busy ? "Verifying…" : create ? "Save passkey" : "Sign in"}</Button>
    </>}
    <div className="flex justify-between">
      <button type="button" className="text-action" onClick={() => cancel(true)} disabled={busy}>Use browser instead</button>
      <button type="button" className="text-action" onClick={() => cancel(false)}>Cancel</button>
    </div>
  </form>;
}
