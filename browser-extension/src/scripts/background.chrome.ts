import { hasSiteAccess } from "../utils/siteAccess";
// Keep extension storage private to trusted contexts. A passkey request
// reaches the worker through a document-bound channel.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Optional. The worker must also handle a screen lock while no panel is open.
// Ordinary idle/active events never extend the session and are not recorded.
function onIdleState(state: chrome.idle.IdleState) {
  if (state === "locked") void chrome.storage.session.remove("keyvaultScreenUnlock");
}
function listenForLock() {
  chrome.idle?.onStateChanged.addListener(onIdleState);
}
listenForLock();
chrome.permissions.onAdded.addListener(grant => {
  if (grant.permissions?.includes("idle")) listenForLock();
});
chrome.permissions.onRemoved.addListener(grant => {
  if (grant.permissions?.includes("idle")) void chrome.storage.session.remove("keyvaultScreenUnlock");
});

// Route one short-lived request. The worker never opens the vault. The
// requesting document and approval page each own one end of a live port.
const approvalUrl = chrome.runtime.getURL("side_panel/index.html#passkey-approval");
const popupFields = ["passkeyPopup", "passkeyMode", "step"];
async function popupEnabled() {
  const data = await chrome.storage.local.get(popupFields);
  // Automatic includes the popup unless this profile explicitly opted out.
  return (data.passkeyPopup === undefined || data.passkeyPopup === "true") &&
    (data.passkeyMode === undefined || data.passkeyMode === '"automatic"') &&
    (data.step === "3" || data.step === "4");
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "keyvault-popup-enabled" || sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 || !sender.origin?.startsWith("https://")) return;
  void popupEnabled().then(reply, () => reply(false));
  return true;
});

type Route = {
  source: chrome.runtime.Port;
  tab: number;
  window: number;
  document: string;
  origin: string;
  popup?: Promise<chrome.windows.Window | undefined>;
  approval?: chrome.runtime.Port;
  options: unknown;
  timer: ReturnType<typeof setTimeout>;
};
let pending: Route | undefined;
let lastOpened = 0;

function finish(route: Route, result: { native?: boolean; response?: unknown } = {}) {
  if (route !== pending) return;
  pending = undefined;
  clearTimeout(route.timer);
  const respond = () => {
    try { route.source.postMessage(result); } catch { /* Document closed. */ }
  };
  // Native WebAuthn needs the requesting page to have focus again.
  if (!result.native) respond();
  route.approval?.disconnect();
  void Promise.resolve(route.popup).then(async win => {
    if (win?.id !== undefined) await chrome.windows.remove(win.id);
  }).catch(() => {}).then(() => { if (result.native) respond(); });
}

async function valid(route: Route, opening = false) {
  const [tab] = await chrome.tabs.query({ windowId: route.window, active: true });
  if (tab?.id !== route.tab || (opening && !(await chrome.windows.get(route.window)).focused)) return false;
  const origin = await chrome.tabs.sendMessage(route.tab, { type: "FROM_EXTENSION", action: "readOrigin" },
    { documentId: route.document });
  return origin === route.origin && await hasSiteAccess(route.tab, route.origin, route.document) &&
    await popupEnabled() && route === pending;
}

async function start(source: chrome.runtime.Port, options: unknown) {
  const sender = source.sender;
  const tab = sender?.tab;
  if (!sender || sender.frameId !== 0 || !sender.documentId || !sender.origin?.startsWith("https://") ||
      tab?.id === undefined || !tab.active || !options || JSON.stringify(options).length > 400000) {
    source.disconnect();
    return;
  }
  if (pending || Date.now() - lastOpened < 750) { source.postMessage({}); return; }
  const route: Route = {
    source, tab: tab.id, window: tab.windowId, document: sender.documentId, origin: sender.origin,
    options, timer: setTimeout(() => finish(route), 120000),
  };
  pending = route;
  source.onDisconnect.addListener(() => finish(route));
  try {
    if (!await valid(route, true)) return finish(route);
    lastOpened = Date.now();
    route.popup = chrome.windows.create({ url: approvalUrl, type: "popup", width: 420, height: 600, focused: true });
    const win = await route.popup;
    if (win?.id === undefined) finish(route, { native: true });
  } catch { finish(route, { native: true }); }
}

async function attach(route: Route, approval: chrome.runtime.Port) {
  const win = await route.popup;
  const sender = approval.sender;
  if (!win || !sender?.tab || sender.url !== approvalUrl || sender.tab.windowId !== win.id ||
      sender.tab.id !== win.tabs?.[0]?.id || route !== pending || route.approval) {
    approval.disconnect();
    return;
  }
  route.approval = approval;
  approval.onDisconnect.addListener(() => finish(route));
  approval.onMessage.addListener(async message => {
    if (pending !== route || message?.type === "ping") return;
    if (message?.type === "deny") return finish(route);
    try {
      if (!await valid(route)) return finish(route);
      if (message.type === "check") approval.postMessage({ type: "checked" });
      if (message.type === "finish") finish(route, { native: message.native, response: message.response });
    } catch { finish(route); }
  });
  if (!await valid(route)) return finish(route);
  approval.postMessage({ type: "request", origin: route.origin, options: route.options });
}

chrome.runtime.onConnect.addListener(port => {
  if (port.sender?.id !== chrome.runtime.id) return;
  if (port.name === "keyvault-popup-source") {
    const first = (options: unknown) => {
      port.onMessage.removeListener(first);
      void start(port, options);
    };
    port.onMessage.addListener(first);
  } else if (port.name === "keyvault-popup-approval") {
    if (!pending) return port.disconnect();
    const route = pending;
    void attach(route, port).catch(() => finish(route));
  }
});
chrome.tabs.onActivated.addListener(({ windowId, tabId }) => {
  if (pending && pending.window === windowId && pending.tab !== tabId) finish(pending);
});
chrome.windows.onRemoved.addListener(id => {
  const route = pending;
  if (route) void route.popup?.then(win => { if (win?.id === id) finish(route); }).catch(() => {});
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !popupFields.some(key => key in changes)) return;
  if (pending) finish(pending);
  void chrome.tabs.query({}).then(tabs => {
    for (const tab of tabs) if (tab.id !== undefined)
      void chrome.tabs.sendMessage(tab.id, { type: "keyvault-popup-refresh" }, { frameId: 0 }).catch(() => {});
  });
});
