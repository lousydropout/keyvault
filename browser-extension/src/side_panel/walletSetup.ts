import browser from "webextension-polyfill";
import { DEFAULT_CHAIN_ID } from "@/constants/chains";
import { CREDENTIALS, ENCRYPTEDS, MODIFIED, NUM_ENTRIES, PUBKEY, STEP } from "@/constants/hookVariables";
import { DASHBOARD, SETUP_ENCRYPTION_KEY, WELCOME } from "@/constants/steps";
import type { VaultBackup } from "@/sync/vaultKeys";
import { protect, reveal, saveVaultData } from "@/utils/localVault";
import type { SourceChainInfo } from "@/utils/sourceChainUtils";
import { decode } from "@/utils/watchStore";

type Action =
  | { type: "address"; value: string }
  | { type: "confirm" }
  | { type: "back" }
  | { type: "generate"; backup: VaultBackup }
  | { type: "finish"; expected: VaultBackup | null; backup?: VaultBackup; source: SourceChainInfo | null; enabled: number[] };

export class SetupChanged extends Error {}

// Serialize with key writers in other panels. Commit the key, chain selection
// and dashboard step together so a failed import cannot switch networks.
export function updateSetup(wallet: string, action: Action, active: () => boolean) {
  return navigator.locks.request("keyvault:storage:local:jwk", async () => {
    const current = await browser.storage.local.get([STEP, PUBKEY, "jwk", "chainId"]);
    const welcome = action.type === "address" || action.type === "confirm";
    if (!active() || decode(current[STEP], WELCOME) !== (welcome ? WELCOME : SETUP_ENCRYPTION_KEY)
      || decode(current[PUBKEY], "") !== wallet) throw new SetupChanged();
    if (action.type === "generate" || action.type === "finish") {
      const saved = decode<VaultBackup | null>(await reveal("jwk", current.jwk), null);
      const expected = action.type === "generate" ? null : action.expected;
      if (JSON.stringify(saved) !== JSON.stringify(expected)) throw new SetupChanged();
    }
    const changes: Record<string, unknown> = {};
    switch (action.type) {
      case "address":
        changes[PUBKEY] = JSON.stringify(action.value);
        break;
      case "confirm":
        changes[STEP] = JSON.stringify(SETUP_ENCRYPTION_KEY);
        break;
      case "back":
        changes[PUBKEY] = JSON.stringify("");
        changes[STEP] = JSON.stringify(WELCOME);
        break;
      case "generate":
        changes.jwk = await protect("jwk", JSON.stringify(action.backup));
        break;
      case "finish": {
        if (action.backup) changes.jwk = await protect("jwk", JSON.stringify(action.backup));
        else if (!action.expected) throw new Error("Missing key");
        const { source, enabled } = action;
        if (source) {
          changes.enabledChainIds = JSON.stringify(enabled);
          changes[NUM_ENTRIES] = JSON.stringify(action.backup ? source.numEntries : 0);
          changes.chainId = JSON.stringify(source.chainId);
          if (decode(current.chainId, DEFAULT_CHAIN_ID) !== source.chainId) {
            changes[CREDENTIALS] = await protect(CREDENTIALS, "[]");
            changes[ENCRYPTEDS] = "[]";
            changes[MODIFIED] = "true";
          }
        }
        changes[STEP] = JSON.stringify(DASHBOARD);
        break;
      }
    }
    if (active()) await saveVaultData("local", changes);
  });
}
