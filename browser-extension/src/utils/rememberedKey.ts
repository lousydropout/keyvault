import browser from "webextension-polyfill";
import { base64ToBuffer, bufferToBase64 } from "./encryption";
import { duration, sessionField, validGrant, type Frequency } from "./unlockPolicy";

type Grant = { key: CryptoKey; start: number; policy: Frequency };
type SessionGrant = { id: string; raw: string };

// Extension storage serializes keys as JSON. IndexedDB can store a non-exportable
// Web Crypto key by structured clone, without saving a passphrase or raw key bytes.
async function keyStore(id: string, operation: "read" | "write" | "delete" | "clear", value?: Grant) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("keyvault-browser-keys", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<Grant | undefined>((resolve, reject) => {
      const tx = db.transaction("keys", operation === "read" ? "readonly" : "readwrite");
      const keys = tx.objectStore("keys");
      const req = operation === "read" ? keys.get(id) : operation === "write" ? keys.put(value, id)
        : operation === "clear" ? keys.clear() : keys.delete(id);
      tx.oncomplete = () => resolve(operation === "read" ? req.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const importLocal = (raw: ArrayBuffer) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

// Include keys left by a browser exit between writing a key and saving its header.
export async function clearRememberedKeys() {
  if (typeof indexedDB !== "undefined") await keyStore("", "clear");
}

export async function remember(id: string, policy: Frequency, key: CryptoKey) {
  if (policy === "idle") return 0;
  const field = sessionField(policy);
  const start = Date.now();
  const raw = await crypto.subtle.exportKey("raw", key);
  try {
    if (field) {
      if (policy === "screen" && !await chrome.permissions.contains({ permissions: ["idle"] }))
        throw new Error("Computer lock permission required");
      // Session-only grants never go to IndexedDB or storage.local.
      await browser.storage.session.set({ [field]: { id, raw: bufferToBase64(raw) } });
    } else {
      await keyStore(id, "write", { key: await importLocal(raw), start, policy });
    }
  } finally { new Uint8Array(raw).fill(0); }
  return start;
}

export async function recall(id: string, policy: Frequency): Promise<Grant | undefined> {
  if (policy === "idle") return;
  const field = sessionField(policy);
  if (field) {
    const entry = (await browser.storage.session.get(field))[field] as SessionGrant | undefined;
    if (entry?.id !== id) return;
    if (policy === "screen" && (!await chrome.permissions.contains({ permissions: ["idle"] }) ||
        await new Promise<string>(resolve => chrome.idle.queryState(60, resolve)) === "locked")) {
      await browser.storage.session.remove(field);
      return;
    }
    return { key: await importLocal(base64ToBuffer(entry.raw)), start: 0, policy };
  }
  const entry = await keyStore(id, "read");
  if (!entry || entry.policy !== policy) return;
  if (validGrant(policy, entry.start)) return entry;
  await keyStore(id, "delete");
}

export async function forget(id: string, policy: Frequency, start?: number) {
  const field = sessionField(policy);
  if (field) {
    const grant = (await browser.storage.session.get(field))[field] as SessionGrant | undefined;
    if (grant?.id === id) await browser.storage.session.remove(field);
  } else if (duration(policy) || policy === "device") {
    if (start !== undefined && (await keyStore(id, "read"))?.start !== start) return;
    await keyStore(id, "delete");
  }
}
