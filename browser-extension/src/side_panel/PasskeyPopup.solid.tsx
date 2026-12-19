/** @jsxImportSource @solidjs/web */
import { createSignal, onSettled, Show } from "solid-js";
import { closeVault, sessionId } from "@/utils/localVault";
import { parsePasskeyRequest, type PasskeyRequest } from "@/utils/passkeys";
import { VaultGate } from "./VaultGate.solid";
import { approvePasskey } from "@/utils/approvePasskey";
import { PasskeyDialog } from "./PasskeyDialog.solid";

// One window, one document-bound request. Never mount the normal dashboard,
// start background sync, or request the current tab of the popup window.
export function PasskeyPopup() {
  const [request, setRequest] = createSignal<PasskeyRequest>();
  const [fresh, setFresh] = createSignal<number>();
  let connection: chrome.runtime.Port | undefined;
  let checking: { resolve: () => void; reject: () => void } | undefined;

  onSettled(() => {
    document.title = "Keyvault · Passkey approval";
    const port = chrome.runtime.connect({ name: "keyvault-popup-approval" });
    connection = port;
    const timer = setInterval(() => port.postMessage({ type: "ping" }), 20000);
    function close() {
      if (connection !== port) return;
      connection = undefined;
      clearInterval(timer);
      checking?.reject();
      closeVault();
      port.disconnect();
      window.close();
    }
    port.onDisconnect.addListener(close);
    window.addEventListener("pagehide", close);
    port.onMessage.addListener(message => {
      if (message.type === "checked") {
        checking?.resolve();
        checking = undefined;
      } else if (message.type === "request") {
        try { setRequest(parsePasskeyRequest(message.options, message.origin)); }
        catch { close(); }
      }
    });
    return () => { window.removeEventListener("pagehide", close); close(); };
  });

  const cancel = (native: boolean) => connection?.postMessage({ type: native ? "finish" : "deny", native });
  return <Show keyed when={request()} fallback={<p class="page" role="status">Checking passkey request…</p>}>
    {target => <VaultGate approval={{ origin: target.origin, unlock: () => setFresh(sessionId()), cancel }}
      dashboard={() => <PasskeyDialog request={target} freshUnlock={fresh() === sessionId()} cancel={cancel}
        approve={async (password, selection, base) => {
          const response = await approvePasskey(target, password, selection, base,
            () => !!connection && target === request(), () => new Promise<void>((resolve, reject) => {
              if (!connection || checking) return reject();
              checking = { resolve, reject };
              connection.postMessage({ type: "check" });
            }), fresh() === sessionId());
          connection?.postMessage({ type: "finish", response });
        }} />} />}
  </Show>;
}
