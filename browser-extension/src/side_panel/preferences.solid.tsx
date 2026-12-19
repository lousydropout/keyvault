/** @jsxImportSource @solidjs/web */
import { createSignal } from "solid-js";
import { createOperation } from "@/components/solidActor";
import { SettingsGroup, Switch } from "@/components/SettingsGroup.solid";
import { mountSolid } from "@/components/mountSolid";
import { modes, type Mode } from "@/hooks/usePasskeyMode";
import type { IconMode } from "@/hooks/useSiteIcons";
import { permission, supported } from "./iconAccess";

type PasskeyProps = {
  mode?: Mode; popup: boolean; ready: boolean; error: boolean;
  save: (mode: Mode) => Promise<void>; savePopup: (enabled: boolean) => Promise<void>;
};

function PasskeySettings(props: PasskeyProps) {
  const automatic = () => props.mode === "automatic" && import.meta.env.MODE !== "firefox";
  const detail = () => props.error ? <span role="alert">Could not save or read this setting. Try again.</span>
    : !props.mode || !props.ready ? "Checking settings…"
    : automatic() ? <span role="status">{props.popup ? "Panel + popup" : "Panel only"}</span>
    : props.mode === "disabled" ? "Disabled" : "Manual";
  return <SettingsGroup title="Passkeys" icon="fingerprint" detail={detail()}>
    <label class="field">Passkey prompts
      <select class="w-full rounded-lg border border-input bg-background p-2 h-10"
        value={props.mode ?? "disabled"} disabled={!props.mode && !props.error}
        onChange={event => void props.save(event.currentTarget.value as Mode)}>
        <option value="automatic">Automatic</option>
        <option value="manual">Manual</option>
        <option value="disabled">Disabled</option>
      </select>
    </label>
    {automatic() && <>
      <div class="row">
        <label for="passkey-popup" class="cursor-pointer">Show passkey requests when the panel is closed</label>
        <Switch label="Show passkey requests when the panel is closed" id="passkey-popup" checked={props.ready && props.popup} disabled={!props.ready}
          onChange={value => void props.savePopup(value)} />
      </div>
      {props.ready && !props.error && <p class="hint">{props.popup
        ? "The unlocked panel asks for approval first. With the panel closed, click the site’s passkey button to open a Keyvault popup."
        : "Keep the panel open and unlocked for Keyvault to prompt you. With the panel closed, your browser handles passkeys."}</p>}
    </>}
    {props.mode && !automatic() && <p class="hint">{modes[props.mode!]} {props.mode !== "disabled" && "You approve each request."}</p>}
  </SettingsGroup>;
}

type IconProps = {
  mode: IconMode; ready: boolean; failure: boolean; write: (mode: IconMode) => Promise<void>;
};

function SiteIconSettings(props: IconProps) {
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const show = () => props.mode !== "hidden";
  const auto = () => props.mode === "automatic";

  async function change(next: IconMode) {
    if (!begin()) return;
    setError("");
    try {
      if (next === "automatic" && !await chrome.permissions.request(permission)) {
        setError("Favicon access was denied. You can still upload a PNG in Edit login.");
        return;
      }
      await props.write(next);
      if (supported && next !== "automatic" && await chrome.permissions.contains(permission))
        await chrome.permissions.remove(permission);
    } catch {
      setError("Check the extension’s permissions and try again.");
    } finally { done(); }
  }

  return <SettingsGroup title="Site icons" icon="image"
    detail={!props.ready ? "Loading…" : !show() ? "Initials only" : auto() ? "Save favicons on creation" : "Saved icons only"}>
    <label class="row">Show site icons
      <Switch label="Show site icons" disabled={busy() || !props.ready} checked={show()}
        onChange={enabled => change(enabled ? "manual" : "hidden")} />
    </label>
    <p class="hint">Turning this off shows initials and stops automatic capture in this browser. Saved icons stay in the vault.</p>
    {supported && <>
      <label class="row">Auto-save favicons for new logins
        <Switch label="Auto-save favicons for new logins" disabled={busy() || !props.ready || !show()} checked={auto()}
          onChange={enabled => change(enabled ? "automatic" : "manual")} />
      </label>
      <p class="hint">When you save a new login for the active HTTPS site, Keyvault can copy its icon from the browser’s cache. Existing logins and imports are skipped. Use Edit login to choose an icon yourself.</p>
    </>}
    {(error() || props.failure) && <p role="alert">{error() || "Couldn’t read site icon settings."}</p>}
  </SettingsGroup>;
}

export const mountPasskeySettings = mountSolid<PasskeyProps>(props => <PasskeySettings {...props()} />);
export const mountIconSettings = mountSolid<IconProps>(props => <SiteIconSettings {...props()} />);
