export function PrivacyNotice() {
  return <div className="hint space-y-1">
    <p>Keyvault matches the active HTTPS site locally. While open and unlocked, Keyvault prompts for passkeys by default. You approve each login fill and passkey request. Sync shares encrypted records with the storage you select.</p>
    <a className="text-action underline" href="https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md"
      target="_blank" rel="noopener noreferrer">Privacy policy</a>
  </div>;
}
