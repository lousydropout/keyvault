/** @jsxImportSource @solidjs/web */
import { mountSolid } from "./mountSolid";

export function PrivacyNotice() {
  return <div class="hint space-y-1">
    <p>Keyvault matches the active HTTPS site locally. You approve each login fill and passkey request. {import.meta.env.MODE !== "firefox" && "By default, supported passkey requests can open an approval window after you interact with a site. Turn this off in Settings → Passkeys. "}Sync shares encrypted records with the storage you select.</p>
    <a class="text-action underline" href="https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md"
      target="_blank" rel="noopener noreferrer">Privacy policy</a>
  </div>;
}

export const mountNotice = mountSolid(() => <PrivacyNotice />);
