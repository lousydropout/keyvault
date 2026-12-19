import { createSignal, onSettled } from "solid-js";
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
