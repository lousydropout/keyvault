import { createSignal, onCleanup, onSettled } from "solid-js";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { watchStore } from "@/utils/watchStore";

export function createSelection<T, V>(key: string, fallback: T, select: (value: T) => V) {
  const [value, setValue] = createSignal<V>();
  const [ready, setReady] = createSignal(false);
  const [error, setError] = createSignal(false);
  onSettled(() => watchStore("local", key, () => fallback, select, next => {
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
