import browser from "webextension-polyfill";
import { protect, protectedField, reveal, saveVaultData, sessionId } from "./localVault";
import { decode } from "./watchStore";

export type Update<T> = T | ((current: T) => T);

// All panel renderers serialize read/modify/write on the same per-field lock.
// Capture the caller's session before waiting. A queued edit must never reach
// a newly unlocked profile, even if the field and value happen to match.
export async function writeStore<T>(area: "local" | "session", key: string, fallback: T,
  action: Update<T>, active: () => boolean) {
  if (!navigator.locks) throw new Error("Safe storage updates require Web Locks support");
  const session = sessionId();
  const check = () => {
    if (!active() || session !== sessionId()) throw new Error("Vault session ended");
  };
  return navigator.locks.request("keyvault:storage:" + area + ":" + key, async () => {
    check();
    const stored = await browser.storage[area].get([key]);
    check();
    const secure = protectedField(key);
    const current = decode(secure ? await reveal(key, stored[key]) : stored[key], fallback);
    check();
    const next = typeof action === "function" ? (action as (previous: T) => T)(current) : action;
    const serialized = JSON.stringify(next);
    const payload = secure ? await protect(key, serialized) : serialized;
    check();
    await saveVaultData(area, { [key]: payload });
    return next;
  });
}
