import { webcrypto } from "node:crypto";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBrowserStoreLocal } from "../../../browser-extension/src/hooks/useBrowserStore";
import { useCryptoKeyManager } from "../../../browser-extension/src/hooks/useCryptoKey";
import { Sync } from "../../../browser-extension/src/side_panel/sync";
import { ENCRYPTEDS, PENDING_CREDS } from "../../../browser-extension/src/constants/hookVariables";
import { CredentialCard } from "../../../browser-extension/src/side_panel/credentialCard";
import { PasswordAdditionCred } from "../../../browser-extension/src/utils/credentials";

type Changes = Record<string, { newValue: unknown }>;
const storage = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  listeners: new Set<(changes: Changes, area: string) => void>(),
  readGate: undefined as (() => Promise<void>) | undefined,
  writeGate: undefined as (() => Promise<void>) | undefined,
  onCacheSuccess: undefined as ((entry: { iv: string; ciphertext: string }) => void) | undefined,
}));

vi.mock("@/components/MultiChainSync", () => ({ MultiChainSync: () => null }));
vi.mock("@/components/GitHubSync", () => ({ GitHubSync: (props: { onPushSuccess?: typeof storage.onCacheSuccess }) => {
  storage.onCacheSuccess = props.onPushSuccess;
  return null;
} }));

vi.mock("webextension-polyfill", () => {
  const area = (name: string) => ({
    get: async () => {
      const snapshot = { ...storage.values };
      await storage.readGate?.();
      return snapshot;
    },
    set: async (values: Record<string, unknown>) => {
      await storage.writeGate?.();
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
  storage.readGate = undefined;
  storage.writeGate = undefined;
  vi.stubGlobal("crypto", webcrypto);
  const queues = new Map<string, Promise<unknown>>();
  Object.defineProperty(navigator, "locks", { configurable: true, value: {
    request: (name: string, callback: () => Promise<unknown>) => {
      const pending = (queues.get(name) ?? Promise.resolve()).then(callback);
      queues.set(name, pending.catch(() => undefined));
      return pending;
    },
  } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("mounted extension persistence", () => {
  it("does not acknowledge a save before persistence finishes", async () => {
    let finish!: () => void;
    storage.writeGate = () => new Promise<void>((resolve) => { finish = resolve; });
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    let write!: Promise<void>;
    await act(async () => { write = result.current[1](["new"]); });
    expect(result.current[0]).toEqual([]);
    expect(storage.values.pending).toBeUndefined();
    await act(async () => { finish(); await write; });
    expect(result.current[0]).toEqual(["new"]);
  });

  it("preserves saved state on failure and allows a subsequent retry", async () => {
    storage.values.pending = JSON.stringify(["existing"]);
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    storage.writeGate = async () => { throw new Error("Quota exceeded"); };
    await act(async () => {
      await expect(result.current[1]((previous) => [...previous, "new"])).rejects.toThrow("Quota exceeded");
    });
    expect(result.current[0]).toEqual(["existing"]);
    expect(JSON.parse(storage.values.pending as string)).toEqual(["existing"]);
    expect(result.current[3]?.message).toBe("Quota exceeded");
    storage.writeGate = undefined;
    await act(async () => { await result.current[1]((previous) => [...previous, "new"]); });
    expect(result.current[0]).toEqual(["existing", "new"]);
    expect(result.current[3]).toBeNull();
  });

  it("rejects writes when cross-context locking is unavailable", async () => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    await act(async () => {
      await expect(result.current[1](["new"])).rejects.toThrow("Web Locks");
    });
    expect(storage.values.pending).toBeUndefined();
    expect(result.current[0]).toEqual([]);
  });

  it("does not overwrite a change event with an older initial read", async () => {
    let finish!: () => void;
    storage.values.pending = JSON.stringify(["old"]);
    storage.readGate = () => new Promise<void>((resolve) => { finish = resolve; });
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("pending", []));
    await act(async () => {
      storage.values.pending = JSON.stringify(["new"]);
      storage.listeners.forEach((listener) => listener({ pending: { newValue: storage.values.pending } }, "local"));
      finish();
    });
    expect(result.current[0]).toEqual(["new"]);
    expect(result.current[2]).toBe(true);
  });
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

  it("ignores an import that completes after the key was cleared", async () => {
    const key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    storage.values.jwk = JSON.stringify(await webcrypto.subtle.exportKey("jwk", key));
    let finish!: (value: typeof key) => void;
    const delayed = new Promise<typeof key>((resolve) => { finish = resolve; });
    const imported = vi.spyOn(webcrypto.subtle, "importKey").mockImplementationOnce(() => delayed);
    const { result } = renderHook(() => useCryptoKeyManager());
    await waitFor(() => expect(imported).toHaveBeenCalledOnce());
    await act(async () => { await result.current[1](null); });
    await act(async () => finish(key));
    expect(result.current[0]).toBeNull();
    expect(result.current[2]).toBeNull();
  });

  it("a remote cache success cannot clear pending work or advance the chain cache", async () => {
    const original = { id: 1, timestamp: 1 };
    const later = { id: 1, timestamp: 2 };
    storage.values[PENDING_CREDS] = JSON.stringify([original]);
    storage.values[ENCRYPTEDS] = JSON.stringify([]);
    render(createElement(Sync, { cryptoKey: null }));
    const { result } = renderHook(() => useBrowserStoreLocal(PENDING_CREDS, [original]));
    await waitFor(() => expect(result.current[2]).toBe(true));
    await act(async () => { await result.current[1]((previous) => [...previous, later]); });
    await act(async () => { storage.onCacheSuccess?.({ iv: "synthetic", ciphertext: "copy" }); });
    expect(JSON.parse(storage.values[PENDING_CREDS] as string)).toEqual([original, later]);
    expect(JSON.parse(storage.values[ENCRYPTEDS] as string)).toEqual([]);
  });

  it("deleting a credential with a pending edit preserves that edit and appends a tombstone", async () => {
    const edit: PasswordAdditionCred = {
      version: 1, type: 0, id: 1, timestamp: 1, isDeleted: false,
      url: "https://example.com", username: "synthetic", password: "synthetic", description: "",
    };
    storage.values[PENDING_CREDS] = JSON.stringify([edit]);
    const { getByRole } = render(createElement(CredentialCard, { cred: edit, tab: undefined }));
    const button = getByRole("button", { name: "DELETE" });
    await waitFor(() => expect(button).not.toBeDisabled());
    await act(async () => { fireEvent.click(button); });
    const pending = JSON.parse(storage.values[PENDING_CREDS] as string);
    expect(pending).toHaveLength(2);
    expect(pending[0]).toEqual(edit);
    expect(pending[1]).toMatchObject({ id: edit.id, isDeleted: true });
  });
});
