// A top-frame listener can survive a change to On click until the next load.
// Static grants appear in getAll even when the browser hides tab.url.
export async function hasSiteAccess(tabId: number, origin: string, documentId?: string) {
  try {
    const { origins } = await chrome.permissions.getAll();
    if (origins?.includes("https://*/*")) return true;
    // Verify a specific site or temporary toolbar grant in the isolated top frame.
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] }, world: "ISOLATED", func: () => location.origin,
    });
    return frame?.result === origin && (documentId === undefined || frame.documentId === documentId);
  } catch { return false; }
}
