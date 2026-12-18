import { indexLogin } from "@/utils/loginIndex";
import { VaultGate } from "../../../browser-extension/src/side_panel/VaultGate";
import { closeVault, logoutVault, saveVaultData, unlockVault, protect, reveal, newRecoveryCode, HEADER } from "../../../browser-extension/src/utils/localVault";
import { webcrypto } from "node:crypto";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBrowserStoreLocal } from "../../../browser-extension/src/hooks/useBrowserStore";
import { useCryptoKeyManager } from "../../../browser-extension/src/hooks/useCryptoKey";
import { Sync } from "../../../browser-extension/src/side_panel/sync";
import { ENCRYPTEDS, PENDING_CREDS } from "../../../browser-extension/src/constants/hookVariables";
import { CredentialGroup } from "../../../browser-extension/src/side_panel/credentialCard";
import { withCurrentLogins } from "../../../browser-extension/src/utils/loginStore";
import { advanceHotp, parseOtp } from "../../../browser-extension/src/utils/otp";
import { updatePasswordCred, PasswordAdditionCred } from "../../../browser-extension/src/utils/credentials";

type Changes = Record<string, { newValue: unknown }>;
const storage = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  session: {} as Record<string, unknown>,
  clearFailure: "",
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
      const snapshot = { ...(name === "local" ? storage.values : storage.session) };
      await storage.readGate?.();
      return snapshot;
    },
    set: async (values: Record<string, unknown>) => {
      await storage.writeGate?.();
      Object.assign(name === "local" ? storage.values : storage.session, values);
      const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue }]));
      queueMicrotask(() => storage.listeners.forEach((listener) => listener(changes, name)));
    },
    remove: async (key: string) => { delete (name === "local" ? storage.values : storage.session)[key]; },
    clear: async () => {
      if (storage.clearFailure === name) throw new Error("clear failed");
      const previous = name === "local" ? storage.values : storage.session;
      if (name === "local") storage.values = {};
      else storage.session = {};
      const changes = Object.fromEntries(Object.keys(previous).map(key => [key, { newValue: undefined }]));
      queueMicrotask(() => storage.listeners.forEach(listener => listener(changes, name)));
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

const passphrase = "synthetic test passphrase";
async function migrate() {
  const code = newRecoveryCode();
  await unlockVault("create", passphrase, code);
  return code;
}
beforeEach(() => {
  closeVault();
  storage.values = {};
  storage.session = {};
  storage.clearFailure = "";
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
    await migrate();
    let finish!: () => void;
    storage.writeGate = () => new Promise<void>((resolve) => { finish = resolve; });
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    let write!: Promise<void>;
    await act(async () => { write = result.current[1](["new"]); });
    expect(result.current[0]).toEqual([]);
    expect(storage.values.enabledChainIds).toBeUndefined();
    await act(async () => { finish(); await write; });
    expect(result.current[0]).toEqual(["new"]);
  });

  it("preserves saved state on failure and allows a subsequent retry", async () => {
    await migrate();
    storage.values.enabledChainIds = JSON.stringify(["existing"]);
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    storage.writeGate = async () => { throw new Error("Quota exceeded"); };
    await act(async () => {
      await expect(result.current[1]((previous) => [...previous, "new"])).rejects.toThrow("Quota exceeded");
    });
    expect(result.current[0]).toEqual(["existing"]);
    expect(JSON.parse(storage.values.enabledChainIds as string)).toEqual(["existing"]);
    expect(result.current[3]?.message).toBe("Quota exceeded");
    storage.writeGate = undefined;
    await act(async () => { await result.current[1]((previous) => [...previous, "new"]); });
    expect(result.current[0]).toEqual(["existing", "new"]);
    expect(result.current[3]).toBeNull();
  });

  it("rejects writes when cross-context locking is unavailable", async () => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    await act(async () => {
      await expect(result.current[1](["new"])).rejects.toThrow("Web Locks");
    });
    expect(storage.values.enabledChainIds).toBeUndefined();
    expect(result.current[0]).toEqual([]);
  });

  it("does not overwrite a change event with an older initial read", async () => {
    let finish!: () => void;
    storage.values.enabledChainIds = JSON.stringify(["old"]);
    storage.readGate = () => new Promise<void>((resolve) => { finish = resolve; });
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await act(async () => {
      storage.values.enabledChainIds = JSON.stringify(["new"]);
      storage.listeners.forEach((listener) => listener({ enabledChainIds: { newValue: storage.values.enabledChainIds } }, "local"));
      finish();
    });
    expect(result.current[0]).toEqual(["new"]);
    expect(result.current[2]).toBe(true);
  });
  it("preserves two functional additions made in one render", async () => {
    await migrate();
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    await act(async () => {
      result.current[1]((previous) => [...previous, "first"]);
      result.current[1]((previous) => [...previous, "second"]);
    });
    expect(result.current[0]).toEqual(["first", "second"]);
    expect(JSON.parse(storage.values.enabledChainIds as string)).toEqual(["first", "second"]);
  });

  it("preserves additions from two mounted consumers before change events arrive", async () => {
    await migrate();
    const first = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    const second = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => {
      expect(first.result.current[2]).toBe(true);
      expect(second.result.current[2]).toBe(true);
    });
    await act(async () => {
      first.result.current[1]((previous) => [...previous, "first"]);
      second.result.current[1]((previous) => [...previous, "second"]);
    });
    expect(JSON.parse(storage.values.enabledChainIds as string)).toEqual(["first", "second"]);
    expect(first.result.current[0]).toEqual(["first", "second"]);
    expect(second.result.current[0]).toEqual(["first", "second"]);
  });

  it("restores a persisted revision after unmount and remount", async () => {
    await migrate();
    const first = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => expect(first.result.current[2]).toBe(true));
    await act(async () => first.result.current[1](["saved-locally"]));
    first.unmount();
    const second = renderHook(() => useBrowserStoreLocal<string[]>("enabledChainIds", []));
    await waitFor(() => expect(second.result.current[2]).toBe(true));
    expect(second.result.current[0]).toEqual(["saved-locally"]);
  });

  it("revokes the active key reference when its stored JWK is cleared", async () => {
    const key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    storage.values.jwk = JSON.stringify(await webcrypto.subtle.exportKey("jwk", key));
    await migrate();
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
    await migrate();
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
    await migrate();
    render(createElement(Sync, { cryptoKey: null }));
    const { result } = renderHook(() => useBrowserStoreLocal(PENDING_CREDS, [original]));
    await waitFor(() => expect(result.current[2]).toBe(true));
    await act(async () => { await result.current[1]((previous) => [...previous, later]); });
    await act(async () => { storage.onCacheSuccess?.({ iv: "synthetic", ciphertext: "copy" }); });
    expect(JSON.parse(await reveal(PENDING_CREDS, storage.values[PENDING_CREDS]) as string)).toEqual([original, later]);
    expect(JSON.parse(storage.values[ENCRYPTEDS] as string)).toEqual([]);
  });

  it("deleting a credential with a pending edit preserves that edit and appends a tombstone", async () => {
    const edit: PasswordAdditionCred = {
      version: 1, type: 0, id: 1, timestamp: 1, isDeleted: false,
      url: "https://example.com", username: "synthetic", password: "synthetic", description: "",
    };
    storage.values[PENDING_CREDS] = JSON.stringify([edit]);
    await migrate();
    const { getByRole } = render(createElement(CredentialGroup, { site: "example.com", accounts: [await indexLogin(edit)], tab: undefined, autoOpen: false }));
    fireEvent.click(getByRole("button", { name: "example.com" }));
    const button = getByRole("button", { name: "Delete login" });
    await waitFor(() => expect(button).not.toBeDisabled());
    await act(async () => { fireEvent.click(button); });
    await act(async () => { fireEvent.click(getByRole("button", { name: "Confirm delete" })); });
    await waitFor(async () => expect(JSON.parse(await reveal(PENDING_CREDS, storage.values[PENDING_CREDS]) as string)).toHaveLength(2));
    const pending = JSON.parse(await reveal(PENDING_CREDS, storage.values[PENDING_CREDS]) as string);
    expect(pending).toHaveLength(2);
    expect(pending[0]).toEqual(edit);
    expect(pending[1]).toMatchObject({ id: edit.id, isDeleted: true });
  });
});

