import { usePasskeyMode } from "@/hooks/usePasskeyMode";
import { mountPasskeySettings } from "./preferences.solid";
import { mountPasskeyControl } from "./PasskeyControl.solid";
import { SolidScreen } from "@/components/SolidScreen";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";

type Props = { tabId: number; origin: string };

export function PasskeySettings() {
  const { mode, save, error } = usePasskeyMode();
  const [popup, savePopup, ready, popupError] = useBrowserStoreLocal("passkeyPopup", true);
  return <SolidScreen mount={mountPasskeySettings} props={{ mode, save, popup, savePopup, ready, error: !!error || !!popupError }} />;
}

// Mounted only in an unlocked dashboard. The connection survives navigation
// inside Keyvault, but a new tab or document always gets a fresh session.
export function AutomaticPasskeys() {
  const { mode } = usePasskeyMode();
  return mode === "automatic" ? <ActiveTabPasskeys /> : null;
}

function ActiveTabPasskeys() {
  const [tab, origin] = useCurrentTab();
  return origin && tab?.id !== undefined
    ? <PasskeyControl key={tab.id + origin} tabId={tab.id} origin={origin} automatic /> : null;
}

function PasskeyControl(props: Props & { automatic: boolean }) {
  return <SolidScreen key={props.tabId + props.origin} mount={mountPasskeyControl} props={props}/>;
}
