import { useEffect, useState } from "react";
import { activeSite, type ActiveSite } from "@/utils/activeSite";
import { credentialOrigin } from "@/utils/credentialOrigin";

export function useCurrentTab(reconnect = false): [ActiveSite | undefined, string | null] {
  const [tab, setTab] = useState<ActiveSite>();

  useEffect(() => {
    let revision = 0;
    let currentId: number | undefined;
    let timer: number | undefined;
    function checking() {
      // Clear the previous site immediately. Keep mounted login forms alive
      // across navigation, but let the vault wait for a stable tab ID.
      setTab(previous => reconnect ? undefined : previous && {});
    }
    function refresh(retried = false) {
      window.clearTimeout(timer);
      const request = ++revision;
      void activeSite(reconnect).catch((): ActiveSite => ({})).then(site => {
        if (request !== revision) return;
        currentId = site.id;
        // Activation can beat document_start. Retry once, also covering
        // pages that keep loading subresources long after the form appears.
        if (!site.origin && !retried) {
          checking();
          timer = window.setTimeout(() => refresh(true), 350);
          return;
        }
        setTab(site);
      });
    }
    function activated() {
      currentId = undefined;
      checking();
      refresh();
    }
    function updated(id: number, change: chrome.tabs.TabChangeInfo, info: chrome.tabs.Tab) {
      if (!info.active || (currentId !== undefined && id !== currentId)) return;
      if (change.status === "loading") {
        ++revision;
        window.clearTimeout(timer);
        checking();
        timer = window.setTimeout(refresh, 250);
      } else if (change.status === "complete" || change.url) refresh();
    }
    refresh();
    chrome.tabs.onActivated.addListener(activated);
    chrome.tabs.onUpdated.addListener(updated);
    return () => {
      ++revision;
      window.clearTimeout(timer);
      chrome.tabs.onActivated.removeListener(activated);
      chrome.tabs.onUpdated.removeListener(updated);
    };
  }, [reconnect]);

  return [tab, credentialOrigin(tab?.origin)];
}