describe("authenticator updates", () => {
  it("allows only one HOTP reservation per revision and never acknowledges a failed write", async () => {
    const otp = parseOtp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "hotp");
    const login: PasswordAdditionCred = {
      version: 1, type: 0, id: 1, timestamp: 1, isDeleted: false,
      url: "https://example.com", username: "synthetic", password: "", description: "", otp,
    };
    storage.values[PENDING_CREDS] = JSON.stringify([login]);
    await migrate();
    const next = updatePasswordCred(login, { otp: advanceHotp(otp) });
    const advance = () => withCurrentLogins((_, append) => append(next, login));
    storage.writeGate = async () => { throw new Error("Quota exceeded"); };
    await expect(advance()).rejects.toThrow("Quota exceeded");
    storage.writeGate = undefined;
    const results = await Promise.allSettled([advance(), advance()]);
    expect(results.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(JSON.stringify(storage.values)).not.toContain(otp.secret);
    closeVault();
    await unlockVault("unlock", passphrase);
    expect(await withCurrentLogins(logins => logins)).toEqual([next]);
    await expect(advance()).rejects.toThrow("changed");
  }, 15000);
});

describe("local vault protection", () => {
  it("migrates legacy secrets and recovers the same data after a passphrase reset", async () => {
    const original = JSON.stringify([{ password: "synthetic private value" }]);
    for (const field of ["jwk", "pendingCreds", "credsByUrl", "keypairs", "secretShares", "githubRepos"]) {
      storage.values[field] = original;
    }
    const code = await migrate();
    const disk = JSON.stringify(storage.values);
    expect(disk).not.toContain("synthetic private value");
    expect(disk).not.toContain(passphrase);
    expect(disk).not.toContain(code);
    closeVault();
    await expect(reveal("pendingCreds", storage.values.pendingCreds)).rejects.toThrow();
    await expect(unlockVault("unlock", "incorrect passphrase")).rejects.toThrow();
    await expect(unlockVault("recover", passphrase, newRecoveryCode(), "idle", newRecoveryCode())).rejects.toThrow();
    expect(JSON.stringify(storage.values)).toBe(disk);
    await unlockVault("recover", "replacement passphrase", code, "idle", newRecoveryCode());
    closeVault();
    await expect(unlockVault("unlock", passphrase)).rejects.toThrow();
    await unlockVault("unlock", "replacement passphrase");
    expect(await reveal("pendingCreds", storage.values.pendingCreds)).toBe(original);
  }, 15000);

  it("rejects substituted fields, plaintext downgrade and corrupted data", async () => {
    await migrate();
    const box = await protect("pendingCreds", "private");
    await expect(reveal("keypairs", box)).rejects.toThrow();
    await expect(reveal("pendingCreds", "[]")).rejects.toThrow();
    storage.values.pendingCreds = { ...box, data: "AAAA" };
    closeVault();
    await expect(unlockVault("unlock", passphrase)).rejects.toThrow();
    await expect(protect("jwk", "value")).rejects.toThrow();
  });

  it("preserves the original records when migration fails", async () => {
    storage.values.pendingCreds = "legacy";
    storage.writeGate = async () => { throw new Error("quota"); };
    await expect(migrate()).rejects.toThrow("quota");
    expect(storage.values).toEqual({ pendingCreds: "legacy" });
    expect(storage.values[HEADER]).toBeUndefined();
  });

  it("keeps stale writers out after lock and re-unlock", async () => {
    await migrate();
    const { result } = renderHook(() => useBrowserStoreLocal<string[]>(PENDING_CREDS, []));
    await waitFor(() => expect(result.current[2]).toBe(true));
    const stale = result.current[1];
    await act(async () => { await stale(["synthetic private value"]); });
    expect(JSON.stringify(storage.values)).not.toContain("synthetic private value");
    closeVault();
    await unlockVault("unlock", passphrase);
    await act(async () => { await expect(stale([])).rejects.toThrow("session ended"); });
    expect(await reveal(PENDING_CREDS, storage.values.pendingCreds)).toBe('["synthetic private value"]');
  });
});

