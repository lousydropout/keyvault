import browser from "webextension-polyfill";
import { createContext, useContext, useEffect, useState } from "react";
import { Image } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SettingsGroup } from "@/components/SettingsGroup";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { iconId, type IconChange } from "@/utils/cloudItems";
import { credentialOrigin, loginSite } from "@/utils/credentialOrigin";
import type { CloudItem } from "@/utils/credentials";
import { iconModeField } from "@/utils/localVault";

type IconMode = "hidden" | "manual" | "automatic";
const permission = { permissions: ["favicon"] };
const supported = import.meta.env.MODE !== "firefox";
const useIconMode = () => useBrowserStoreLocal<IconMode>(iconModeField, "manual");

// Reconcile external permission changes, including revocation while locked.
export function useIconAccess() {
  const [mode, write, ready] = useIconMode();
  useEffect(() => {
    if (!supported || !ready || mode !== "automatic") return;
    let active = true;
    const disable = () => {
      if (active) void write(current => current === "automatic" ? "manual" : current);
    };
    const removed = (grant: { permissions?: readonly string[] }) => {
      if (grant.permissions?.includes("favicon")) disable();
    };
    browser.permissions.onRemoved.addListener(removed);
    void chrome.permissions.contains(permission).then(granted => { if (!granted) disable(); }, disable);
    return () => { active = false; browser.permissions.onRemoved.removeListener(removed); };
  }, [mode, ready, write]);
  return ready ? mode : "hidden";
}
export const SiteIcons = createContext<{ icons: Map<string, CloudItem>; removed: Set<number>; auto: boolean } | undefined>(undefined);
export const SiteGroup = createContext("");

export function useSiteIcon() {
  const group = useContext(SiteGroup);
  return useContext(SiteIcons)?.icons.get(group);
}

export function SiteIconSettings() {
  const [mode, write, ready, failure] = useIconMode();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const show = mode !== "hidden";
  const auto = mode === "automatic";

  async function change(next: IconMode) {
    setBusy(true);
    setError("");
    try {
      if (next === "automatic" && !await chrome.permissions.request(permission)) {
        setError("Favicon access was denied. You can still upload a PNG in Edit login.");
        return;
      }
      await write(next);
      if (supported && next !== "automatic" && await chrome.permissions.contains(permission))
        await chrome.permissions.remove(permission);
    } catch {
      setError("Check the extension’s permissions and try again.");
    } finally { setBusy(false); }
  }

  return <SettingsGroup title="Site icons" icon={Image}
    detail={!ready ? "Loading…" : !show ? "Initials only" : auto ? "Save favicons on creation" : "Saved icons only"}>
    <label className="row">Show site icons
      <Switch aria-label="Show site icons" disabled={busy || !ready} checked={show}
        onCheckedChange={enabled => change(enabled ? "manual" : "hidden")} />
    </label>
    <p className="hint">Turning this off shows initials and stops automatic capture in this browser. Saved icons stay in the vault.</p>
    {supported && <>
      <label className="row">Auto-save favicons for new logins
        <Switch aria-label="Auto-save favicons for new logins" disabled={busy || !ready || !show} checked={auto}
          onCheckedChange={enabled => change(enabled ? "automatic" : "manual")} />
      </label>
      <p className="hint">When you save a new login for the active HTTPS site, Keyvault can copy its icon from the browser’s cache. Existing logins and imports are skipped. Use Edit login to choose an icon yourself.</p>
    </>}
    {(error || failure) && <p role="alert">{error || "Couldn’t read site icon settings."}</p>}
  </SettingsGroup>;
}

