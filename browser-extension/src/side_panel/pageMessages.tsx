import { useOperation } from "../hooks/useOperation";
import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import type { View } from "@/components/header";
import { Button } from "@/components/ui/button";
import { VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { activeSite } from "@/utils/activeSite";
import { detectionField, sessionExpired, sessionId } from "@/utils/localVault";
import { inspect, type Page, type Snapshot } from "@/utils/pageMessages";
import { ReviewMessages } from "./reviewMessages";

type Options = { github?: boolean; blocked?: boolean };

export function PageMessages(options: Options) {
  const [tab, origin] = useCurrentTab(true);
  return <Detection key={tab?.id + ":" + origin} id={tab?.id} origin={origin} manage {...options}/>;
}

export function Detection({ id, origin, manage, github, blocked }: Options & {
  id?: number; origin: string | null; manage?: boolean;
}) {
  const [sites, save, loaded, failure] = useBrowserStoreLocal<string[]>(detectionField, []);
  const [session] = useState(sessionId);
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const enabled = !!origin && Array.isArray(sites) && sites.includes(origin);
  async function change(site: string, enable: boolean) {
    setError("");
    if (!begin()) return;
    try {
      if (enable) {
        const active = await activeSite();
        if (active.id !== id || active.origin !== site) throw new Error();
      }
      if (session !== sessionId() || sessionExpired()) throw new Error();
      await save(list => enable ? [...new Set([...list, site])] : list.filter(value => value !== site));
    } catch { setError("Couldn’t save this change. Check the tab and try again."); }
    finally { done(); }
  }

  if (failure || !Array.isArray(sites) || sites.some(site => typeof site !== "string"))
    return <p role="alert">Couldn’t read message detection settings. Scanning paused.</p>;
  if (!loaded) return null;
  const scanner = enabled && id !== undefined && origin && !busy &&
    <Scanner page={{ id, origin, session }} manage={manage} github={github} blocked={blocked}/>;
  if (!manage) return scanner || null;
  return <main className="page">
    <h1>Page messages</h1>
    <p className="hint">Look for OpenPGP messages in visible text while Vault or Page messages is open and unlocked. You choose what to decrypt.</p>
    <section className="surface space-y-3">
      {origin && id !== undefined ? <>
        <div className="row"><strong><bdi dir="ltr">{origin}</bdi>
          </strong><span className={enabled ? "text-emerald-300" : "hint"}>{enabled ? "On" : "Off"}</span></div>
        <p className="hint">Applies only to this HTTPS address, including its port. Keyvault skips editors, embedded frames and hidden sections.</p>
        <Button variant={enabled ? "outline" : "default"} className="w-full" disabled={busy}
          onClick={() => change(origin, !enabled)}>{enabled ? "Stop detecting on this site" : "Detect messages on this site"}</Button>
      </> : <p className="hint">Open an HTTPS page and allow Keyvault access to use detection.</p>}
    </section>
    {error && <p role="alert">{error}</p>}
    {scanner}
    {sites.length > 0 && <details className="surface">
      <summary className="cursor-pointer">Enabled sites ({sites.length})</summary>
      <p className="hint mt-2">These addresses are encrypted in this browser. Message history is never saved.</p>
      {sites.map(site => <div className="row mt-3" key={site}>
        <bdi dir="ltr" className="text-sm">{site}</bdi>
        <button className="text-action" aria-label={"Remove " + site} disabled={busy} onClick={() => change(site, false)}>Remove</button>
      </div>)}
    </details>}
  </main>;
}

function Scanner({ page, manage, github, blocked }: Options & { page: Page; manage?: boolean }) {
  const [, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const [snapshot, setSnapshot] = useState<Snapshot | null>();
  const { id, origin, session } = page;
  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function scan() {
      if (stopped || sessionExpired() || sessionId() !== session) return;
      try {
        const { snapshot } = await inspect({ id, origin, session });
        if (!stopped) setSnapshot(snapshot);
      } catch { if (!stopped) setSnapshot(null); }
      if (!stopped) timer = window.setTimeout(scan, 3000);
    }
    void scan();
    return () => { stopped = true; clearTimeout(timer); };
  }, [id, origin, session]);

  const count = snapshot?.count ?? 0;
  useEffect(() => {
    if (!count || !chrome.action?.setBadgeText) return;
    const badge = (text: string) => void chrome.action.setBadgeText({ tabId: id, text }).catch(() => {});
    const clear = () => badge("");
    badge(String(count));
    window.addEventListener("pagehide", clear);
    return () => { window.removeEventListener("pagehide", clear); clear(); };
  }, [id, count]);

  const label = count === 1 ? "1 encrypted message" : count + " encrypted messages";
  if (!manage) return count ? <button className="row w-full rounded-lg p-2 bg-violet-400/15 text-sm"
    onClick={() => setView("Page messages")}><Mail size={16}/>{label}<span className="text-action">Review</span></button> : null;
  if (!snapshot) return <p role="status" className="hint">{snapshot === null
    ? "Can’t inspect this page. Check site access or refresh the tab." : "Checking visible text…"}</p>;
  return <section className="surface space-y-3">
    <h2>{count ? label : "No complete messages found"}</h2>
    {snapshot.limited && <p className="hint">Only part of this page was checked. For other messages, paste the encrypted text in Contacts.</p>}
    {count > 0 && (blocked ? <p role="alert">Resolve the contact conflict in Sync first.</p> :
      <ReviewMessages key={snapshot.revision} page={page} snapshot={snapshot} github={github}/>)}
  </section>;
}
