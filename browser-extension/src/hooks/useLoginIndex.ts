import { useEffect, useState } from "react";
import { matchingNotes, type LoginSummary } from "../utils/loginIndex";
import { watchLoginIndex } from "../utils/watchLoginIndex";

export function useLoginIndex() {
  const [logins, setLogins] = useState<LoginSummary[]>();
  const [error, setError] = useState(false);
  useEffect(() => watchLoginIndex(rows => {
    setLogins(rows);
    setError(!rows);
  }), []);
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
