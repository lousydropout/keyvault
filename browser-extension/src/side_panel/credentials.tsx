import { KeyRound, Plus, RefreshCw, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Hex } from "viem";
import { View } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CREDS_BY_URL, NUM_ENTRIES, PENDING_CREDS, PUBKEY, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { credentialOrigin } from "@/utils/credentialOrigin";
import {
  Cred, CredsByUrl, flattenCredsByUrl, getCredsByUrl, isPasswordAdditionCred, mergeCredsByUrl,
} from "@/utils/credentials";
import { getNumEntries } from "@/utils/getNumEntries";
import { useChain } from "./chain";
import { CredentialCard } from "./credentialCard";
import { PasskeyControl } from "./passkeys";

export const Credentials = ({github = false}: {github?: boolean}) => {
  const [confirmed, , loaded, loadError] = useBrowserStoreLocal<CredsByUrl>(CREDS_BY_URL, {});
  const [pending, , pendingLoaded, pendingError] = useBrowserStoreLocal<Cred[]>(PENDING_CREDS, []);
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [, setNumEntries] = useBrowserStoreLocal<number>(NUM_ENTRIES, -1);
  const [view, setView] = useBrowserStore<View>(VIEW, github ? "All Credentials" : "Current Page");
  const { chainId } = useChain();
  const [tab, origin] = useCurrentTab();
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState("");
  const [scope, setScope] = useState<"all" | "site">();
  const merged = useMemo(() => mergeCredsByUrl(confirmed, getCredsByUrl(pending)), [confirmed, pending]);
  const logins = useMemo(() => flattenCredsByUrl(merged).filter(isPasswordAdditionCred)
    .sort((a, b) => a.url.localeCompare(b.url) || a.username.localeCompare(b.username)), [merged]);
  const site = logins.filter(login => origin && credentialOrigin(login.url) === origin);
  const query = search.trim().toLowerCase();
  const thisSite = !!origin && (scope ? scope === "site" : view !== "All Credentials");
  const matches = (thisSite ? site : logins).filter(login =>
    [login.url, login.username, login.description].some(text => text?.toLowerCase().includes(query)));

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
    {refresh && <p role="status" className="hint">{refresh}</p>}
    {thisSite && tab?.id !== undefined && <PasskeyControl key={tab.id + origin} tabId={tab.id} origin={origin} credsUrl={merged} />}
    {loadError || pendingError ? <p role="alert">Could not read saved logins. Reopen the vault to retry.</p> :
      !loaded || !pendingLoaded ? <p role="status">Loading logins…</p> :
      matches.length ? <div className="space-y-3">
        {matches.map(cred => <CredentialCard key={cred.id} cred={cred} tab={tab} />)}
      </div> : <div className="text-center py-7 px-4 space-y-2">
        <KeyRound size={26} className="text-violet-300 mx-auto mb-3" />
        <h2>{query ? "No matching logins" : thisSite ? "No logins for this site" : "Your vault is empty"}</h2>
        {thisSite && logins.length ? <button className="text-action" onClick={() => setScope("all")}>Search all logins</button> :
          <p className="hint">{query ? "Try another site or username." : "Use New login to save a password or authenticator. Open an HTTPS site to use passkeys."}</p>}
      </div>}
  </main>;
};
