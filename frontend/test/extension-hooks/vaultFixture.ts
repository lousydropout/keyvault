import { webcrypto } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, vi } from "vitest";
import { closeVault } from "@/utils/localVault";

// Keep the real encryption, key wrapping and IndexedDB transactions. Isolate
// only the browser profile and extension APIs between tests.
type Listener = (changes: Record<string, { newValue: unknown }>, area: string) => void;
const listeners = new Set<Listener>();

function area(name: string) {
  const values: Record<string, unknown> = {};
  return {
    values,
    async get(keys: string | string[]) {
      const result: Record<string, unknown> = {};
      for (const name of [keys].flat()) {
        if (Object.hasOwn(values, name)) result[name] = structuredClone(values[name]);
      }
      return result;
    },
    async set(valuesToStore: Record<string, unknown>) {
      const fields = structuredClone(valuesToStore);
      Object.assign(values, fields);
      const changes = Object.fromEntries(Object.entries(fields).map(([key, newValue]) => [key, { newValue }]));
      queueMicrotask(() => listeners.forEach(listener => listener(changes, name)));
    },
    async remove(key: string) { delete values[key]; },
    clear() { for (const key of Object.keys(values)) delete values[key]; },
  };
}

export const storage = {
  local: area("local"), session: area("session"),
  onChanged: {
    addListener: (fn: Listener) => { listeners.add(fn); },
    removeListener: (fn: Listener) => { listeners.delete(fn); },
  },
};
export const local = storage.local.values;
export const session = storage.session.values;
export const permission = vi.fn(async () => true);
export const queryState = vi.fn((_seconds: number, reply: (state: string) => void) => reply("active"));

vi.mock("webextension-polyfill", () => ({ default: { get storage() { return storage; }, get permissions() { return chrome.permissions; } } }));

beforeEach(() => {
  listeners.clear();
  permission.mockReset();
  queryState.mockReset();
  storage.local.clear();
  storage.session.clear();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("chrome", { permissions: { contains: permission }, idle: { queryState } });
  const queues = new Map<string, Promise<unknown>>();
  vi.stubGlobal("navigator", { locks: {
    request(name: string, action: () => Promise<unknown>) {
      const result = (queues.get(name) ?? Promise.resolve()).then(action);
      queues.set(name, result.catch(() => undefined));
      return result;
    },
  } });
});

afterEach(() => {
  closeVault();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
