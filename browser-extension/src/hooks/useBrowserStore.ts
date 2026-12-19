import { decode, watchStore } from "@/utils/watchStore";
import { protect, protectedField, reveal, saveVaultData, sessionId } from "@/utils/localVault";
import { SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import browser from "webextension-polyfill";
import { logger } from "@/utils/logger";

export type StorageSetter<T> = (action: SetStateAction<T>) => Promise<void>;
type StoreResult<T, V = T> = [V, StorageSetter<T>, boolean, Error | null];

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
    setHasLoaded(false);
    setError(null);
    const stop = watchStore(area, key, () => fallback.current, select, next => {
      setValue(next);
      setHasLoaded(true);
      setError(null);
    }, reason => {
      setValue(undefined);
      setHasLoaded(false);
      setError(reason);
    }, session);
    return () => {
      active.current = null;
      stop();
    };
  }, [area, identity, key, session, select]);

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
