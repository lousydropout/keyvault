import { useEffect, useState } from "react";
import browser from "webextension-polyfill";
import { CREDS_BY_URL, PENDING_CREDS } from "../constants/hookVariables";
import { buildIndex, matchingNotes, type LoginSummary } from "../utils/loginIndex";
import { sessionId } from "../utils/localVault";

export function useLoginIndex() {
  const [logins, setLogins] = useState<LoginSummary[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const session = sessionId();
    let revision = 0;
    function refresh() {
      const next = ++revision;
      const current = () => session === sessionId() && next === revision;
      void buildIndex(current).then(rows => {
        if (current()) { setLogins(rows); setError(false); }
      }).catch(() => {
        if (current()) { setLogins(undefined); setError(true); }
      });
    }
    function changed(changes: Record<string, unknown>, area: string) {
      if (area === "local" && (CREDS_BY_URL in changes || PENDING_CREDS in changes)) refresh();
    }
    browser.storage.onChanged.addListener(changed);
    refresh();
    return () => { revision++; browser.storage.onChanged.removeListener(changed); };
  }, []);
  return { logins, error };
}

export function useNoteMatches(logins: LoginSummary[] | undefined, query: string) {
  const [matches, setMatches] = useState<{ logins: LoginSummary[]; query: string; ids: Set<number> }>();
  useEffect(() => {
    setMatches(undefined);
    if (!logins || !query) return;
    let active = true;
    const timer = setTimeout(() => {
      void matchingNotes(logins, query, () => active).then(ids => {
        if (active) setMatches({ logins, query, ids });
      }).catch(() => { if (active) setMatches(undefined); });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [logins, query]);
  return matches && matches.query === query && matches.logins === logins ? matches.ids : undefined;
}
