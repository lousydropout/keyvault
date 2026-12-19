import { createSignal, onCleanup, onSettled } from "solid-js";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { writeStore, type Update } from "@/utils/writeStore";
import { watchStore } from "@/utils/watchStore";

export function createSelection<T, V>(key: string, fallback: T, select: (value: T) => V, area: "local" | "session" = "local") {
  const [value, setValue] = createSignal<V>();
  const [ready, setReady] = createSignal(false);
  const [error, setError] = createSignal(false);
  // An event handler on a detached form may still reference this accessor.
  // Drop its last decrypted value once Solid has finished disposing the owner.
  onCleanup(() => queueMicrotask(() => setValue(undefined)));
  onSettled(() => watchStore(area, key, () => fallback, select, next => {
    setValue(() => next);
    setReady(true);
    setError(false);
  }, () => {
    setValue(undefined);
    setReady(false);
    setError(true);
  }));
  return { value, ready, error };
}

// Bind outstanding requests to both the form lifetime and the unlocked vault.
export function createSessionGuard() {
  const session = sessionId();
  let disposed = false;
  onCleanup(() => { disposed = true; });
  return () => !disposed && session === sessionId() && !sessionExpired();
}

export function createWriter<T>(key: string, fallback: T, area: "local" | "session" = "local") {
  const active = createSessionGuard();
  const [failed, setFailed] = createSignal(false);
  function save(action: Update<T>) {
    const pending = writeStore(area, key, fallback, action, active).then(() => {
      if (active()) setFailed(false);
    });
    // Some UI events are fire-and-forget. Awaiting callers still get the error.
    void pending.catch(() => { if (active()) setFailed(true); });
    return pending;
  }
  return { save, failed };
}

export function createField<T>(key: string, fallback: T, area: "local" | "session" = "local") {
  const field = createSelection(key, fallback, value => value, area);
  const writer = createWriter(key, fallback, area);
  return {
    value: () => {
      const current = field.value();
      return current === undefined ? fallback : current;
    },
    ready: field.ready,
    error: () => field.error() || writer.failed(),
    save: writer.save,
  };
}
