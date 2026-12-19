import browser from "webextension-polyfill";
import { protectedField, reveal, sessionId } from "./localVault";

export function decode<T>(stored: unknown, fallback: T): T {
  if (stored === undefined) return fallback;
  if (typeof stored !== "string") return stored as T;
  try { return JSON.parse(stored) as T; }
  catch { return stored as T; }
}

// Project before publishing so callers can watch a summary without retaining
// the original record. A change event takes precedence over an older get().
export function watchStore<T, V>(area: "local" | "session", key: string, fallback: () => T,
  select: (value: T) => V, notify: (value: V) => void, fail: (error: Error) => void, session = sessionId()) {
  const storage = browser.storage[area];
  const secure = protectedField(key);
  let disposed = false;
  let revision = 0;
  const read = async (stored: unknown) => {
    const id = ++revision;
    try {
      const raw = secure ? await reveal(key, stored) : stored;
      if (disposed || id !== revision || session !== sessionId()) return;
      notify(select(decode(raw, fallback())));
    } catch {
      if (disposed || id !== revision) return;
      fail(new Error("Unable to authenticate stored data"));
    }
  };
  const listener = (changes: Record<string, browser.Storage.StorageChange>, name: string) => {
    if (name !== area || !Object.prototype.hasOwnProperty.call(changes, key)) return;
    void read(changes[key].newValue);
  };
  browser.storage.onChanged.addListener(listener);
  storage.get([key]).then((result) => {
    if (disposed) return;
    if (!revision) void read(result[key]);
  }).catch((cause: unknown) => {
    if (!disposed && !revision) fail(cause instanceof Error ? cause : new Error("Unable to read local storage"));
  });
  return () => {
    disposed = true;
    browser.storage.onChanged.removeListener(listener);
  };
}
