import { useEffect, useState } from "react";
import { activeSite, type ActiveSite } from "@/utils/activeSite";
import { credentialOrigin } from "@/utils/credentialOrigin";

export function useCurrentTab(): [ActiveSite | undefined, string | null] {
  const [tab, setTab] = useState<ActiveSite>();

  useEffect(() => {
    let revision = 0;
    let currentId: number | undefined;
    function refresh() {
      const request = ++revision;
      void activeSite().catch((): ActiveSite => ({})).then(site => {
        if (request !== revision) return;
        currentId = site.id;
        setTab(site);
      });
    }
    function activated() {
      currentId = undefined;
      setTab(previous => previous && {});
      refresh();
    }
    function updated(id: number, change: chrome.tabs.TabChangeInfo, info: chrome.tabs.Tab) {
      if (!info.active || (currentId !== undefined && id !== currentId)) return;
      if (change.status === "loading") {
        ++revision;
        setTab(previous => previous && {});
      } else if (change.status === "complete" || change.url) refresh();
    }
    refresh();
    chrome.tabs.onActivated.addListener(activated);
    chrome.tabs.onUpdated.addListener(updated);
    return () => {
      ++revision;
      chrome.tabs.onActivated.removeListener(activated);
      chrome.tabs.onUpdated.removeListener(updated);
    };
  }, []);

  return [tab, credentialOrigin(tab?.origin)];
}
