import { createContext, useContext, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import { appendItem, iconId } from "@/utils/cloudItems";
import type { CloudItem, Cred } from "@/utils/credentials";
import { sessionExpired, sessionId } from "@/utils/localVault";

export const SiteIcons = createContext<Map<string, CloudItem> | undefined>(undefined);
export const SiteGroup = createContext("");

export function useSiteIcon() {
  const group = useContext(SiteGroup);
  return useContext(SiteIcons)?.get(group);
}

// Accept a bounded local PNG, then re-encode only the pixels. Never fetch a
// favicon from a website or interpret uploaded SVG, HTML or remote URLs.
async function thumbnail(file: File) {
  if (file.size > 1024 * 1024 || file.size < 33) throw new Error();
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
      header.getUint32(12) !== 0x49484452 || header.getUint32(16) > 2048 || header.getUint32(20) > 2048)
    throw new Error();
  const bitmap = await createImageBitmap(new Blob([file], { type: "image/png" }));
  try {
    const canvas = document.createElement("canvas");
    const size = Math.min(32, Math.max(bitmap.width, bitmap.height));
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    const scale = size / Math.max(bitmap.width, bitmap.height);
    const w = bitmap.width * scale, h = bitmap.height * scale;
    context.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally { bitmap.close(); }
}

export function SiteIconEditor() {
  const group = useContext(SiteGroup);
  const icons = useContext(SiteIcons);
  const icon = icons?.get(group);
  const [session] = useState(sessionId);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const section = useRef<HTMLDetailsElement>(null);
  if (!icons || !group || group.length > 512) return null;

  async function change(file?: File) {
    setBusy(true);
    setError("");
    try {
      const body = file && await thumbnail(file);
      const id = await iconId(group);
      await protectedStore<Cred[]>(PENDING_CREDS, []).update(rows => {
        if (!section.current?.isConnected || sessionExpired() || sessionId() !== session) throw new Error();
        appendItem(rows, 5, icon, body ? { title: group, body } : undefined, id);
      });
    } catch {
      setError("Couldn’t update the icon. Check the PNG and reopen this login to retry.");
    } finally { setBusy(false); }
  }

  return <details className="border-t mt-2 pt-2" ref={section}>
    <summary className="text-action cursor-pointer">Site icon</summary>
    <p className="hint my-2">Select a PNG up to 1 MiB and 2048 × 2048 pixels. All logins for this site share the encrypted icon.</p>
    <input type="file" aria-label="Choose site icon" accept="image/png" disabled={busy} className="w-full min-w-0 text-xs"
      onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void change(file);
      }} />
    {icon && <Button className="mt-2" variant="outline" size="sm" disabled={busy} onClick={() => change()}>Remove icon</Button>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
