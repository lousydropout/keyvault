// The isolated top frame chooses the route. No page message can name a tab,
// supply an origin, request a vault unlock or select an extension action.
(() => {
  if (window !== top || location.protocol !== "https:" || !isSecureContext) return;
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.id) return;
  let panel, page, popup, optedIn = false, generation = 0;
  let gesture = -Infinity;
  const events = ["pointerdown", "touchend", "keydown"];
  const interacted = event => {
    if (!panel && event.isTrusted && !event.repeat && !event.isComposing) gesture = performance.now();
  };
  function allowPopup(enabled) {
    optedIn = enabled;
    gesture = -Infinity;
    for (const type of events) {
      if (enabled) window.addEventListener(type, interacted, true);
      else window.removeEventListener(type, interacted, true);
    }
  }

  function stop() {
    gesture = -Infinity;
    if (popup) popup.port.disconnect();
    popup = undefined;
    page?.postMessage({ type: "stop" });
    page?.close();
    page = undefined;
  }

  function requestPopup(id, options) {
    if (popup) return;
    if (!document.hasFocus() || document.hidden || !navigator.userActivation.isActive ||
        performance.now() - gesture > 5000 || !runtime.id) {
      page.postMessage({ id, native: true });
      return;
    }
    gesture = -Infinity;
    if (!options || !["create", "get"].includes(options.kind) || !Array.isArray(options.ids) ||
        (options.rpId !== undefined && (typeof options.rpId !== "string" || options.rpId.length > 253)) ||
        (options.kind === "create" && (typeof options.username !== "string" || options.username.length > 256 ||
          typeof options.userHandle !== "string" || options.userHandle.length > 86)) ||
        options.ids.length > 256 || typeof options.challenge !== "string" || options.challenge.length > 5462 ||
        options.ids.some(id => typeof id !== "string" || id.length > 1364)) {
      page.postMessage({ id });
      return;
    }
    const port = runtime.connect({ name: "keyvault-popup-source" });
    popup = { port, id };
    function finish(result) {
      if (popup?.port !== port) return;
      popup = undefined;
      port.disconnect();
      page?.postMessage({ id, response: result?.response, native: result?.native });
    }
    port.onDisconnect.addListener(() => finish());
    port.onMessage.addListener(finish);
    try {
      const { kind, ids, challenge, rpId, username, userHandle, es256, credProps, requireVerification } = options;
      port.postMessage({ kind, ids, challenge, rpId, requireVerification: requireVerification === true,
        ...(kind === "create" && { username, userHandle, es256: es256 === true, credProps: credProps === true }) });
    } catch { finish(); }
  }

  function connect() {
    if (page || (!panel && !optedIn)) return;
    const channel = new MessageChannel();
    page = channel.port1;
    page.onmessage = ({ data }) => {
      if (page !== channel.port1) return;
      if (data?.type === "ready") return panel?.postMessage({ type: "ready", origin: location.origin });
      if (typeof data?.id !== "string" || data.id.length !== 36 ||
          (data.type !== "cancel" && data.type !== "request")) return;
      if (panel) panel.postMessage({ type: data.type, id: data.id, options: data.options });
      else if (data.type === "request") requestPopup(data.id, data.options);
      else if (popup?.id === data.id) {
        popup.port.disconnect();
        popup = undefined;
      }
    };
    window.postMessage({ type: "keyvault-passkey-start" }, location.origin, [channel.port2]);
  }

  runtime.onConnect.addListener(port => {
    if (!runtime.id || port.name !== "keyvault-passkeys" || port.sender?.id !== runtime.id) return;
    stop();
    panel?.disconnect();
    panel = port;
    port.onMessage.addListener(data => { if (panel === port) page?.postMessage(data); });
    port.onDisconnect.addListener(() => {
      if (panel !== port) return;
      panel = undefined;
      stop();
      connect();
    });
    connect();
  });
  async function refresh() {
    const check = ++generation;
    let enabled = false;
    try { enabled = await runtime.sendMessage({ type: "keyvault-popup-enabled" }); } catch { /* Reloaded extension. */ }
    if (check !== generation) return;
    allowPopup(enabled === true);
    if (optedIn) connect();
    else if (!panel) stop();
  }
  runtime.onMessage.addListener((message, sender) => {
    if (sender.id === runtime.id && message?.type === "keyvault-popup-refresh") void refresh();
  });
  window.addEventListener("pagehide", () => {
    generation++;
    allowPopup(false);
    panel?.disconnect();
    panel = undefined;
    stop();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) void refresh(); });
  void refresh();
})();
