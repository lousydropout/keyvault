import { KeyRound, Plus, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Hex } from "viem";
import { View } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NUM_ENTRIES, PUBKEY, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { loginMatch } from "@/utils/credentialOrigin";
import { useLoginIndex, useNoteMatches } from "@/hooks/useLoginIndex";
import { getNumEntries } from "@/utils/getNumEntries";
import { useChainInfo } from "./chain";
import { CredentialCard } from "./credentialCard";
import { ManualPasskeys } from "./passkeys";

export const Credentials = ({github = false}: {github?: boolean}) => {
  const { logins: entries, error: loadError } = useLoginIndex();
  const logins = entries ?? [];
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [, setNumEntries] = useBrowserStoreLocal<number>(NUM_ENTRIES, -1);
  const [view, setView] = useBrowserStore<View>(VIEW, github ? "All Credentials" : "Current Page");
  const { chainId } = useChainInfo();
  const [tab, origin, retry] = useCurrentTab(true);
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState("");
  const [scope, setScope] = useState<"all" | "site">();
  const { site, all } = useMemo(() => {
    const exact: typeof logins = [], related: typeof logins = [], other: typeof logins = [];
    for (const login of entries ?? []) {
      const match = loginMatch(login.url, origin, login.linkedSites);
      if (match === "exact") exact.push(login);
      else if (match === "host" && login.hasPassword) related.push(login);
      else other.push(login);
    }
    const site = [...exact, ...related];
    return { site, all: [...site, ...other] };
  }, [entries, origin]);
  useEffect(() => {
    if (origin) window.scrollTo(0, 0);
  }, [tab?.id, origin]);
  const query = search.trim().toLowerCase();
  const notes = useNoteMatches(entries, query);
  const thisSite = !!origin && (scope ? scope === "site" : view !== "All Credentials");
  const matches = (thisSite ? site : all).filter(login =>
    notes?.has(login.id) || [login.url, login.username, ...(login.linkedSites ?? [])].some(text => text?.toLowerCase().includes(query)));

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
    <div className="relative">
      <Search size={17} className="absolute top-3 left-3 text-muted-foreground" />
      <Input aria-label="Search credentials" value={search} onChange={event => setSearch(event.target.value)}
        className="px-9" placeholder="Search sites, usernames or notes" />
      {search && <button className="icon-button absolute top-1 right-1" aria-label="Clear search"
        onClick={() => setSearch("")}><X size={16} /></button>}
    </div>
    <div className="row">
      <div className="segments" role="group" aria-label="Filter credentials">
        <button aria-pressed={!thisSite} onClick={() => setScope("all")}>All ({logins.length})</button>
        <button aria-pressed={thisSite} onClick={() => setScope("site")} disabled={!origin}
          title={origin ?? "Open an HTTPS page to match logins and use passkeys"}>This site ({site.length})</button>
      </div>
      {!github && pubkey && <button className="icon-button" onClick={refreshVault} disabled={refresh === "Checking chain…"}
        title="Refresh from chain" aria-label="Refresh from chain"><RefreshCw size={16} /></button>}
    </div>
    {origin && site.length > 0 && !query && <p className="hint">
      Logins for <bdi className="font-medium text-foreground">{new URL(origin).host}</bdi>
    </p>}
    {tab?.id !== undefined && !origin && logins.length > 0 && <div className="surface space-y-2">
      <div className="row">
        <strong>Can’t connect to this tab</strong>
        <button className="text-action inline-flex items-center gap-1 shrink-0" onClick={retry}>
          <RefreshCw size={14} />Retry
        </button>
      </div>
      <p className="hint">On an HTTPS sign-in page, open Keyvault from the toolbar. If needed, allow site access for this page and refresh it.</p>
    </div>}
    {refresh && <p role="status" className="hint">{refresh}</p>}
    {thisSite && tab?.id !== undefined && <ManualPasskeys key={tab.id + origin} tabId={tab.id} origin={origin} />}
    {loadError ? <p role="alert">Could not read saved logins. Reopen the vault to retry.</p> :
      !entries ? <p role="status">Loading logins…</p> :
      matches.length ? <div className="space-y-2" key={origin ? `${tab?.id}:${origin}` : "unmatched"}>
        {matches.map(cred => <CredentialCard key={cred.id} cred={cred} tab={tab} />)}
      </div> : <div className="text-center py-7 px-4 space-y-2">
        <KeyRound size={26} className="text-violet-300 mx-auto mb-3" />
        <h2>{query ? "No matching logins" : thisSite ? "No logins for this site" : "Your vault is empty"}</h2>
        {thisSite && logins.length ? <button className="text-action" onClick={() => setScope("all")}>Search all logins</button> :
          <p className="hint">{query ? "Try another site or username." : "Use New login to save a password or authenticator. Open an HTTPS site to use passkeys."}</p>}
      </div>}
  </main>;
};
