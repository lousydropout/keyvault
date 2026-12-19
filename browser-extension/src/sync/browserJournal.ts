import browser from "webextension-polyfill";
import { protect, reveal, saveVaultData, sessionId } from "../utils/localVault";
import { emptyJournal, type Scope, type Store } from "./protocol";

export const journalField = "syncJournalV1";

// One vault per browser profile. The local vault encrypts the journal again
// because it also contains private routing information and transaction state.
export function browserJournal(scope: Scope): Store {
  return protectedStore(journalField, emptyJournal(scope));
}

export function protectedStore<State>(field: string, initial: State) {
  const session = sessionId();
  function assertActive() {
    if (session !== sessionId()) throw new Error("Vault session ended");
  }
  return {
    async update<T>(change: (journal: State) => T, current?: () => boolean) {
      return navigator.locks.request("keyvault:storage:local:" + field, async () => {
        assertActive();
        const stored = await browser.storage.local.get([field]);
        const original = await reveal(field, stored[field]);
        const journal: State = original === undefined
          ? structuredClone(initial) : JSON.parse(String(original));
        const result = change(journal);
        const next = JSON.stringify(journal);
        assertActive();
        if (original !== next) {
          const box = await protect(field, next);
          assertActive();
          await saveVaultData("local", { [field]: box }, current);
        }
        assertActive();
        return result;
      });
    },
  };
}
