import { activeSite } from "./activeSite";
import type { Contact } from "./contacts";
import type { KeypairCred } from "./credentials";
import { sessionExpired, sessionId } from "./localVault";

export type Page = { id: number; origin: string; session: number };
export type Snapshot = { revision: string; count: number; limited: boolean };

export async function inspect(page: Page, revision?: string, index?: number) {
  async function check() {
    const current = await activeSite();
    if (page.session !== sessionId() || sessionExpired() || current.id !== page.id || current.origin !== page.origin)
      throw new Error("Page changed");
  }
  await check();
  const response = await chrome.tabs.sendMessage(page.id, {
    type: "FROM_EXTENSION", action: index === undefined ? "inspectPageMessages" : "readPageMessage",
    expectedOrigin: page.origin, revision, index,
  }, { frameId: 0 });
  await check();
  if (!response || typeof response.revision !== "string" || !/^[a-f0-9]{64}$/.test(response.revision) ||
      (revision !== undefined && revision !== response.revision) || !Number.isInteger(response.count) ||
      response.count < 0 || response.count > 5 || typeof response.limited !== "boolean")
    throw new Error("Check the page");
  const { count, limited } = response;
  const snapshot: Snapshot = { count, limited, revision: response.revision };
  if (index === undefined) return { snapshot };
  const text = response.ciphertext;
  if (!revision || !Number.isInteger(index) || index < 0 || index >= count ||
      typeof text !== "string" || text.length > 512 * 1024 ||
      !text.startsWith("-----BEGIN PGP MESSAGE-----") || !text.endsWith("-----END PGP MESSAGE-----"))
    throw new Error("Invalid block");
  return { snapshot, ciphertext: text as string };
}

export function decryptBlock(sender: Contact, pair: KeypairCred, ciphertext: string, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./pageDecrypt.ts", import.meta.url), { type: "module" });
    const cancel = () => finish();
    const timeout = setTimeout(cancel, 10000);
    function finish(text?: unknown) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      if (typeof text === "string" && text.length <= 512 * 1024) resolve(text);
      else reject(new Error("Message verification failed"));
    }
    signal.addEventListener("abort", cancel);
    worker.onerror = event => { event.preventDefault(); cancel(); };
    worker.onmessageerror = cancel;
    worker.onmessage = event => finish(event.data?.text);
    try { worker.postMessage({ sender, pair, ciphertext }); }
    catch { cancel(); }
  });
}
