import { useEffect, useState } from "react";
import type { LoginSummary } from "../utils/loginIndex";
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