describe("log out", () => {
  it("finishes in-flight writes, clears both stores, and rejects queued writes", async () => {
    await migrate();
    storage.session.view = "Settings";
    let finish!: () => void;
    storage.writeGate = () => new Promise<void>(resolve => { finish = resolve; });
    const writing = saveVaultData("local", { jwk: await protect("jwk", "test key") });
    await waitFor(() => expect(finish).toBeDefined());
    const clearing = logoutVault();
    const late = saveVaultData("session", { view: "Settings" });
    finish();
    await writing;
    await clearing;
    await expect(late).rejects.toThrow("session ended");
    expect(storage.values).toEqual({});
    expect(storage.session).toEqual({});
    await expect(protect("jwk", "anything")).rejects.toThrow("locked");
  });

  it("prevents a stale panel from writing to or clearing a replacement vault", async () => {
    await migrate();
    const replacement = { ...storage.values[HEADER] as object, recovery: "another profile key" };
    storage.values[HEADER] = replacement;
    await expect(saveVaultData("local", { step: "4" })).rejects.toThrow("session ended");
    await expect(logoutVault()).rejects.toThrow("session ended");
    expect(storage.values).toEqual({ [HEADER]: replacement });
  });

  it.each(["local", "session"])("preserves the encrypted vault when clearing %s fails", async area => {
    storage.values.pendingCreds = "saved locally";
    await migrate();
    const before = structuredClone(storage.values);
    storage.clearFailure = area;
    await expect(logoutVault()).rejects.toThrow("clear failed");
    expect(storage.values).toEqual(before);
    await unlockVault("unlock", passphrase);
    expect(await reveal("pendingCreds", storage.values.pendingCreds)).toBe("saved locally");
  }, 12000);
});

