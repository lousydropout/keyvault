import { useContext } from "react";
import { SiteIcons } from "@/hooks/useSiteIcons";
import { Detection } from "./pageMessages";
import type { Hex } from "viem";
import type { View } from "@/components/header";
import { SolidScreen } from "@/components/SolidScreen";
import { CRED_TO_BE_EDITED, NUM_ENTRIES, PUBKEY, VIEW } from "@/constants/hookVariables";
import { useBrowserStoreLocal, useStoreWriter } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { useLoginIndex } from "@/hooks/useLoginIndex";
import { getNumEntries } from "@/utils/getNumEntries";
import { openLogin } from "@/utils/loginIndex";
import { basePasswordCred } from "@/utils/credentials";
import { useChainInfo } from "./chain";
import { usePasskeyMode } from "@/hooks/usePasskeyMode";
import { mountVaultList } from "./credentials.solid";

export function Credentials({ github = false }: { github?: boolean }) {
  const { logins, error } = useLoginIndex();
  const [tab, origin] = useCurrentTab(true);
  const icons = useContext(SiteIcons);
  const { mode } = usePasskeyMode();
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const setNumEntries = useStoreWriter(NUM_ENTRIES, -1);
  const setView = useStoreWriter<View>(VIEW, "Current Page", false);
  const setEdit = useStoreWriter(CRED_TO_BE_EDITED, basePasswordCred, false);
  const { chainId } = useChainInfo();
  const key = `${tab?.id}:${origin}`;

  // Keep the sealed index subscribed across navigation. The keyed view owns
  // search, disclosure state and all actions bound to the previous document.
  return <>
    {import.meta.env.MODE !== "firefox" && origin && <Detection key={key} id={tab?.id} origin={origin}/>}
    <SolidScreen key={key} mount={mountVaultList} props={{
      tab, origin, logins, error, icons, manual: mode === "manual",
      add: () => setView("New Credential"),
      edit: async cred => {
        await setEdit(await openLogin(cred));
        await setView("Edit Credential");
      },
      refresh: github || !pubkey ? undefined : async () => {
        const count = await getNumEntries(pubkey as Hex, chainId);
        if (count === undefined) throw new Error();
        await setNumEntries(count);
      },
    }} />
  </>;
}
