import { useBrowserStoreLocal } from "./useBrowserStore";

export const modes = {
  automatic: "When the panel is open and unlocked, requests from the active HTTPS tab appear here.",
  manual: "Choose Vault → This site → Use passkeys on this tab before starting a request. Switching tabs or leaving This site disconnects it.",
  disabled: "Your browser handles passkeys. Saved passkeys stay in your vault.",
};
export type Mode = keyof typeof modes;

export function usePasskeyMode() {
  const [mode, save, loaded, error] = useBrowserStoreLocal<Mode>("passkeyMode", "automatic");
  // Don't attach while loading or if the profile contains an unknown setting.
  const valid = Object.hasOwn(modes, mode);
  return { mode: loaded && valid ? mode : undefined, save, error: error || !valid };
}
