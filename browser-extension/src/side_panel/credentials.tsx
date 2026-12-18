import { SiteGroup } from "./siteIcons";
import { Detection } from "./pageMessages";
import { KeyRound, Plus, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Hex } from "viem";
import { View } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NUM_ENTRIES, PUBKEY, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { refreshableOrigin, type ActiveSite } from "@/utils/activeSite";
import { groupLogins, loginSite, vaultMatch } from "@/utils/credentialOrigin";
import { useLoginIndex, useNoteMatches } from "@/hooks/useLoginIndex";
import { getNumEntries } from "@/utils/getNumEntries";
import { useChainInfo } from "./chain";
import { CredentialGroup } from "./credentialCard";
import { ManualPasskeys } from "./passkeys";

export const Credentials = ({github = false}: {github?: boolean}) => {
  const index = useLoginIndex();
  const [tab, origin] = useCurrentTab(true);
  // Reset the search and visibility before rendering a different tab or document.
  // Keep the encrypted index mounted across navigation.
  return <VaultList key={`${tab?.id}:${origin}`} github={github} index={index} tab={tab} origin={origin} />;
};

function VaultList({ github, index, tab, origin }: {
  github: boolean;
  index: ReturnType<typeof useLoginIndex>;
  tab: ActiveSite | undefined;
  origin: string | null;
}) {
  const { logins: entries, error: loadError } = index;
  const logins = entries ?? [];
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [, setNumEntries] = useBrowserStoreLocal<number>(NUM_ENTRIES, -1);
  const [, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const { chainId } = useChainInfo();
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState("");
  const [thisSite, setThisSite] = useState(true);
  const { site, all, current } = useMemo(() => {
    const exact: typeof logins = [], other: typeof logins = [];
    const related: { login: typeof logins[number]; depth: number }[] = [];
    for (const login of entries ?? []) {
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
  }, [entries, origin]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const query = search.trim().toLowerCase();
  const notes = useNoteMatches(entries, query);
  const matches = (thisSite ? site : all).filter(login =>
    notes?.has(login.id) || [login.url, login.username, ...(login.linkedSites ?? []), ...(login.passkeys ?? []).map(key => key.rpId)].some(text => text?.toLowerCase().includes(query)));

  async function refreshVault() {
    setRefresh("Checking chain…");
    try {
      const count = await getNumEntries(pubkey as Hex, chainId);
      if (count === undefined) throw new Error();
      await setNumEntries(count);
      setRefresh("Chain checked");
      setTimeout(() => setRefresh(""), 2000);
    } catch { setRefresh("Could not check the chain. Try again."); }
  }

  return <main className="page">
    <div className="row">
      <h1>Credentials</h1>
      <Button size="sm" onClick={() => setView("New Credential")}><Plus size={17} />New login</Button>
    </div>
    {import.meta.env.MODE !== "firefox" && origin && <Detection id={tab?.id} origin={origin}/>}
    <div className="relative">
      <Search size={17} className="absolute top-3 left-3 text-muted-foreground" />
      <Input aria-label="Search credentials" value={search} disabled={!tab || (thisSite && !origin)} onChange={event => setSearch(event.target.value)}
        className="px-9" placeholder={thisSite ? "Search this site" : "Search all logins"} />
      {search && <button className="icon-button absolute top-1 right-1" aria-label="Clear search"
        onClick={() => setSearch("")}><X size={16} /></button>}
    </div>
    <div className="row">
      <div className="segments" role="group" aria-label="Filter credentials">
        <button aria-pressed={thisSite} onClick={() => setThisSite(true)}
          title={origin ?? "Open an HTTPS page to match logins and use passkeys"}>This site ({site.length})</button>
        <button aria-pressed={!thisSite} onClick={() => setThisSite(false)} disabled={!tab}>All sites ({logins.length})</button>
      </div>
      {!github && pubkey && <button className="icon-button" onClick={refreshVault} disabled={refresh === "Checking chain…"}
        title="Refresh from chain" aria-label="Refresh from chain"><RefreshCw size={16} /></button>}
    </div>
    {origin && site.length > 0 && !query && <p className="hint">
      Logins for <bdi className="font-medium text-foreground">{new URL(origin).host}</bdi>
    </p>}
    {refresh && <p role="status" className="hint">{refresh}</p>}
    {thisSite && origin && tab?.id !== undefined && <ManualPasskeys key={tab.id + origin} tabId={tab.id} origin={origin} />}
    {!thisSite && !origin && tab?.id !== undefined && tab.refreshOrigin &&
      <DisconnectedTab tabId={tab.id} refreshOrigin={tab.refreshOrigin} />}
    {loadError ? <p role="alert">Could not read saved logins. Reopen the vault to retry.</p> :
      !entries || !tab ? <p role="status">Loading logins…</p> :
      thisSite && !origin && logins.length > 0 ? (
        tab.id !== undefined && tab.refreshOrigin
          ? <DisconnectedTab tabId={tab.id} refreshOrigin={tab.refreshOrigin} />
          : <button className="text-action self-center" onClick={() => setThisSite(false)}>Search all sites</button>
      ) :
      matches.length ? <div className="space-y-2">
        {Array.from(groupLogins(matches), ([key, group]) =>
          <SiteGroup.Provider key={key} value={key}>
            <CredentialGroup {...group} tab={tab} autoOpen={group.accounts.some(login => current.has(login))} />
          </SiteGroup.Provider>)}
      </div> : <div className="text-center py-7 px-4 space-y-2">
        <KeyRound size={26} className="text-violet-300 mx-auto mb-3" />
        <h2>{query ? "No matching logins" : !logins.length ? "Your vault is empty" : "No logins for this site"}</h2>
        {thisSite && logins.length ? <button className="text-action" onClick={() => setThisSite(false)}>Search all sites</button> :
          <p className="hint">{query ? "Try another site or username." : "Use New login to save a password or authenticator. Open an HTTPS site to use passkeys."}</p>}
      </div>}
  </main>;
}

function DisconnectedTab({ tabId, refreshOrigin }: { tabId: number; refreshOrigin: string }) {
  const [state, setState] = useState<"ready" | "busy" | "failed">("ready");
  async function reload() {
    setState("busy");
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (active?.id !== tabId || refreshableOrigin(active) !== refreshOrigin) throw new Error("Tab changed");
      await chrome.tabs.reload(tabId);
      // useCurrentTab checks the new document on navigation.
      setState("ready");
    } catch { setState("failed"); }
  }
  return <div className="surface space-y-2">
    <strong>Can’t connect to this tab</strong>
    <p className="hint">On an HTTPS sign-in page, allow Keyvault access to the site, then refresh. Unsaved changes on the page may be lost.</p>
    <Button variant="outline" size="sm" className="w-full" disabled={state === "busy"} onClick={reload}>
      <RefreshCw size={14} />{state === "busy" ? "Refreshing…" : "Refresh page"}
    </Button>
    {state === "failed" && <p role="alert">Couldn’t refresh this tab. Check the active page.</p>}
  </div>;
}
