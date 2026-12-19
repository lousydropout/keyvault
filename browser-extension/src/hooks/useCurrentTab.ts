import { useEffect, useState } from "react";
import { watchCurrentTab } from "@/utils/watchCurrentTab";
import type { ActiveSite } from "@/utils/activeSite";
import { credentialOrigin } from "@/utils/credentialOrigin";

export function useCurrentTab(reconnect = false): [ActiveSite | undefined, string | null] {
  const [tab, setTab] = useState<ActiveSite>();

  useEffect(() => watchCurrentTab(reconnect, setTab, () =>
    setTab(previous => reconnect ? undefined : previous && {})), [reconnect]);
  return [tab, credentialOrigin(tab?.origin)];
}
