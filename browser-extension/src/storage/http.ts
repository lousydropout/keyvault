import { maxFileBytes, requireActive, StorageError } from "./types";

export const grant = (url = "https://www.googleapis.com") => ({ origins: [new URL(url).origin + "/*"] });

export async function requireHostAccess(url?: string) {
  if (!await chrome.permissions.contains(grant(url)))
    throw new StorageError("Storage permission is missing. Disconnect and reconnect to grant access.");
}

export async function request(url: string, init: RequestInit, active: () => boolean) {
  requireActive(active);
  // A provider can outlive a grant. Recheck the actual destination before
  // each signed request, then check for a lock during the browser API call.
  await requireHostAccess(url);
  requireActive(active);
  const response = await fetch(url, { ...init, credentials: "omit", redirect: "error", cache: "no-store",
    referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30000) });
  requireActive(active);
  if ([409, 412].includes(response.status))
    throw new StorageError("Storage changed during sync. Retry to load the latest version.", response.status);
  return response;
}

export async function bounded(response: Response) {
  const reader = response.body?.getReader();
  const tooLarge = new StorageError("Storage response exceeds the file limit.");
  if (!reader) throw new StorageError("Empty storage response.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, result = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return result + decoder.decode();
    size += value.byteLength;
    if (size > maxFileBytes) {
      await reader.cancel();
      throw tooLarge;
    }
    result += decoder.decode(value, { stream: true });
  }
}
