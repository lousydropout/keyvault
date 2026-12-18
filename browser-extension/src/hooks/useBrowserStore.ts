import { protect, protectedField, reveal, saveVaultData, sessionId } from "@/utils/localVault";
import { SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import browser from "webextension-polyfill";
import { logger } from "@/utils/logger";

export type StorageSetter<T> = (action: SetStateAction<T>) => Promise<void>;
type StoreResult<T, V = T> = [V, StorageSetter<T>, boolean, Error | null];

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
// Project before setting React state. A write-only hook skips the read and
// subscription entirely, including the selected login in session storage.
export const useStoreSelection = <T, V>(
  key: string, defaultValue: T, select: ((value: T) => V) | null, persist = true,
): StoreResult<T, V | undefined> => {
  const [value, setValue] = useState<V>();
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const fallback = useRef(defaultValue);
  fallback.current = defaultValue;
  const area = persist ? "local" : "session";
  const storage = browser.storage[area];
  const identity = `${area}:${key}`;
  const secure = protectedField(key);
  const session = sessionId();
  const active = useRef<string | null>(identity);

  useEffect(() => {
    active.current = identity;
    if (!select) return;
    let disposed = false;
    let revision = 0;
    const read = async (stored: unknown) => {
      const id = ++revision;
      try {
        const raw = secure ? await reveal(key, stored) : stored;
        if (disposed || id !== revision || session !== sessionId()) return;
        setValue(select(decode(raw, fallback.current)));
        setHasLoaded(true);
        setError(null);
      } catch {
        if (disposed || id !== revision) return;
        setValue(undefined);
        setHasLoaded(false);
        setError(new Error("Unable to authenticate stored data"));
      }
    };
    setHasLoaded(false);
    setError(null);
    const listener = (changes: Record<string, browser.Storage.StorageChange>, name: string) => {
      if (name !== area || !Object.prototype.hasOwnProperty.call(changes, key)) return;
      void read(changes[key].newValue);
    };
    browser.storage.onChanged.addListener(listener);
    storage.get([key]).then((result) => {
      if (disposed) return;
      if (!revision) void read(result[key]);
    }).catch((cause: unknown) => {
      if (!disposed) setError(cause instanceof Error ? cause : new Error("Unable to read local storage"));
    });
    return () => {
      disposed = true;
      active.current = null;
      browser.storage.onChanged.removeListener(listener);
    };
  }, [area, identity, key, storage, secure, session, select]);

  const setStoredValue = useCallback<StorageSetter<T>>((action) => {
    const defaultSnapshot = fallback.current;
    const write = async () => {
      if (!navigator.locks) throw new Error("Safe storage updates require Web Locks support");
      await navigator.locks.request(`keyvault:storage:${identity}`, async () => {
        if (session !== sessionId()) throw new Error("Vault session ended");
        const stored = await storage.get([key]);
        if (session !== sessionId()) throw new Error("Vault session ended");
        const current = decode(secure ? await reveal(key, stored[key]) : stored[key], defaultSnapshot);
        const next = typeof action === "function" ? (action as (previous: T) => T)(current) : action;
        const serialized = JSON.stringify(next);
        const payload = secure ? await protect(key, serialized) : serialized;
        if (session !== sessionId()) throw new Error("Vault session ended");
        await saveVaultData(area, { [key]: payload });
        if (select && active.current === identity) {
          setValue(select(next));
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
  }, [area, identity, key, storage, secure, session, select]);

  return [value, setStoredValue, hasLoaded, error];
};

const identity = <T,>(value: T) => value;

export function useBrowserStore<T>(key: string, defaultValue: T, persist = false): StoreResult<T> {
  const [value, save, ready, error] = useStoreSelection<T, T>(key, defaultValue, identity, persist);
  return [value === undefined ? defaultValue : value, save, ready, error];
}

export function useStoreWriter<T>(key: string, defaultValue: T, persist = true) {
  return useStoreSelection<T, never>(key, defaultValue, null, persist)[1];
}

export const useBrowserStoreLocal = <T>(key: string, defaultValue: T): StoreResult<T> =>
  useBrowserStore(key, defaultValue, true);
