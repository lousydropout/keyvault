import { local, storage } from "./vaultFixture";
import { waitFor } from "@testing-library/dom";
import { flush } from "solid-js";
import { beforeEach, expect, it, vi } from "vitest";
import { createField } from "@/components/solidStore";
import { createVaultKeys } from "@/side_panel/panelState";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import { closeVault, protect } from "@/utils/localVault";
import { startVault } from "./panelFixture";
import { renderSolid } from "./solidFixture";

vi.mock("@/sync/vaultKeys", async importOriginal => {
  const actual = await importOriginal<typeof import("@/sync/vaultKeys")>();
  return { ...actual, openVaultKeys: vi.fn(actual.openVaultKeys) };
});

beforeEach(async () => {
  await startVault();
  vi.mocked(openVaultKeys).mockClear();
});

it("keeps the latest working keys when the first import finishes last", async () => {
  const first = await createVaultBackup();
  const next = await createVaultBackup();
  const oldKeys = await openVaultKeys(first);
  const newKeys = await openVaultKeys(next);
  let finish!: (keys: typeof oldKeys) => void;
  const pending = new Promise<typeof oldKeys>(resolve => { finish = resolve; });
  vi.mocked(openVaultKeys).mockClear().mockReturnValueOnce(pending);
  local.jwk = await protect("jwk", JSON.stringify(first));
  let vault!: ReturnType<typeof createVaultKeys>;
  renderSolid(() => { vault = createVaultKeys(); return null; });
  await waitFor(() => expect(openVaultKeys).toHaveBeenCalledTimes(1));
  await storage.local.set({ jwk: await protect("jwk", JSON.stringify(next)) });
  await waitFor(() => expect(vault.keys()?.scope).toEqual(newKeys.scope));
  finish(oldKeys);
  await pending;
  await Promise.resolve();
  flush();
  expect(vault.keys()?.scope).toEqual(newKeys.scope);
  expect(vault.error()).toBe(false);
  await storage.local.set({ jwk: await protect("jwk", "null") });
  await waitFor(() => expect(vault.error()).toBe(true));
  expect(vault.keys()).toBeNull();
});

function mountCount() {
  let field!: ReturnType<typeof createField<number>>;
  const { unmount } = renderSolid(() => {
    field = createField("numEntries", 0);
    return null;
  });
  return { ...field, unmount };
}

it("serializes edits from two Solid roots using the latest stored count", async () => {
  const first = mountCount();
  const second = mountCount();
  await Promise.all([first.save(n => n + 1), second.save(n => n + 1)]);
  await waitFor(() => expect([first.value(), second.value()]).toEqual([2, 2]));
});

it.each(["lock", "unmount"])("rejects a queued write on %s", async action => {
  const field = mountCount();
  await waitFor(() => expect(field.ready()).toBe(true));
  const write = field.save(99);
  if (action === "lock") closeVault();
  else field.unmount();
  await expect(write).rejects.toThrow("Vault session ended");
  expect(local.numEntries).toBeUndefined();
});
