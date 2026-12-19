/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { createOperation } from "@/components/solidActor";
import { mountSolid } from "@/components/mountSolid";
import { Button, Icon, inputClass } from "@/components/controls.solid";
import { startPage } from "@/components/panelFocus";
import { refreshableOrigin, type ActiveSite } from "@/utils/activeSite";
import { groupLogins, loginSite, vaultMatch } from "@/utils/credentialOrigin";
import { matchingNotes, type LoginSummary } from "@/utils/loginIndex";
import type { IconOptions } from "@/side_panel/iconAccess";
import { CredentialGroup } from "./credentialCard.solid";
import { PasskeyControl } from "./PasskeyControl.solid";

type Props = {
  tab?: ActiveSite;
  origin: string | null;
  logins?: LoginSummary[];
  error: boolean;
  icons?: IconOptions;
  manual: boolean;
  add: () => Promise<void>;
  edit: (cred: LoginSummary) => Promise<void>;
  refresh?: () => Promise<void>;
};

function rankLogins(logins: LoginSummary[], origin: string | null) {
  const exact: typeof logins = [], other: typeof logins = [];
  const related: { login: typeof logins[number]; depth: number }[] = [];
  for (const login of logins) {
    const match = vaultMatch(login, origin).rank;
    if (match === "exact") exact.push(login);
    else if (match === "host")
      related.push({ login, depth: loginSite(login.url).site.split(".").length });
    else other.push(login);
  }
  // All eligible hosts are suffixes of this tab's hostname. Rank the
  // closest ancestor first and preserve account order within each host.
  related.sort((a, b) => b.depth - a.depth);
  const site = [...exact, ...related.map(row => row.login)];
  return { site, current: new Set(site), all: [...site, ...other] };
}