// Accept a bounded local PNG, then re-encode only the pixels. Never fetch a
// favicon from a website or interpret uploaded SVG, HTML or remote URLs.
async function thumbnail(file: Blob) {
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

// Query only the browser's internal endpoint. A cache miss can return the
// generic browser globe. Compare it to a guaranteed empty lookup.
async function cachedIcon(host: string) {
  const signal = AbortSignal.timeout(1500);
  async function read(pageUrl: string) {
    const url = new URL(chrome.runtime.getURL("_favicon/"));
    url.searchParams.set("pageUrl", pageUrl);
    url.searchParams.set("size", "16");
    const response = await fetch(url, { signal, redirect: "error" });
    if (!response.ok) throw new Error();
    return thumbnail(await response.blob());
  }
  const root = "https://" + host;
  const [body, fallback] = await Promise.all([read(root + "/"), read("https://no-icon.invalid/")]);
  if (body !== fallback) return body;
  // Chrome may have an icon only for the sign-in path. Use the existing
  // activeTab grant where available. Never save a path or pass on a query.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && credentialOrigin(tab.url) === root) {
    const path = new URL(tab.url).pathname;
    if (path !== "/") {
      const page = await read(root + path);
      if (page !== fallback) return page;
    }
  }
  throw new Error();
}

export function useLoginIcon(url: string, creating: boolean, activeOrigin: string) {
  const options = useContext(SiteIcons);
  const { key: group, host, site } = loginSite(url.trim());
  const saved = options?.icons.get(group);
  const [change, setChange] = useState<IconChange>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [skip, setSkip] = useState(false);
  const draft = change?.group === group ? change : undefined;
  const preview = draft ? draft.body : saved?.body;
  const capture = supported && options?.auto && creating && !saved && !draft && host && activeOrigin === "https://" + host;

  async function prepare(): Promise<IconChange | undefined> {
    if (!options) return;
    if (draft) return draft;
    if (!capture || skip || !host) return;
    try {
      if (!await chrome.permissions.contains(permission)) return;
      const id = await iconId(group);
      if (options.removed.has(id)) return;
      return { group, id, body: await cachedIcon(host), automatic: true };
    } catch { /* A cache miss must never prevent saving a login. */ }
  }

  async function choose(source: File | "browser" | "remove") {
    setBusy(true);
    setError("");
    try {
      let body: string | undefined;
      if (source === "browser") {
        if (!host || !await chrome.permissions.request(permission)) {
          setError("Favicon access was denied. Choose a PNG instead.");
          return;
        }
        try { body = await cachedIcon(host); }
        finally { if (!options?.auto) await chrome.permissions.remove(permission); }
      } else if (source !== "remove") body = await thumbnail(source);
      setChange(body === saved?.body ? undefined : { group, id: await iconId(group), base: saved, body });
    } catch {
      setError(source === "browser" ? "No cached favicon available. Visit this site first or choose a PNG." :
        "Couldn’t update the icon. Choose a PNG up to 1 MiB and 2048 × 2048 pixels.");
    } finally { setBusy(false); }
  }

  const editor = options && url.trim() && group.length <= 512 && <div className="space-y-2">
    {capture && <label className="flex gap-2 items-center text-sm">
      <input type="checkbox" checked={!skip} onChange={e => setSkip(!e.target.checked)} />
      Save this site’s favicon if available
    </label>}
    <details className="surface">
      <summary className="text-action cursor-pointer">
        {preview && <img src={preview} alt="" width="20" height="20" className="inline mr-2" />}
        Site icon{draft && (preview ? " · New" : " · Remove")}
      </summary>
      <div className="mt-3 space-y-2">
        <p className="hint">Saving changes the icon for all logins under <bdi>{site}</bdi>. Choose a PNG up to 1 MiB and 2048 × 2048 pixels.</p>
        {supported && host && <Button type="button" size="sm" variant="secondary" disabled={busy}
          onClick={() => choose("browser")}>Use cached favicon</Button>}
        <input type="file" aria-label="Choose site icon" accept="image/png" disabled={busy} className="w-full min-w-0 text-xs"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void choose(file);
          }} />
        {saved && preview && <Button type="button" variant="outline" size="sm" disabled={busy}
          onClick={() => choose("remove")}>Remove icon</Button>}
        {draft && <Button type="button" variant="ghost" size="sm" disabled={busy}
          onClick={() => { setChange(undefined); setError(""); }}>Undo</Button>}
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  </div>;
  return { editor, busy, prepare };
}
