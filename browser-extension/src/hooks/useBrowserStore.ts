import { SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import browser from "webextension-polyfill";
import { logger } from "@/utils/logger";

export type StorageSetter<T> = (action: SetStateAction<T>) => Promise<void>;
type StoreResult<T> = [T, StorageSetter<T>, boolean, Error | null];

function decode<T>(stored: unknown, fallback: T): T {
  if (stored === undefined) return fallback;
  if (typeof stored !== "string") return stored as T;
  try { return JSON.parse(stored) as T; }
  catch { return stored as T; }
}

/**
 * Persist before acknowledging writes. Hook writers share an origin-scoped Web
 * Lock across extension windows/workers. Direct storage.set callers must also
 * coordinate; this is not a multi-key transaction or an encrypted outbox.
 */
export const useBrowserStore = <T>(
  key: string, defaultValue: T, persist = false,
): StoreResult<T> => {
  const [value, setValue] = useState<T>(defaultValue);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const fallback = useRef(defaultValue);
  fallback.current = defaultValue;
  const area = persist ? "local" : "session";
  const storage = browser.storage[area];
  const identity = `${area}:${key}`;
  const active = useRef<string | null>(identity);

  useEffect(() => {
    active.current = identity;
    let disposed = false;
    let changed = false;
    setHasLoaded(false);
    setError(null);
    const listener = (changes: Record<string, browser.Storage.StorageChange>, name: string) => {
      if (name !== area || !Object.prototype.hasOwnProperty.call(changes, key)) return;
      changed = true;
      setValue(decode(changes[key].newValue, fallback.current));
    };
    browser.storage.onChanged.addListener(listener);
    storage.get([key]).then((result) => {
      if (disposed) return;
      if (!changed) setValue(decode(result[key], fallback.current));
      setHasLoaded(true);
    }).catch((cause: unknown) => {
      if (!disposed) setError(cause instanceof Error ? cause : new Error("Unable to read local storage"));
    });
    return () => {
      disposed = true;
      active.current = null;
      browser.storage.onChanged.removeListener(listener);
    };
  }, [area, identity, key, storage]);

  const setStoredValue = useCallback<StorageSetter<T>>((action) => {
    const defaultSnapshot = fallback.current;
    const write = async () => {
      if (!navigator.locks) throw new Error("Safe storage updates require Web Locks support");
      await navigator.locks.request(`keyvault:storage:${identity}`, async () => {
        const stored = await storage.get([key]);
        const current = decode(stored[key], defaultSnapshot);
        const next = typeof action === "function" ? (action as (previous: T) => T)(current) : action;
        await storage.set({ [key]: JSON.stringify(next) });
        if (active.current === identity) {
          setValue(next);
          setError(null);
        }
      });
    };
    const pending = write();
    // Observe errors even for legacy callers that do not await the setter.
    // Awaiting callers still receive the rejection and can retain their form.
    void pending.catch((cause: unknown) => {
      const failure = cause instanceof Error ? cause : new Error("Unable to save to local storage");
      if (active.current === identity) setError(failure);
      logger.error("Local storage write failed", { key });
    });
    return pending;
  }, [identity, key, storage]);

  return [value, setStoredValue, hasLoaded, error];
};

export const useBrowserStoreLocal = <T>(key: string, defaultValue: T): StoreResult<T> =>
  useBrowserStore(key, defaultValue, true);
