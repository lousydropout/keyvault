import { webcrypto } from "node:crypto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBrowserStoreLocal } from "../../../browser-extension/src/hooks/useBrowserStore";
import { useCryptoKeyManager } from "../../../browser-extension/src/hooks/useCryptoKey";

type Changes = Record<string, { newValue: unknown }>;
const storage = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  listeners: new Set<(changes: Changes, area: string) => void>(),
}));

vi.mock("webextension-polyfill", () => {
  const area = (name: string) => ({
    get: async () => ({ ...storage.values }),
    set: async (values: Record<string, unknown>) => {
      Object.assign(storage.values, values);
      const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue }]));
      queueMicrotask(() => storage.listeners.forEach((listener) => listener(changes, name)));
    },
  });
  return { default: { storage: {
    local: area("local"), session: area("session"),
    onChanged: {
      addListener: (listener: (changes: Changes, area: string) => void) => storage.listeners.add(listener),
      removeListener: (listener: (changes: Changes, area: string) => void) => storage.listeners.delete(listener),
    },
  } } };
});

beforeEach(() => {
  storage.values = {};
  storage.listeners.clear();
  vi.stubGlobal("crypto", webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

describe("mounted extension persistence", () => {
  it("preserves two functional additions made in one render", async () => {
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    await act(async () => {
      result.current[1]((previous) => [...previous, "first"]);
      result.current[1]((previous) => [...previous, "second"]);
    });
    expect(result.current[0]).toEqual(["first", "second"]);
    expect(JSON.parse(storage.values.pending as string)).toEqual(["first", "second"]);
  });

  it("preserves additions from two mounted consumers before change events arrive", async () => {
    const first = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    const second = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => {
      expect(first.result.current[2]).toBe(true);
      expect(second.result.current[2]).toBe(true);
    });
    await act(async () => {
      first.result.current[1]((previous) => [...previous, "first"]);
      second.result.current[1]((previous) => [...previous, "second"]);
    });
    expect(JSON.parse(storage.values.pending as string)).toEqual(["first", "second"]);
    expect(first.result.current[0]).toEqual(["first", "second"]);
    expect(second.result.current[0]).toEqual(["first", "second"]);
  });

  it("restores a persisted revision after unmount and remount", async () => {
    const first = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => expect(first.result.current[2]).toBe(true));
    await act(async () => first.result.current[1](["saved-locally"]));
    first.unmount();
    const second = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => expect(second.result.current[2]).toBe(true));
    expect(second.result.current[0]).toEqual(["saved-locally"]);
  });

  it("revokes the active key reference when its stored JWK is cleared", async () => {
    const key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    storage.values.jwk = JSON.stringify(await webcrypto.subtle.exportKey("jwk", key));
    const { result } = renderHook(() => useCryptoKeyManager());
    await waitFor(() => expect(result.current[2]).not.toBeNull());
    await act(async () => result.current[1](null));
    expect(result.current[0]).toBeNull();
    expect(result.current[2]).toBeNull();
  });
});
