import browser from "webextension-polyfill";
import { CREDS_BY_URL, PENDING_CREDS } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import { applyIconChange, type IconChange } from "./cloudItems";
import { loginSite } from "./credentialOrigin";
import { reveal } from "./localVault";
import {
  assertLoginRevision, flattenCredsByUrl, getCredsByUrl, isPasswordAdditionCred,
  type Cred, type CredsByUrl, type PasswordAdditionCred, type PasswordCred,
} from "./credentials";

// Re-read both sources under the same locks as the storage hooks. An edit,
// deletion or sync can arrive while the user is reviewing a passkey or OTP.
export function withCurrentLogins<T>(action: (
  logins: PasswordAdditionCred[], append: (next: PasswordCred, base?: PasswordAdditionCred, icon?: IconChange) => void
) => T, current?: () => boolean) {
  const queue = protectedStore<Cred[]>(PENDING_CREDS, []);
  return navigator.locks.request("keyvault:storage:local:" + CREDS_BY_URL, async () => {
    const stored = await browser.storage.local.get([CREDS_BY_URL]);
    const value = await reveal(CREDS_BY_URL, stored[CREDS_BY_URL]);
    const confirmed: CredsByUrl = typeof value === "string" ? JSON.parse(value) : (value ?? {}) as CredsByUrl;
    return queue.update(pending => {
      const latest = flattenCredsByUrl(getCredsByUrl([...Object.values(confirmed).flat(2), ...pending]));
      const byId = new Map(latest.map(row => [row.id, row]));
      return action(latest.filter(isPasswordAdditionCred), (next, base, icon) => {
        const current = byId.get(next.id);
        if (base) assertLoginRevision(current, base, next);
        else if (current) throw new Error("Login already exists");
        byId.set(next.id, next);
        pending.push(next);
        if (icon) {
          if (!isPasswordAdditionCred(next) || loginSite(next.url).key !== icon.group) throw new Error("Site mismatch");
          applyIconChange(pending, icon);
        }
      });
    }, current);
  });
}