export function VaultList(props: Props) {
  const [search, setSearch] = createSignal("");
  const [refresh, setRefresh] = createSignal("");
  const [thisSite, setThisSite] = createSignal(true);
  let searchField!: HTMLInputElement;
  let focusSearch = false;
  function searchAll() {
    focusSearch = true;
    setThisSite(false);
  }
  createEffect(thisSite, () => {
    // The shortcut disappears and the input may have been disabled until now.
    if (focusSearch) searchField.focus();
    focusSearch = false;
  });
  const origin = untrack(() => props.origin);
  const tabId = untrack(() => props.tab?.id);
  const logins = createMemo(() => props.logins ?? []);
  const ranked = createMemo(() => rankLogins(logins(), origin));
  const query = createMemo(() => search().trim().toLowerCase());
  const [notes, setNotes] = createSignal<{ entries: LoginSummary[]; term: string; ids: Set<number> | null }>();
  const hasNotes = createMemo(() => logins().some(login => !!login.note));
  const noteMatches = createMemo(() => {
    const result = notes();
    return result && result.entries === logins() && result.term === query() ? result.ids : undefined;
  });
  // Don't report zero results before the deferred search of encrypted notes completes.
  const searchingNotes = () => !!query() && hasNotes() && noteMatches() === undefined;
  const incomplete = () => noteMatches() === null;

  onSettled(() => { window.scrollTo(0, 0); });
  createEffect(() => [logins(), query(), hasNotes()] as const, ([entries, term, withNotes]) => {
    setNotes(undefined);
    if (!term || !withNotes) return;
    let active = true;
    const timer = setTimeout(() => {
      void matchingNotes(entries, term, () => active).then(ids => {
        if (active) setNotes({ entries, term, ids });
      }).catch(() => {
        if (active) setNotes({ entries, term, ids: null });
      });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  });

  const groups = createMemo(() => {
    const term = query();
    const ids = noteMatches();
    const list = thisSite() ? ranked().site : ranked().all;
    const matches = !term ? list : list.filter(login => ids?.has(login.id) ||
      [login.url, login.username, ...(login.linkedSites ?? []), ...(login.passkeys ?? []).map(key => key.rpId)]
        .some(text => text?.toLowerCase().includes(term)));
    return Array.from(groupLogins(matches), ([key, group]) => ({ key, ...group }));
  });
  const searchStatus = createMemo(() => {
    if (!query() || searchingNotes() || !props.logins || !props.tab || props.error) return "";
    const count = groups().reduce((sum, group) => sum + group.accounts.length, 0);
    if (!count && incomplete()) return "";
    return count + (count === 1 ? " matching login" : " matching logins");
  });

  createEffect(refresh, message => {
    if (message !== "Chain checked") return;
    const timer = setTimeout(() => setRefresh(""), 2000);
    return () => clearTimeout(timer);
  });
  async function refreshVault() {
    if (!props.refresh) return;
    setRefresh("Checking chain…");
    try {
      await props.refresh();
      setRefresh("Chain checked");
    } catch { setRefresh("Could not check the chain. Try again."); }
  }

  return <main class="page">
    <div class="row flex-wrap">
      <h1 ref={startPage} tabindex={-1}>Credentials</h1>
      <Button size="sm" onClick={() => props.add()}><Icon name="plus" size={17} />New login</Button>
    </div>
    <div class="relative">
      <Icon name="search" size={17} class="absolute top-3 left-3 text-muted-foreground" />
      <input ref={node => { searchField = node; }} aria-label="Search credentials"
        aria-describedby={incomplete() ? "login-search-status login-search-error" : "login-search-status"}
        value={search()} disabled={!props.tab || (thisSite() && !origin)} onInput={event => setSearch(event.currentTarget.value)}
        class={inputClass + " px-9"} placeholder={thisSite() ? "Search this site" : "Search all logins"} />
      {search() && <button class="icon-button absolute top-1 right-1" aria-label="Clear search"
        onClick={() => { setSearch(""); searchField.focus(); }}><Icon name="close" size={16} /></button>}
      <span id="login-search-status" role="status" aria-live="polite" aria-atomic="true" class="sr-only">{searchStatus()}</span>
    </div>
    <div class="row">
      <div class="segments" role="group" aria-label="Filter credentials">
        <button aria-pressed={thisSite() ? "true" : "false"} onClick={() => setThisSite(true)}
          title={origin ?? "Open an HTTPS page to match logins and use passkeys"}>This site ({ranked().site.length})</button>
        <button aria-pressed={!thisSite() ? "true" : "false"} onClick={() => setThisSite(false)} disabled={!props.tab}>All sites ({logins().length})</button>
      </div>
      {props.refresh && <button class="icon-button" onClick={refreshVault} disabled={refresh() === "Checking chain…"}
        title="Refresh from chain" aria-label="Refresh from chain"><Icon name="refresh" size={16} /></button>}
    </div>
    {origin && ranked().site.length > 0 && !query() && <p class="hint">
      Logins for <bdi class="font-medium text-foreground">{new URL(origin).host}</bdi>
    </p>}
    {refresh() && <p role="status" class="hint">{refresh()}</p>}
    {incomplete() && <p id="login-search-error" role="alert">Could not search login notes. Results may be incomplete.</p>}
    {thisSite() && origin && tabId !== undefined && props.manual &&
      <PasskeyControl tabId={tabId} origin={origin} automatic={false}/>}
    {!origin && tabId !== undefined && props.tab?.refreshOrigin &&
      <DisconnectedTab tabId={tabId} refreshOrigin={props.tab.refreshOrigin} />}
    {props.error ? <p role="alert">Could not read saved logins. Reopen the vault to retry.</p> :
      !props.logins || !props.tab ? <p role="status">Loading logins…</p> :
      thisSite() && !origin && logins().length > 0 ? (
        !props.tab.refreshOrigin && <button class="text-action self-center" onClick={searchAll}>Search all sites</button>
      ) : <Show when={groups().length > 0} fallback={
        searchingNotes() ? <p class="hint text-center py-7">Searching login notes…</p> : <div class="text-center py-7 px-4 space-y-2">
          <Icon name="key" size={26} class="text-violet-300 mx-auto mb-3" />
          <h2>{incomplete() ? "No matches outside notes" : query() ? "No matching logins" :
            !logins().length ? "Your vault is empty" : "No logins for this site"}</h2>
          {thisSite() && logins().length ? <button class="text-action" onClick={searchAll}>Search all sites</button> :
            <p class="hint">{query() ? "Try another site or username." : "Use New login to save a password or authenticator. Open an HTTPS site to use passkeys."}</p>}
        </div>
      }>
        <div class="space-y-2">
          <For each={groups()} keyed={group => group.key}>
            {group => <CredentialGroup site={group().site} accounts={group().accounts} tab={props.tab}
              icon={props.icons?.icons.get(group().key)?.body} edit={props.edit}
              autoOpen={group().accounts.some(login => ranked().current.has(login))} />}
          </For>
        </div>
      </Show>}
  </main>;
}

function DisconnectedTab(props: { tabId: number; refreshOrigin: string }) {
  const { busy, failed, begin, done, fail } = createOperation();
  async function reload() {
    const { tabId, refreshOrigin } = props;
    if (!begin()) return;
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (active?.id !== tabId || refreshableOrigin(active) !== refreshOrigin) throw new Error("Tab changed");
      await chrome.tabs.reload(tabId);
      // useCurrentTab checks the new document on navigation.
      done();
    } catch { fail(); }
  }
  return <div class="surface space-y-2">
    <strong>Can’t connect to this tab</strong>
    <p class="hint">On an HTTPS sign-in page, allow Keyvault access to the site, then refresh. Unsaved changes on the page may be lost.</p>
    <Button variant="outline" size="sm" class="w-full" disabled={busy()} onClick={reload}>
      <Icon name="refresh" size={14} />{busy() ? "Refreshing…" : "Refresh page"}
    </Button>
    {failed() && <p role="alert">Couldn’t refresh this tab. Check the active page.</p>}
  </div>;
}

export const mountVaultList = mountSolid<Props>(props => <VaultList {...props()} />);
