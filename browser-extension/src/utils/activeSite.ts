export type ActiveSite = { id?: number; origin?: string };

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
  if (origin || !reconnect || !tab.url || tab.pendingUrl || tab.status === "loading") return { id, origin };
  // A toolbar click grants temporary access to an already-open tab. Restore
  // only the packaged isolated script, never the main-world passkey bridge.
  try {
    const url = new URL(tab.url);
    if (url.protocol !== "https:" || url.username || url.password) return { id };
    await chrome.scripting.executeScript({
      target: { tabId: id, frameIds: [0] }, world: "ISOLATED", files: ["contentScript.js"],
    });
    const current = await activeSite();
    if (current.id === id && current.origin === url.origin) return current;
  } catch { /* Site access can be withheld or the tab may have changed. */ }
  return { id };
}
