import { credentialOrigin } from "./credentialOrigin";

// A visible tab URL can justify offering a reload, never a credential match.
export type ActiveSite = { id?: number; origin?: string; refreshOrigin?: string };

export function refreshableOrigin(tab: Pick<chrome.tabs.Tab, "url" | "pendingUrl" | "status">) {
  if (!tab.url || tab.pendingUrl || tab.status === "loading") return;
  const origin = credentialOrigin(tab.url);
  if (!origin || origin === "https://chromewebstore.google.com" ||
      (origin === "https://chrome.google.com" && new URL(tab.url).pathname.startsWith("/webstore"))) return;
  return origin;
}

async function readOrigin(id: number) {
  try {
    const origin: unknown = await chrome.tabs.sendMessage(id,
      { type: "FROM_EXTENSION", action: "readOrigin" }, { frameId: 0 });
    if (typeof origin === "string" && new URL(origin).origin === origin) return origin;
  } catch { /* Browser pages, restricted sites and navigations may have no receiver. */ }
}

// Always obtain Chrome's origin from our isolated top-frame listener. Only the
// vault list may repair a stale listener. Fill and approval checks fail closed.
export async function activeSite(reconnect = false): Promise<ActiveSite> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const id = tab?.id;
  if (id === undefined) return {};
  if (import.meta.env.MODE === "firefox") {
    try {
      const url = new URL(tab.url ?? "");
      return url.username || url.password ? { id } : { id, origin: url.origin };
    } catch { return { id }; }
  }

  const origin = await readOrigin(id);
  // A listener can survive a change to On click until the document reloads.
  // Static content-script grants appear in getAll even when tab.url is hidden.
  if (origin) {
    try {
      const { origins } = await chrome.permissions.getAll();
      if (!origins?.includes("https://*/*")) {
        // Verify a specific site or temporary toolbar grant in the top frame.
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId: id, frameIds: [0] }, world: "ISOLATED", func: () => location.origin,
        });
        if (frame?.result !== origin) return { id };
      }
    } catch { return { id }; }
  }
  if (origin || !reconnect) return { id, origin };
  const refreshOrigin = refreshableOrigin(tab);
  if (!refreshOrigin) return { id };
  // A toolbar click grants temporary access to an already-open tab. Restore
  // only the packaged isolated script, never the main-world passkey bridge.
  try {
    await chrome.scripting.executeScript({
      target: { tabId: id, frameIds: [0] }, world: "ISOLATED", files: ["contentScript.js"],
    });
    const current = await activeSite();
    if (current.id !== id || (current.origin && current.origin !== refreshOrigin)) return { id };
    if (current.origin) return current;
  } catch { /* Site access can be withheld or the tab may have changed. */ }
  return { id, refreshOrigin };
}
