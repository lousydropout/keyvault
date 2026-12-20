import { currentRows } from "../github/history";
import { expect, it } from "bun:test";
import { applyIconChange, appendItem, currentItems, iconId, siteIcons } from "./cloudItems";
import { decryptEntry, encryptEntries, isCloudItem, type Cred } from "./credentials";
import { decrypt, generateKey } from "./encryption";
import { validateCredential } from "../sync/protocol";

const draft = { title: "My backups", body: "test\n🔑" };
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2uoAAAAASUVORK5CYII=";
const title = "host:studio.example";

it("edits the current revision only and uses an empty tombstone", () => {
  const rows: Cred[] = [];
  const first = appendItem(rows, 4, undefined, draft);
  const next = appendItem(rows, 4, first, { ...draft, body: "changed" });
  expect(currentItems(rows, 4)).toEqual([next]);
  expect(() => appendItem(rows, 4, first, draft)).toThrow();
  expect(() => appendItem(rows, 4, first)).toThrow();
  expect(appendItem(rows, 4, next)).toMatchObject({ title: "", body: "", isDeleted: true });
  expect(currentItems(rows, 4)).toEqual([]);
  expect(() => appendItem(rows, 4, next, draft)).toThrow();
});

it("keeps same-title notes independent and rejects invalid note bodies", () => {
  const rows: Cred[] = [];
  appendItem(rows, 4, undefined, draft);
  appendItem(rows, 4, undefined, draft);
  for (const body of [" ", "x".repeat(32769)]) expect(() => appendItem(rows, 4, undefined, { ...draft, body })).toThrow();
  for (const bad of ["", "\u202ehello", "x".repeat(121)]) expect(() => appendItem(rows, 4, undefined, { ...draft, title: bad })).toThrow();
  expect(currentItems(rows, 4)).toHaveLength(2);
});

it("keeps icon IDs stable per site and clears the mapping on removal", async () => {
  const id = await iconId(title);
  expect(id).toBe(await iconId(title));
  expect(id).not.toBe(await iconId("host:other.example"));
  const rows: Cred[] = [];
  const icon = appendItem(rows, 5, undefined, { title, body: png }, id);
  expect(siteIcons(rows).get(title)).toEqual(icon);
  expect(() => appendItem(rows, 5, undefined, { title, body: png }, id)).toThrow();
  expect(() => appendItem(rows, 5, icon, { title: "host:other.test", body: png }, id)).toThrow();
  appendItem(rows, 5, icon);
  expect(siteIcons(rows).size).toBe(0);
  expect(appendItem(rows, 5, undefined, { title, body: png }, id).id).toBe(id);
});

it("rejects active formats, remote URLs, invalid PNGs and oversized thumbnails", () => {
  const valid = appendItem([], 5, undefined, { title, body: png }, 123);
  const large = png.replace("AAAAEAAAAB", "AAAGEAAAAB");
  for (const body of [large, "https://example.test/icon", "data:image/svg+xml,<svg/>", "data:image/png;base64,!!", png + png])
    expect(isCloudItem({ ...valid, body })).toBe(false);
});

it("round trips notes and compressed binary PNGs only in cloud batches", async () => {
  const rows: Cred[] = [];
  appendItem(rows, 4, undefined, draft);
  appendItem(rows, 5, undefined, { title, body: png }, await iconId(title));
  const key = await generateKey();
  for (const row of rows) {
    expect(() => validateCredential(row)).toThrow();
    await expect(encryptEntries(key, [row])).rejects.toThrow();
  }
  const batch = await encryptEntries(key, rows, "cloud");
  const tuples = await decrypt(key, batch) as unknown[][];
  expect(tuples[1][5]).toBeInstanceOf(Uint8Array);
  expect((await decryptEntry(key, batch, 0, undefined, true, "cloud"))).toEqual({ success: true, creds: rows });
  expect((await decryptEntry(key, batch, 0, undefined, true)).success).toBe(false);
});

it("preserves manual icons and removals when another login is created", async () => {
  const id = await iconId(title);
  const rows: Cred[] = [];
  const change = { group: title, id, body: png, automatic: true };
  applyIconChange(rows, change);
  applyIconChange(rows, change);
  expect(rows).toHaveLength(1);
  const base = siteIcons(rows).get(title)!;
  applyIconChange(rows, { group: title, id, base });
  applyIconChange(rows, change);
  expect(rows).toHaveLength(2);
  expect(siteIcons(rows).size).toBe(0);
  applyIconChange(rows, { group: title, body: png, id });
  expect(siteIcons(rows).size).toBe(1);
});

it("rejects stale icon changes and mismatched groups", async () => {
  const id = await iconId(title);
  const rows: Cred[] = [];
  const base = appendItem(rows, 5, undefined, { title, body: png }, id);
  expect(() => applyIconChange(rows, { group: "host:other.test", id, base })).toThrow();
  applyIconChange(rows, { group: title, id, base });
  expect(() => applyIconChange(rows, { group: title, id, base, body: png })).toThrow();
});

it("retains one thumbnail across replacements and only a removal marker after deletion", async () => {
  const rows: Cred[] = [];
  const id = await iconId(title);
  let icon = appendItem(rows, 5, undefined, { title, body: png }, id);
  for (let i = 0; i < 99; i++) icon = appendItem(rows, 5, icon, { title, body: png }, id);
  const kept = currentRows(rows);
  expect(kept).toEqual([icon]);
  expect(JSON.stringify(kept).length).toBeLessThan(JSON.stringify(rows).length / 90);
  const removed = appendItem(rows, 5, icon);
  const snapshot = currentRows(rows);
  expect(snapshot).toEqual([removed]);
  expect(JSON.stringify(snapshot)).not.toContain(png);
  applyIconChange(snapshot, { id, group: title, automatic: true, body: png });
  expect(snapshot).toEqual([removed]);
});
