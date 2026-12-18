import { expect, it, vi } from "vitest";
import { local, session, permission, queryState } from "./vaultFixture";
import { generateKey } from "@/utils/encryption";
import { remember, recall, forget, clearRememberedKeys } from "@/utils/rememberedKey";
import { browserGrant, screenGrant, duration } from "@/utils/unlockPolicy";

it("keeps the default unlock exclusively in memory", async () => {
  const open = vi.spyOn(indexedDB, "open");
  expect(await remember("a", "idle", await generateKey())).toBe(0);
  expect(await recall("a", "idle")).toBeUndefined();
  expect(open).not.toHaveBeenCalled();
  expect(session).toEqual({});
  expect(local).toEqual({});
});

for (const policy of ["browser", "screen", "device", "hour"] as const) {
  it("recalls a usable, non-exportable " + policy + " key only for its own profile", async () => {
    const key = await generateKey();
    const params = { name: "AES-GCM", iv: crypto.getRandomValues(new Uint8Array(12)) };
    const data = new TextEncoder().encode("test login");
    const sealed = await crypto.subtle.encrypt(params, key, data);
    await remember("a", policy, key);
    expect(await recall("different", policy)).toBeUndefined();
    await forget("different", policy);
    const grant = await recall("a", policy);
    expect(grant?.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", grant!.key)).rejects.toThrow();
    expect(new TextDecoder().decode(await crypto.subtle.decrypt(params, grant!.key, sealed))).toBe("test login");
    expect(local).toEqual({});
    if (policy === "device" || policy === "hour") expect(session).toEqual({});
    await forget("a", policy);
    expect(await recall("a", policy)).toBeUndefined();
  });
}

it("does not reuse a timed key for a longer interval or for automatic access", async () => {
  await remember("a", "hour", await generateKey());
  expect(await recall("a", "month")).toBeUndefined();
  expect(await recall("a", "device")).toBeUndefined();
  expect(await recall("a", "hour")).toBeDefined();
});

it("does not slide the deadline on access and deletes an expired key permanently", async () => {
  const start = await remember("a", "week", await generateKey());
  const now = vi.spyOn(Date, "now").mockReturnValue(start + duration("week") - 1);
  expect((await recall("a", "week"))?.start).toBe(start);
  now.mockReturnValue(start + duration("week"));
  expect(await recall("a", "week")).toBeUndefined();
  now.mockReturnValue(start);
  expect(await recall("a", "week")).toBeUndefined();
});

it("discards a timed grant after clock rollback", async () => {
  const start = await remember("a", "day", await generateKey());
  vi.spyOn(Date, "now").mockReturnValue(start - 1);
  expect(await recall("a", "day")).toBeUndefined();
});

it("ignores expiry cleanup from an older panel after a new unlock", async () => {
  const first = await remember("a", "day", await generateKey());
  vi.spyOn(Date, "now").mockReturnValue(first + duration("day"));
  const next = await remember("a", "day", await generateKey());
  await forget("a", "day", first);
  expect((await recall("a", "day"))?.start).toBe(next);
  await forget("a", "day", next);
  expect(await recall("a", "day")).toBeUndefined();
});

it("refuses to remember a screen unlock without the optional permission", async () => {
  permission.mockResolvedValueOnce(false);
  await expect(remember("a", "screen", await generateKey())).rejects.toThrow("permission");
  expect(session).toEqual({});
});

it("clears screen access on revocation without querying idle state", async () => {
  await remember("a", "screen", await generateKey());
  permission.mockResolvedValueOnce(false);
  expect(await recall("a", "screen")).toBeUndefined();
  expect(session[screenGrant]).toBeUndefined();
  expect(queryState).not.toHaveBeenCalled();
});

it("handles screen lock during panel startup and leaves browser-only access alone", async () => {
  const key = await generateKey();
  await remember("a", "screen", key);
  await remember("b", "browser", key);
  queryState.mockImplementationOnce((_, reply) => reply("idle"));
  expect(await recall("a", "screen")).toBeDefined();
  queryState.mockImplementationOnce((_, reply) => reply("locked"));
  expect(await recall("a", "screen")).toBeUndefined();
  expect(session[screenGrant]).toBeUndefined();
  expect(session[browserGrant]).toBeDefined();
  expect(await recall("b", "browser")).toBeDefined();
});

it("clears orphaned keys from interrupted protection changes on logout", async () => {
  await remember("old", "device", await generateKey());
  await remember("new", "month", await generateKey());
  await clearRememberedKeys();
  expect(await recall("old", "device")).toBeUndefined();
  expect(await recall("new", "month")).toBeUndefined();
});
