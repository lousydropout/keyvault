import browser from "webextension-polyfill";
import { CREDS_BY_URL, PENDING_CREDS } from "../constants/hookVariables";
import { buildIndex, type LoginSummary } from "../utils/loginIndex";
import { sessionId } from "../utils/localVault";

export function watchLoginIndex(notify: (rows?: LoginSummary[]) => void) {
  const session = sessionId();
  let revision = 0;
  function refresh() {
    const next = ++revision;
    const current = () => session === sessionId() && next === revision;
    void buildIndex(current).then(rows => {
      if (current()) notify(rows);
    }).catch(() => {
      if (current()) notify(undefined);
    });
  }
  function changed(changes: Record<string, unknown>, area: string) {
    if (area === "local" && (CREDS_BY_URL in changes || PENDING_CREDS in changes)) refresh();
  }
  browser.storage.onChanged.addListener(changed);
  refresh();
  return () => { revision++; browser.storage.onChanged.removeListener(changed); };
}
