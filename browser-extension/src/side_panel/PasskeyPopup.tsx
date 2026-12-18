import { useCallback, useEffect, useRef, useState } from "react";
import { closeVault, sessionId } from "@/utils/localVault";
import { parsePasskeyRequest, type PasskeyRequest } from "@/utils/passkeys";
import { VaultGate } from "./VaultGate";
import { approvePasskey } from "@/utils/approvePasskey";
import { PasskeyDialog } from "./passkeys";

// One window, one document-bound request. Never mount the normal dashboard,
// start background sync, or request the current tab of the popup window.
export function PasskeyPopup() {
  const [request, setRequest] = useState<PasskeyRequest>();
  const [fresh, setFresh] = useState<number>();
  const connection = useRef<chrome.runtime.Port>();
  const checking = useRef<{ resolve: () => void; reject: () => void }>();

  useEffect(() => {
    document.title = "Keyvault · Passkey approval";
    const port = chrome.runtime.connect({ name: "keyvault-popup-approval" });
    connection.current = port;
    const timer = setInterval(() => port.postMessage({ type: "ping" }), 20000);
    function close() {
      if (connection.current !== port) return;
      connection.current = undefined;
      clearInterval(timer);
      checking.current?.reject();
      closeVault();
      port.disconnect();
      window.close();
    }
    port.onDisconnect.addListener(close);
    window.addEventListener("pagehide", close);
    port.onMessage.addListener(message => {
      if (message.type === "checked") {
        checking.current?.resolve();
        checking.current = undefined;
      } else if (message.type === "request") {
        try { setRequest(parsePasskeyRequest(message.options, message.origin)); }
        catch { close(); }
      }
    });
    return () => { window.removeEventListener("pagehide", close); close(); };
  }, []);

  const cancel = useCallback((native: boolean) => connection.current?.postMessage({ type: native ? "finish" : "deny", native }), []);
  if (!request) return <p className="page">Checking passkey request…</p>;
  const verified = fresh === sessionId();
  return <VaultGate approval={{ origin: request.origin, unlock: () => setFresh(sessionId()), cancel }}>
    <PasskeyDialog request={request} freshUnlock={verified} cancel={cancel}
      approve={async (password, selection, base) => {
        const response = await approvePasskey(request, password, selection, base,
          () => !!connection.current, () => new Promise<void>((resolve, reject) => {
            if (!connection.current || checking.current) return reject();
            checking.current = { resolve, reject };
            connection.current.postMessage({ type: "check" });
          }), verified);
        connection.current?.postMessage({ type: "finish", response });
      }} />
  </VaultGate>;
}
