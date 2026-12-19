/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal } from "solid-js";
import { Icon, Button } from "@/components/controls.solid";
import { createOperation } from "@/components/solidActor";
import { iconId, type IconChange } from "@/utils/cloudItems";
import { credentialOrigin, loginMatch, loginSite } from "@/utils/credentialOrigin";
import type { IconOptions } from "@/hooks/useSiteIcons";
import { permission, supported } from "./iconAccess";

// Decode only bounded PNGs and re-encode their pixels locally.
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

export function createLoginIcon(url: () => string, creating: boolean, activeOrigin: () => string,
  options: () => IconOptions | undefined) {
  const location = createMemo(() => loginSite(url().trim()));
  const group = () => location().key;
  const host = () => location().host;
  const saved = () => options()?.icons.get(group());
  const [change, setChange] = createSignal<IconChange>();
  const { busy, begin, done } = createOperation();
  const [expanded, setExpanded] = createSignal(false);
  const [feedback, setFeedback] = createSignal<{ group: string; error?: string }>();
  const message = () => feedback()?.group === group() ? feedback() : undefined;
  const [skip, setSkip] = createSignal(false);
  const draft = () => change()?.group === group() ? change() : undefined;
  const preview = () => draft() ? draft()?.body : saved()?.body;
  const capture = () => supported && options()?.auto && creating && !saved() && !draft() && host() && activeOrigin() === "https://" + host();
  const subdomain = () => supported && !creating && host() && activeOrigin() !== "https://" + host() &&
    loginMatch(url().trim(), activeOrigin()) === "host" ? new URL(activeOrigin()).host : null;

  async function prepare(): Promise<IconChange | undefined> {
    const config = options();
    if (!config) return;
    if (draft()) return draft();
    const { key, host } = location();
    if (!capture() || skip() || !host) return;
    try {
      if (!await chrome.permissions.contains(permission)) return;
      const id = await iconId(key);
      if (config.removed.has(id)) return;
      return { group: key, id, body: await cachedIcon(host), automatic: true };
    } catch { /* A cache miss must never prevent saving a login. */ }
  }

  async function choose(source: File | "browser" | "remove", from = host()) {
    const group = location().key;
    const saved = options()?.icons.get(group);
    if (!begin()) return;
    setFeedback(undefined);
    try {
      let body: string | undefined;
      if (source === "browser") {
        if (!from || !await chrome.permissions.request(permission)) {
          setFeedback({ group, error: "Favicon access was denied. Expand Site icon to choose a PNG." });
          return;
        }
        try { body = await cachedIcon(from); }
        finally { if (!options()?.auto) await chrome.permissions.remove(permission); }
      } else if (source !== "remove") body = await thumbnail(source);
      setChange(body === saved?.body ? undefined : { group, id: await iconId(group), base: saved, body });
      if (body === saved?.body) setFeedback({ group });
    } catch {
      setFeedback({ group, error: source === "browser" ? `No cached favicon for ${from}. Visit the site and retry or choose a PNG under Site icon.` :
        "Couldn’t update the icon. Choose a PNG up to 1 MiB and 2048 × 2048 pixels." });
    } finally { done(); }
  }

  const cacheButton = () => supported && host() && <Button type="button" size="sm" variant="secondary"
    class="h-8 px-2 text-[13px]" disabled={busy()} onClick={() => choose("browser")}>
    {creating ? "Use cached favicon" : preview() ? "Refresh favicon" : "Cache favicon"}
  </Button>;
  const editor = () => options() && url().trim() && group().length <= 512 && <div class="space-y-2">
    {capture() && <label class="flex gap-2 items-center text-sm">
      <input type="checkbox" checked={!skip()} onChange={e => setSkip(!e.currentTarget.checked)} />
      Save this site’s favicon if available
    </label>}
    <div class="surface space-y-2">
      <div class="row flex-wrap">
        <button type="button" class="text-action flex items-center gap-1.5" aria-expanded={expanded() ? "true" : "false"}
          onClick={() => setExpanded(!expanded())}>
          {preview() && <img src={preview()} alt="" width="20" height="20" />}
          Site icon
          <Icon name="down" size={14} class={expanded() ? "rotate-180" : ""} />
        </button>
        {!creating && cacheButton()}
      </div>
      {expanded() && <div class="space-y-2">
        <p class="hint">Saving changes the icon for all logins under <bdi>{location().site}</bdi>. Choose a PNG up to 1 MiB and 2048 × 2048 pixels.</p>
        {creating && cacheButton()}
        {subdomain() && <button type="button" class="text-action break-all text-left" disabled={busy()}
          onClick={() => choose("browser", subdomain()!)}>Use favicon from <bdi>{subdomain()}</bdi></button>}
        <input type="file" aria-label="Choose site icon" accept="image/png" disabled={busy()} class="w-full min-w-0 text-xs"
          onChange={e => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void choose(file);
          }} />
        {saved() && preview() && <Button type="button" variant="outline" size="sm" disabled={busy()}
          onClick={() => choose("remove")}>Remove icon</Button>}
      </div>}
      {busy() ? <p role="status" class="hint">Reading icon…</p> : message() && (message()?.error
        ? <p role="alert" class="break-words">{message()?.error}</p>
        : <p role="status" class="hint">This icon is already saved.</p>)}
      {draft() && <div class="row">
        <p role="status" class="hint">Choose {creating ? "Add credential" : "Update credential"} to {preview() ? "save" : "remove"} this icon for all logins under <bdi class="break-all">{location().site}</bdi>.</p>
        <button type="button" class="text-action" disabled={busy()}
          onClick={() => { setChange(undefined); setFeedback(undefined); }}>Undo</button>
      </div>}
    </div>
  </div>;
  return { editor, busy, prepare };
}
