/** @jsxImportSource @solidjs/web */
import { createEffect, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { Button, Icon } from "@/components/controls.solid";
import { mountSolid } from "@/components/mountSolid";
import { createOperation } from "@/components/solidActor";
import { createSelection, createSessionGuard } from "@/components/solidStore";
import { protectedStore } from "@/sync/browserJournal";
import { activeSite } from "@/utils/activeSite";
import { detectionField, sessionId } from "@/utils/localVault";
import { inspect, type Page, type Snapshot } from "@/utils/pageMessages";
import { ReviewMessages } from "./reviewMessages.solid";
import type { Navigate } from "./messageKeys";

export type DetectionProps = {
  github?: boolean; blocked?: boolean; id?: number; origin: string | null; manage?: boolean; navigate: Navigate;
};

export function Detection(props: DetectionProps) {
  // The host remounts this view when either the tab or origin changes.
  const { id, origin } = untrack(() => ({ id: props.id, origin: props.origin }));
  const session = sessionId();
  const active = createSessionGuard();
  const sites = createSelection(detectionField, [] as string[], list => {
    if (!Array.isArray(list) || list.some(site => typeof site !== "string")) throw new Error();
    return list;
  });
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const enabled = () => !!origin && !!sites.value()?.includes(origin);

  async function change(site: string, enable: boolean) {
    if (!active() || !begin()) return;
    setError("");
    try {
      if (enable) {
        const tab = await activeSite();
        if (tab.id !== id || tab.origin !== site || !active()) throw new Error();
      }
      await protectedStore<string[]>(detectionField, []).update(list => {
        if (!active()) throw new Error();
        if (enable && !list.includes(site)) list.push(site);
        if (!enable) list.splice(0, list.length, ...list.filter(value => value !== site));
      });
    } catch { if (active()) setError("Couldn’t save this change. Check the tab and try again."); }
    finally { done(); }
  }

  const scanner = () => enabled() && id !== undefined && origin && !busy() &&
    <Scanner {...props} page={{ id, origin, session }}/>;
  return <Show when={!sites.error()} fallback={<p role="alert">Couldn’t read message detection settings. Scanning paused.</p>}>
    <Show when={sites.ready()}>
      {props.manage ? <main class="page">
        <h1>Page messages</h1>
        <p class="hint">Look for OpenPGP messages in visible text while Vault or Page messages is open and unlocked. You choose what to decrypt.</p>
        <section class="surface space-y-3">
          {origin && id !== undefined ? <>
            <div class="row"><strong><bdi dir="ltr">{origin}</bdi></strong>
              <span class={enabled() ? "text-emerald-300" : "hint"}>{enabled() ? "On" : "Off"}</span></div>
            <p class="hint">Applies only to this HTTPS address, including its port. Keyvault skips editors, embedded frames and hidden sections.</p>
            <Button variant={enabled() ? "outline" : "default"} class="w-full" disabled={busy()}
              onClick={() => change(origin, !enabled())}>{enabled() ? "Stop detecting on this site" : "Detect messages on this site"}</Button>
          </> : <p class="hint">Open an HTTPS page and allow Keyvault access to use detection.</p>}
        </section>
        {error() && <p role="alert">{error()}</p>}
        {scanner()}
        <Show when={sites.value()?.length}>
          <details class="surface">
            <summary class="cursor-pointer">Enabled sites ({sites.value()?.length})</summary>
            <p class="hint mt-2">These addresses are encrypted in this browser. Message history is never saved.</p>
            <For each={sites.value()}>{site => <div class="row mt-3">
              <bdi dir="ltr" class="text-sm">{site}</bdi>
              <button class="text-action" aria-label={"Remove " + site} disabled={busy()} onClick={() => change(site, false)}>Remove</button>
            </div>}</For>
          </details>
        </Show>
      </main> : scanner()}
    </Show>
  </Show>;
}

function Scanner(props: DetectionProps & { page: Page }) {
  const page = untrack(() => props.page);
  const active = createSessionGuard();
  const [snapshot, setSnapshot] = createSignal<Snapshot | null>();
  onSettled(() => {
    let timer: number | undefined;
    async function scan() {
      if (!active()) return;
      try {
        const result = await inspect(page);
        if (active()) setSnapshot(result.snapshot);
      } catch { if (active()) setSnapshot(null); }
      if (active()) timer = window.setTimeout(scan, 3000);
    }
    void scan();
    return () => clearTimeout(timer);
  });

  const count = () => snapshot()?.count ?? 0;
  createEffect(count, total => {
    if (!total || !chrome.action?.setBadgeText) return;
    const badge = (text: string) => void chrome.action.setBadgeText({ tabId: page.id, text }).catch(() => {});
    const clear = () => badge("");
    badge(String(total));
    window.addEventListener("pagehide", clear);
    return () => { window.removeEventListener("pagehide", clear); clear(); };
  });

  const label = () => count() === 1 ? "1 encrypted message" : count() + " encrypted messages";
  return <Show when={props.manage} fallback={count() > 0 && <button class="row w-full rounded-lg p-2 bg-violet-400/15 text-sm"
    onClick={() => props.navigate("Page messages")}><Icon name="mail" size={16}/>{label()}<span class="text-action">Review</span></button>}>
    <Show when={snapshot()} fallback={<p role="status" class="hint">{snapshot() === null
      ? "Can’t inspect this page. Check site access or refresh the tab." : "Checking visible text…"}</p>}>
      <section class="surface space-y-3">
        <h2>{count() ? label() : "No complete messages found"}</h2>
        {snapshot()?.limited && <p class="hint">Only part of this page was checked. For other messages, paste the encrypted text in Contacts.</p>}
        {count() > 0 && (props.blocked ? <p role="alert">Resolve the contact conflict in Sync first.</p> :
          <Show keyed when={snapshot()?.revision}>{revision =>
            <ReviewMessages page={page} revision={revision} count={count()} github={props.github}/>}
          </Show>)}
      </section>
    </Show>
  </Show>;
}

export const mountDetection = mountSolid<DetectionProps>(props => <Detection {...props()}/>);
