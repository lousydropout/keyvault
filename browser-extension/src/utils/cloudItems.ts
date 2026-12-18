import { credentialRevisionKey, CURRENT_VERSION, generateId, isCloudItem, type CloudItem, type Cred } from "./credentials";

export function currentItems(rows: Cred[], type: CloudItem["type"]) {
  const current = new Map<number, CloudItem>();
  for (const row of rows) {
    if (row.type !== type) continue;
    if (!isCloudItem(row)) throw new Error("Invalid vault item");
    if ((current.get(row.id)?.timestamp ?? -1) <= row.timestamp) current.set(row.id, row);
  }
  return [...current.values()].filter(row => !row.isDeleted);
}

export function siteIcons(rows: Cred[]) {
  return new Map(currentItems(rows, 5).map(icon => [icon.title, icon]));
}

// A stable numeric ID makes concurrent first uploads for the same site
// conflict. This ID and the exact site key stay inside encrypted records.
export async function iconId(group: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode("keyvault/site-icon/v1/" + group)));
  return bytes.slice(0, 6).reduce((sum, byte) => sum * 256 + byte, 0);
}

export function appendItem(rows: Cred[], type: CloudItem["type"], base: CloudItem | undefined,
    next?: { title: string; body: string }, siteId?: number) {
  const id = base?.id ?? (type === 5 ? siteId : generateId());
  if (id === undefined || (!base && !next) || (base && (base.isDeleted || base.type !== type))) throw new Error();
  const history = rows.filter(row => row.type === type && row.id === id);
  const last = currentItems(history, type)[0];
  if (base ? !last || credentialRevisionKey(base) !== credentialRevisionKey(last) : last || (type === 4 && history.length))
    throw new Error("Item changed");
  if (type === 5 && next && history.some(row => isCloudItem(row) && !row.isDeleted && row.title !== next.title))
    throw new Error("Site mismatch");
  const item: CloudItem = {
    version: CURRENT_VERSION, type, id, timestamp: history.reduce((time, row) => Math.max(time, row.timestamp + 1), Date.now()),
    title: next?.title ?? "", body: next?.body ?? "", isDeleted: !next,
  };
  if (!isCloudItem(item)) throw new Error("Invalid vault item");
  rows.push(item);
  return item;
}

export type IconChange = {
  group: string; id: number; base?: CloudItem; body?: string; automatic?: boolean;
};

// Automatic capture never replaces a custom icon or reverses a removal,
// even when another device synced while the form was open.
export function applyIconChange(rows: Cred[], change: IconChange) {
  const { group, id, base, body, automatic } = change;
  if (automatic && rows.some(row => row.type === 5 && row.id === id)) return;
  if (base && (base.title !== group || base.id !== id)) throw new Error("Site mismatch");
  appendItem(rows, 5, base, body ? { title: group, body } : undefined, id);
}
