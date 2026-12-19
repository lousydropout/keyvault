import { mountPasskeyControl } from "./PasskeyControl.solid";
import { SettingsGroup } from "@/components/SettingsGroup";
import { Fingerprint } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { SolidScreen } from "@/components/SolidScreen";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";

type Props = { tabId: number; origin: string };

const modes = {
  automatic: "When the panel is open and unlocked, requests from the active HTTPS tab appear here.",
  manual: "Choose Vault → This site → Use passkeys on this tab before starting a request. Switching tabs or leaving This site disconnects it.",
  disabled: "Your browser handles passkeys. Saved passkeys stay in your vault.",
};
type Mode = keyof typeof modes;

function usePasskeyMode() {
  const [mode, save, loaded, error] = useBrowserStoreLocal<Mode>("passkeyMode", "automatic");
  // Don't attach while loading or if the profile contains an unknown setting.
  const valid = Object.hasOwn(modes, mode);
  return { mode: loaded && valid ? mode : undefined, save, error: error || !valid };
}

export function PasskeySettings() {
  const { mode, save, error } = usePasskeyMode();
  const [popup, savePopup, ready, popupError] = useBrowserStoreLocal("passkeyPopup", true);
  const automatic = mode === "automatic" && import.meta.env.MODE !== "firefox";
  const detail = error || popupError ? <span role="alert">Could not save or read this setting. Try again.</span>
    : !mode || !ready ? "Checking settings…"
    : automatic ? <span role="status">{popup ? "Panel + popup" : "Panel only"}</span>
    : mode === "disabled" ? "Disabled" : "Manual";
  return <SettingsGroup title="Passkeys" icon={Fingerprint} detail={detail}>
    <label className="field">Passkey prompts
      <select className="w-full rounded-lg border border-input bg-background p-2 h-10"
        value={mode ?? "disabled"} disabled={!mode && !error}
        onChange={event => void save(event.target.value as Mode)}>
        <option value="automatic">Automatic</option>
        <option value="manual">Manual</option>
        <option value="disabled">Disabled</option>
      </select>
    </label>
    {automatic && <>
      <div className="row">
        <label htmlFor="passkey-popup" className="cursor-pointer">Show passkey requests when the panel is closed</label>
        <Switch id="passkey-popup" checked={ready && popup} disabled={!ready}
          onCheckedChange={value => void savePopup(value)} />
      </div>
      {ready && !popupError && <p className="hint">{popup
        ? "The unlocked panel asks for approval first. With the panel closed, click the site’s passkey button to open a Keyvault popup."
        : "Keep the panel open and unlocked for Keyvault to prompt you. With the panel closed, your browser handles passkeys."}</p>}
    </>}
    {mode && !automatic && <p className="hint">{modes[mode]} {mode !== "disabled" && "You approve each request."}</p>}
  </SettingsGroup>;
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

export function ManualPasskeys(props: Props) {
  const { mode } = usePasskeyMode();
  return mode === "manual" ? <PasskeyControl {...props} automatic={false} /> : null;
}

function PasskeyControl(props: Props & { automatic: boolean }) {
  return <SolidScreen key={props.tabId + props.origin} mount={mountPasskeyControl} props={props}/>;
}
