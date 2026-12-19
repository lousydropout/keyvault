import { useBrowserStoreLocal } from "./useBrowserStore";

import { modes, type Mode } from "../side_panel/passkeyModes";
export { modes, type Mode };

export function usePasskeyMode() {
  const [mode, save, loaded, error] = useBrowserStoreLocal<Mode>("passkeyMode", "automatic");
  // Don't attach while loading or if the profile contains an unknown setting.
  const valid = Object.hasOwn(modes, mode);
  return { mode: loaded && valid ? mode : undefined, save, error: error || !valid };
}
