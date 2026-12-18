export type ActiveSite = { id?: number; origin?: string };

// Query only the active tab ID. Chrome omits the URL without tabs or a matching
// host grant. Ask our isolated, top-frame script for the origin in either case.
export async function activeSite(): Promise<ActiveSite> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const id = tab?.id;
  if (id === undefined) return {};
  try {
    if (import.meta.env.MODE === "firefox") {
      const url = new URL(tab.url ?? "");
      return url.username || url.password ? { id } : { id, origin: url.origin };
    }
    const origin: unknown = await chrome.tabs.sendMessage(id,
      { type: "FROM_EXTENSION", action: "readOrigin" }, { frameId: 0 });
    if (typeof origin === "string" && new URL(origin).origin === origin) return { id, origin };
  } catch { /* Browser pages, restricted sites and navigations have no receiver. */ }
  return { id };
}
