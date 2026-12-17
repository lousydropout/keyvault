// Isolated world. Only an extension panel can open the tab port. Page data
// never supplies the origin, response destination, or an extension action.
(() => {
  if (window !== top || location.protocol !== "https:" || !isSecureContext) return;
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== "keyvault-passkeys" || port.sender?.id !== chrome.runtime.id) return;
    const channel = new MessageChannel();
    const page = channel.port1;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      page.postMessage({ type: "stop" });
      page.close();
      port.disconnect();
      window.removeEventListener("pagehide", close);
    }
    window.addEventListener("pagehide", close);
    port.onDisconnect.addListener(close);
    port.onMessage.addListener(data => page.postMessage(data));
    page.onmessage = ({ data }) => {
      if (closed) return;
      if (data?.type === "ready") port.postMessage({ type: "ready", origin: location.origin });
      if (data?.type === "cancel" || data?.type === "request") {
        port.postMessage({ type: data.type, id: data.id, options: data.options });
      }
    };
    window.postMessage({ type: "keyvault-passkey-start" }, location.origin, [channel.port2]);
  });
})();
