import { useState } from "react";
import { Image } from "lucide-react";
import { useOperation } from "@/hooks/useOperation";
import { useIconMode, type IconMode } from "@/hooks/useSiteIcons";
import { Switch } from "@/components/ui/switch";
import { SettingsGroup } from "@/components/SettingsGroup";
import { permission, supported } from "./iconAccess";

export function SiteIconSettings() {
  const [mode, write, ready, failure] = useIconMode();
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const show = mode !== "hidden";
  const auto = mode === "automatic";

  async function change(next: IconMode) {
    if (!begin()) return;
    setError("");
    try {
      if (next === "automatic" && !await chrome.permissions.request(permission)) {
        setError("Favicon access was denied. You can still upload a PNG in Edit login.");
        return;
      }
      await write(next);
      if (supported && next !== "automatic" && await chrome.permissions.contains(permission))
        await chrome.permissions.remove(permission);
    } catch {
      setError("Check the extension’s permissions and try again.");
    } finally { done(); }
  }

  return <SettingsGroup title="Site icons" icon={Image}
    detail={!ready ? "Loading…" : !show ? "Initials only" : auto ? "Save favicons on creation" : "Saved icons only"}>
    <label className="row">Show site icons
      <Switch aria-label="Show site icons" disabled={busy || !ready} checked={show}
        onCheckedChange={enabled => change(enabled ? "manual" : "hidden")} />
    </label>
    <p className="hint">Turning this off shows initials and stops automatic capture in this browser. Saved icons stay in the vault.</p>
    {supported && <>
      <label className="row">Auto-save favicons for new logins
        <Switch aria-label="Auto-save favicons for new logins" disabled={busy || !ready || !show} checked={auto}
          onCheckedChange={enabled => change(enabled ? "automatic" : "manual")} />
      </label>
      <p className="hint">When you save a new login for the active HTTPS site, Keyvault can copy its icon from the browser’s cache. Existing logins and imports are skipped. Use Edit login to choose an icon yourself.</p>
    </>}
    {(error || failure) && <p role="alert">{error || "Couldn’t read site icon settings."}</p>}
  </SettingsGroup>;
}
