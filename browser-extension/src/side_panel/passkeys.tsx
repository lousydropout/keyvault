import { useMachine } from "@xstate/react";
import { passkeyApprovalMachine, passkeyPanelMachine } from "@/machines/passkey.machine";
import { SettingsGroup } from "@/components/SettingsGroup";
import { activeSite } from "../utils/activeSite";
import { Fingerprint } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SecretInput } from "@/components/SecretInput";
import { useLoginIndex } from "@/hooks/useLoginIndex";
import { openLogin, type LoginSummary } from "@/utils/loginIndex";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { credentialOrigin } from "@/utils/credentialOrigin";
import {
  createNewPasswordCred, updatePasswordCred, type PasswordAdditionCred,
} from "@/utils/credentials";
import { sessionId, sessionExpired, vaultFrequency, verifyPassphrase } from "@/utils/localVault";
import { withCurrentLogins } from "@/utils/loginStore";
import { createPasskey, matchesRequest, parsePasskeyRequest, signPasskey, type PasskeyRequest } from "@/utils/passkeys";

type Props = { tabId: number; origin: string };
type Prompt = { id: string; request: PasskeyRequest };

const modes = {
  automatic: "When the panel is open and unlocked, requests from the active HTTPS tab appear here.",
  manual: "Choose Vault → This site → Use passkeys on this tab before starting a request. Switching tabs or leaving This site disconnects it.",
  disabled: "Your browser handles passkeys. Saved passkeys stay in your vault.",
};
type Mode = keyof typeof modes;

function usePasskeyMode() {
  const [mode, save, loaded, error] = useBrowserStoreLocal<Mode>("passkeyMode", "automatic");
  // Don't attach while loading or if the profile contains an unknown setting.
  const valid = Object.hasOwn(modes, mode);
  return { mode: loaded && valid ? mode : undefined, save, error: error || !valid };
}

export function PasskeySettings() {
  const { mode, save, error } = usePasskeyMode();
  const [popup, savePopup, ready, popupError] = useBrowserStoreLocal("passkeyPopup", true);
  const automatic = mode === "automatic" && import.meta.env.MODE !== "firefox";
  const detail = error || popupError ? <span role="alert">Could not save or read this setting. Try again.</span>
    : !mode || !ready ? "Checking settings…"
    : automatic ? <span role="status">{popup ? "Panel + popup" : "Panel only"}</span>
    : mode === "disabled" ? "Disabled" : "Manual";
  return <SettingsGroup title="Passkeys" icon={Fingerprint} detail={detail}>
    <label className="field">Passkey prompts
      <select className="w-full rounded-lg border border-input bg-background p-2 h-10"
        value={mode ?? "disabled"} disabled={!mode && !error}
        onChange={event => void save(event.target.value as Mode)}>
        <option value="automatic">Automatic</option>
        <option value="manual">Manual</option>
        <option value="disabled">Disabled</option>
      </select>
    </label>
    {automatic && <>
      <div className="row">
        <label htmlFor="passkey-popup" className="cursor-pointer">Show passkey requests when the panel is closed</label>
        <Switch id="passkey-popup" checked={ready && popup} disabled={!ready}
          onCheckedChange={value => void savePopup(value)} />
      </div>
      {ready && !popupError && <p className="hint">{popup
        ? "The unlocked panel asks for approval first. With the panel closed, click the site’s passkey button to open a Keyvault popup."
        : "Keep the panel open and unlocked for Keyvault to prompt you. With the panel closed, your browser handles passkeys."}</p>}
    </>}
    {mode && !automatic && <p className="hint">{modes[mode]} {mode !== "disabled" && "You approve each request."}</p>}
  </SettingsGroup>;
}

// Mounted only in an unlocked dashboard. The connection survives navigation
// inside Keyvault, but a new tab or document always gets a fresh session.
export function AutomaticPasskeys() {
  const { mode } = usePasskeyMode();
  return mode === "automatic" ? <ActiveTabPasskeys /> : null;
}

function ActiveTabPasskeys() {
  const [tab, origin] = useCurrentTab();
  return origin && tab?.id !== undefined
    ? <PasskeyControl key={tab.id + origin} tabId={tab.id} origin={origin} automatic /> : null;
}

export function ManualPasskeys(props: Props) {
  const { mode } = usePasskeyMode();
  return mode === "manual" ? <PasskeyControl {...props} automatic={false} /> : null;
}

