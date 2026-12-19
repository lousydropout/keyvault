import { useContext } from "react";
import { SolidScreen } from "@/components/SolidScreen";
import type { View } from "@/components/header";
import { CRED_TO_BE_EDITED, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useStoreWriter } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { basePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { SiteIcons } from "@/hooks/useSiteIcons";
import { mountLoginForm, type EditorProps } from "./loginForm.solid";

function LoginForm(props: Omit<EditorProps, "icons" | "close">) {
  const icons = useContext(SiteIcons);
  const setView = useStoreWriter<View>(VIEW, "Current Page", false);
  return <SolidScreen mount={mountLoginForm} props={{ ...props, icons, close: () => setView("Current Page") }} />;
}

export function AddCred() {
  const [tab, origin] = useCurrentTab();
  return tab ? <LoginForm tabId={tab.id} defaultUrl={origin ?? ""} /> : <p className="page">Loading site…</p>;
}

export function EditCred() {
  const [tab, origin] = useCurrentTab();
  const [cred, , loaded, error] = useBrowserStore<PasswordAdditionCred>(CRED_TO_BE_EDITED, basePasswordCred);
  if (error || (loaded && cred.id === -1)) return <p role="alert" className="page">Open this login again from Vault.</p>;
  return loaded ? <LoginForm tabId={tab?.id} key={cred.id} original={cred} defaultUrl={origin ?? ""} /> : <p className="page">Loading login…</p>;
}