describe("vault screen", () => {
  it("reveals each field separately and hides secrets again when the panel loses focus", async () => {
    const view = render(createElement(VaultGate, { children: "Private dashboard" }));
    const password = await view.findByLabelText("New passphrase");
    const confirmation = view.getByLabelText("Confirm passphrase");
    fireEvent.change(password, { target: { value: passphrase } });
    expect(password.getAttribute("type")).toBe("password");
    expect(view.container.querySelector("code")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Show new passphrase" }));
    expect(password.getAttribute("type")).toBe("text");
    expect(confirmation.getAttribute("type")).toBe("password");
    fireEvent.click(view.getByRole("button", { name: "Show recovery code" }));
    expect(view.container.querySelector("code")?.textContent).toHaveLength(44);
    fireEvent(window, new Event("blur"));
    expect(password.getAttribute("type")).toBe("password");
    expect((password as HTMLInputElement).value).toBe(passphrase);
    expect(view.container.querySelector("code")).toBeNull();
    expect(storage.values[HEADER]).toBeUndefined();
  });

  it("gates the panel during setup, lock and subsequent unlock", async () => {
    const view = render(createElement(VaultGate, { children: "Private dashboard" }));
    expect(view.queryByText("Private dashboard")).toBeNull();
    const password = await view.findByLabelText(/New passphrase/);
    fireEvent.change(password, { target: { value: passphrase } });
    fireEvent.change(view.getByLabelText("Confirm passphrase"), { target: { value: passphrase } });
    fireEvent.click(view.getByRole("checkbox"));
    fireEvent.click(view.getByRole("button", { name: "Encrypt local vault" }));
    const lock = await view.findByRole("button", { name: "Lock vault" }, { timeout: 5000 });
    expect(view.getByText("Private dashboard")).toBeTruthy();
    fireEvent.click(lock);
    expect(view.queryByText("Private dashboard")).toBeNull();
    await expect(protect("jwk", "test")).rejects.toThrow("Vault locked");
    fireEvent.change(view.getByLabelText("Passphrase"), { target: { value: passphrase } });
    fireEvent.click(view.getByRole("button", { name: "Unlock" }));
    await view.findByText("Private dashboard", {}, { timeout: 5000 });
    fireEvent(window, new Event("pagehide"));
    expect(view.queryByText("Private dashboard")).toBeNull();
  }, 12000);
});

describe("encrypted sync journal", () => {
  it("survives lock and restart without exposing pending content or destination", async () => {
    const { browserJournal } = await import("../../../browser-extension/src/sync/browserJournal");
    const { SyncProtocol } = await import("../../../browser-extension/src/sync/protocol");
    await migrate();
    const scope = { vault: crypto.randomUUID(), epoch: 1 };
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    const first = new SyncProtocol(scope, key, browserJournal(scope));
    const record = await first.save({ type: 0, version: 1, id: 1, timestamp: 1, isDeleted: false,
      url: "https://private.example", password: "synthetic secret", username: "test", description: "" });
    const wallet = "0x" + "1".repeat(40);
    const batch = await first.prepare({ wallet, contract: "0x" + "2".repeat(40), chainId: 592 }, [record.id]);
    const disk = JSON.stringify(storage.values);
    for (const secret of ["synthetic secret", "private.example", wallet, batch.intent.id]) {
      expect(disk).not.toContain(secret);
    }
    closeVault();
    await expect(first.status()).rejects.toThrow("session ended");
    await unlockVault("unlock", passphrase);
    const restarted = new SyncProtocol(scope, key, browserJournal(scope));
    expect((await restarted.status()).intents).toEqual([batch.intent]);
    expect(await restarted.credential(record.id)).toMatchObject({ password: "synthetic secret" });
  }, 10000);
});

it("recovers the frozen publication after unlock and rejects a stale panel", async () => {
  const { protectedStore } = await import("../../../browser-extension/src/sync/browserJournal");
  await migrate();
  const outbox = () => protectedStore("publicationV1", { entries: [] as string[] });
  const original = outbox();
  await original.update(state => { state.entries.push("synthetic-ciphertext"); });
  expect(JSON.stringify(storage.values.publicationV1)).not.toContain("synthetic-ciphertext");
  closeVault();
  await unlockVault("unlock", passphrase);
  await expect(original.update(state => state.entries.pop())).rejects.toThrow("session ended");
  expect(await outbox().update(state => state.entries)).toEqual(["synthetic-ciphertext"]);
});

it("restores encryption, signing and routing from a single sealed backup", async () => {
  const { openVaultKeys } = await import("../../../browser-extension/src/sync/vaultKeys");
  await migrate();
  const { result } = renderHook(() => useCryptoKeyManager());
  await waitFor(() => expect(result.current[4]).toBe(true));
  await act(async () => { await result.current[3](); });
  await waitFor(() => expect(result.current[5]).not.toBeNull());
  const original = result.current[5]!;
  const backup = JSON.parse(JSON.stringify(result.current[0]));
  expect(backup.format).toBe("keyvault-master-v1");
  expect(JSON.stringify(storage.values)).not.toContain(backup.secret);
  expect(storage.values.syncSigningV1).toBeUndefined();
  const signature = await original.signing.sign("synthetic test");
  closeVault();
  await expect(original.signing.sign("synthetic test")).rejects.toThrow("session ended");
  await unlockVault("unlock", passphrase);
  const restored = await openVaultKeys(backup);
  expect(restored.scope).toEqual(original.scope);
  expect(await restored.signing.sign("synthetic test")).toEqual(signature);
  await expect(original.signing.sign("test")).rejects.toThrow("session ended");
});
