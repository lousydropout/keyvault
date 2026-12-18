import browser from "webextension-polyfill";
import { reveal } from "../utils/localVault";
import { journalField } from "./browserJournal";
import type { Scope } from "./protocol";

// Only restored entries without a known scope need access to browser storage.
export async function storedScope(): Promise<Scope> {
  const stored = await browser.storage.local.get([journalField]);
  const original = await reveal(journalField, stored[journalField]);
  if (!original) throw new Error("Restore the trusted sync vault and key epoch first");
  return JSON.parse(String(original)).scope;
}
