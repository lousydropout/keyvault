/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, Show, untrack } from "solid-js";
import { createActor } from "xstate";
import { createActorSnapshot } from "@/components/solidActor";
import { mountSolid } from "@/components/mountSolid";
import { Button, Icon } from "@/components/controls.solid";
import { PasskeyDialog } from "./PasskeyDialog.solid";
import { passkeyPanelMachine } from "@/machines/passkey.machine";
import { activeSite } from "../utils/activeSite";
import { credentialOrigin } from "@/utils/credentialOrigin";
import { approvePasskey } from "@/utils/approvePasskey";
import { parsePasskeyRequest, type PasskeyRequest } from "@/utils/passkeys";
type Prompt = { id: string; request: PasskeyRequest };

type ControlProps = { tabId: number; origin: string; automatic: boolean };

// Each tab, origin or mode change creates a new keyed host and a fresh port.
export function PasskeyControl({ tabId, origin, automatic }: ControlProps) {
  const actor = createActor(passkeyPanelMachine, { input: { automatic } });
  const state = createActorSnapshot(actor);
  const send = actor.send.bind(actor);
  const enabled = createMemo(() => state().matches("active"));
  const ready = () => state().matches({ active: "ready" });
  const error = () => state().context.error;
  let port: chrome.runtime.Port | undefined;

  createEffect(enabled, active => {
    if (!active) return;
    let connection: chrome.runtime.Port;
    try {
      connection = chrome.tabs.connect(tabId, { name: "keyvault-passkeys", frameId: 0 });
    } catch {
      send({ type: "DISCONNECTED" });
      return;
    }
    port = connection;
    function disconnect() {
      if (port !== connection) return;
      port = undefined;
      send({ type: "DISCONNECTED" });
    }
    connection.onDisconnect.addListener(disconnect);
    connection.onMessage.addListener(message => {
      if (port !== connection) return;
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
      port = undefined;
      connection.disconnect();
    };
  });

  function isCurrent(target: Prompt) {
    return !!port && actor.getSnapshot().context.prompt === target;
  }

  function finish(target: Prompt, result: { response?: object; native?: boolean }) {
    if (!port || !isCurrent(target)) return;
    try {
      port.postMessage({ id: target.id, ...result });
      send({ type: "FINISHED", prompt: target });
    } catch { send({ type: "DISCONNECTED" }); }
  }

  function settings() {
    if (automatic) return <Show when={error()}><p class="px-4 pt-3" role="alert">{error()}</p></Show>;
    return <section class="text-sm space-y-2">
      <p class="hint">{origin}</p>
      {!enabled() ? <Button variant="outline" size="sm" class="bg-accent text-violet-200 border-violet-400/20 w-full" onClick={() => send({ type: "CONNECT" })}>
        <Icon name="fingerprint" size={17} />Use passkeys on this tab
      </Button> : <div class="flex items-center justify-between gap-2">
        <p>{ready() ? "Ready. Create a passkey or sign in on the site." : "Connecting…"}</p>
        <Button variant="outline" size="sm" class="border-purple-300/60 bg-transparent text-purple-200" onClick={() => send({ type: "STOP" })}>Stop</Button>
      </div>}
      {error() && <p role="alert" class="text-red-300">{error()}</p>}
    </section>;
  }

  return <Show keyed when={state().context.prompt} fallback={settings()}>
    {prompt => <PasskeyDialog request={prompt.request}
      approve={async (password, selection, base) => {
        const response = await approvePasskey(prompt.request, password, selection, base,
          () => isCurrent(prompt), async () => {
            const active = await activeSite();
            if (active?.id !== tabId || credentialOrigin(active.origin) !== origin) throw new Error("Wrong site");
          });
        finish(prompt, { response });
      }}
      cancel={native => finish(prompt, { native })} />}
  </Show>;
}

export const mountPasskeyControl = mountSolid<ControlProps>(props => PasskeyControl(untrack(props)));