function matchingKeys(logins: PasswordAdditionCred[], request: PasskeyRequest) {
  return logins.flatMap(login => login.passkeys ?? []).filter(key => matchesRequest(request, key));
}

function PasskeyControl({ tabId, origin, automatic }: Props & { automatic: boolean }) {
  const [state, send, actor] = useMachine(passkeyPanelMachine, { input: { automatic } });
  const { prompt, error, serial } = state.context;
  const enabled = state.matches("active");
  const ready = state.matches({ active: "ready" });
  const port = useRef<chrome.runtime.Port>();

  useEffect(() => {
    if (!enabled) return;
    let connection: chrome.runtime.Port;
    try {
      connection = chrome.tabs.connect(tabId, { name: "keyvault-passkeys", frameId: 0 });
    } catch {
      send({ type: "DISCONNECTED" });
      return;
    }
    port.current = connection;
    function disconnect() {
      if (port.current !== connection) return;
      port.current = undefined;
      send({ type: "DISCONNECTED" });
    }
    connection.onDisconnect.addListener(disconnect);
    connection.onMessage.addListener(message => {
      if (port.current !== connection) return;
      if (message.type === "ready" && message.origin === origin) {
        send({ type: "READY" });
        return;
      }
      const id = message.id;
      if (typeof id !== "string" || id.length !== 36) return;
      if (message.type === "cancel") return send({ type: "CANCEL", id });
      if (message.type !== "request" || !actor.getSnapshot().matches({ active: "ready" })) return;
      try {
        const request = parsePasskeyRequest(message.options, origin);
        send({ type: "REQUEST", prompt: { id, request } });
      } catch {
        send({ type: "INVALID" });
        try { connection.postMessage({ id }); } catch { disconnect(); }
      }
    });
    return () => {
      port.current = undefined;
      connection.disconnect();
    };
  }, [enabled, origin, tabId, actor, send]);

  function isCurrent(target: Prompt) {
    return !!port.current && actor.getSnapshot().context.prompt === target;
  }

  function finish(target: Prompt, result: { response?: object; native?: boolean }) {
    if (!port.current || !isCurrent(target)) return;
    try {
      port.current.postMessage({ id: target.id, ...result });
      send({ type: "FINISHED", prompt: target });
    } catch { send({ type: "DISCONNECTED" }); }
  }

  if (prompt) return <PasskeyDialog key={serial} request={prompt.request}
    approve={async (password, selection, base) => {
      const response = await approvePasskey(prompt.request, password, selection, base,
        () => isCurrent(prompt), async () => {
          const active = await activeSite();
          if (active?.id !== tabId || credentialOrigin(active.origin) !== origin) throw new Error("Wrong site");
        });
      finish(prompt, { response });
    }}
    cancel={native => finish(prompt, { native })} />;
  if (automatic) return error ? <p className="px-4 pt-3" role="alert">{error}</p> : null;
  return <section className="text-sm space-y-2">
    <p className="hint">{origin}</p>
    {!enabled ? <Button variant="outline" size="sm" className="bg-accent text-violet-200 border-violet-400/20 w-full" onClick={() => send({ type: "CONNECT" })}>
      <Fingerprint size={17} />Use passkeys on this tab
    </Button> : <div className="flex items-center justify-between gap-2">
      <p>{ready ? "Ready. Create a passkey or sign in on the site." : "Connecting…"}</p>
      <Button variant="outline" size="sm" className="border-purple-300/60 bg-transparent text-purple-200" onClick={() => send({ type: "STOP" })}>Stop</Button>
    </div>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>;
}

export async function approvePasskey(request: PasskeyRequest, password: string, selection: string,
  base: LoginSummary | undefined, current: () => boolean, checkDocument: () => Promise<void>,
  freshUnlock = false) {
  const session = sessionId();
  function check() {
    if (sessionExpired() || session !== sessionId() || !current()) throw new Error("Cancelled");
  }
  async function checkTab() {
    check();
    await checkDocument();
    check();
  }
  const verified = vaultFrequency() === "idle" || request.requireVerification === true;
  if (verified && !freshUnlock) await verifyPassphrase(password);
  await checkTab();
  if (request.kind === "create") {
    const original = base && await openLogin(base);
    const { passkey, response } = await createPasskey(request, verified);
    await checkTab();
    await withCurrentLogins((logins, append) => {
      check();
      if (matchingKeys(logins, request).length) throw new Error("Excluded passkey");
      if (original) {
        append(updatePasswordCred(original, { passkeys: [...(original.passkeys ?? []), passkey] }), original);
      } else {
        append(createNewPasswordCred({
          url: request.origin, username: request.username, password: "", description: "", passkeys: [passkey],
        }));
      }
    });
    await checkTab();
    return response;
  } else {
    const key = await withCurrentLogins(logins =>
      matchingKeys(logins, request).find(key => key.id === selection));
    check();
    if (!key) throw new Error("Passkey removed");
    const response = await signPasskey(request, key, verified);
    await checkTab();
    return response;
  }
}

type PromptProps = {
  freshUnlock?: boolean;
  request: PasskeyRequest;
  approve: (password: string, selection: string, base?: LoginSummary) => Promise<void>;
  cancel: (native: boolean) => void;
};

export function PasskeyDialog(props: PromptProps) {
  const { request, cancel } = props;
  const { logins, error: loadError } = useLoginIndex();
  const [state, send, actor] = useMachine(passkeyApprovalMachine);
  const busy = !state.matches("review");
  function decline(native: boolean) {
    if (!actor.getSnapshot().matches("review")) return;
    send({ type: native ? "BROWSER" : "DENY" });
    cancel(native);
  }
  const approve: PromptProps["approve"] = async (password, selection, base) => {
    if (!actor.getSnapshot().matches("review")) return;
    send({ type: "APPROVE" });
    try {
      await props.approve(password, selection, base);
      send({ type: "SUCCEEDED" });
    } catch { send({ type: "FAILED" }); }
  };
  return <AlertDialog open onOpenChange={open => { if (!open) decline(false); }}>
    <AlertDialogContent className="w-[calc(100%-2rem)] max-w-sm max-h-[90vh] overflow-y-auto rounded-xl p-4">
      <AlertDialogTitle className="flex gap-2 items-center">
        <Fingerprint size={21} className="text-violet-300" />
        {request.kind === "create" ? "Create a passkey?" : "Sign in with a passkey?"}
      </AlertDialogTitle>
      <AlertDialogDescription asChild>
        <div className="rounded-lg bg-card p-3 space-y-1">
          <p className="break-all text-foreground font-medium">{request.origin}</p>
          <p>Passkey for <strong>{request.rpId}</strong></p>
          {request.kind === "create" && <p>Account · <bdi>{request.username}</bdi></p>}
        </div>
      </AlertDialogDescription>
      {loadError ? <p role="alert">Could not read saved logins.</p> :
        !logins ? <p role="status">Checking logins…</p> :
        <PasskeyPrompt {...props} approve={approve} busy={busy} error={state.matches({ review: "retry" })}
          logins={logins} />}
      <div className="flex justify-between gap-2">
        <button type="button" className="text-action" onClick={() => decline(true)} disabled={busy}>Use browser instead</button>
        <AlertDialogCancel className="mt-0" disabled={busy}>Deny</AlertDialogCancel>
      </div>
    </AlertDialogContent>
  </AlertDialog>;
}

function PasskeyPrompt({ request, logins, approve, freshUnlock, busy, error }: PromptProps & {
  logins: LoginSummary[]; busy: boolean; error: boolean;
}) {
  const create = request.kind === "create";
  const keys = logins.flatMap(login => login.passkeys ?? []).filter(key => matchesRequest(request, key));
  const candidates = logins.filter(login => credentialOrigin(login.url) === request.origin);
  const [selection, setSelection] = useState(() => create
    ? String(candidates.find(login => login.username === request.username)?.id ?? "new")
    : keys[0]?.id ?? "");
  const base = candidates.find(login => String(login.id) === selection);
  const blocked = request.requireVerification && vaultFrequency() === "device";
  const verify = !freshUnlock && (vaultFrequency() === "idle" || request.requireVerification);
  const unavailable = create ? keys.length > 0 : !keys.length;
  const valid = create ? selection === "new" || !!base : keys.some(key => key.id === selection);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blocked || unavailable || !valid) return;
    const input = event.currentTarget.elements.namedItem("passphrase") as HTMLInputElement;
    const password = input?.value ?? "";
    if (input) input.value = "";
    await approve(password, selection, base);
  }
  return <form className="space-y-3" onSubmit={submit}>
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
  </form>;
}
