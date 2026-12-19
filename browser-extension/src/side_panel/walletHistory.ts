import { wireText } from "../../../shared/wire";
import { createChainClient } from "@/config";
import { getChainConfig } from "@/constants/chains";
import { finalizedHistory } from "@/sync/finality";
import browser from "webextension-polyfill";
import { CREDS_BY_URL, ENCRYPTEDS, KEYPAIRS, PENDING_CREDS, PUBKEY, SECRET_SHARES, STEP } from "@/constants/hookVariables";
import { DASHBOARD } from "@/constants/steps";
import { cacheField } from "@/sync/browserSync";
import { categorizeEntries, decryptAndCategorizeEntries, getCredsByUrl, reconcileChainRead } from "@/utils/credentials";
import { parseEncryptedText, type Encrypted } from "@/utils/encryption";
import { protect, reveal, saveVaultData } from "@/utils/localVault";
import { readPending } from "@/utils/loginIndex";
import { decode } from "@/utils/watchStore";

type Input = {
  key: CryptoKey; wallet: string; chain: number; count: number; cached: Encrypted[]; automatic: boolean;
};

const lock = async (field: string, run: () => Promise<void>) => navigator.locks.request("keyvault:storage:local:" + field, run);

// Fetch outside storage locks. Reconcile with the live queue, including edits
// made while waiting for the network. Reopening cached rows never acknowledges
// a pending edit. Use the same lock order as withCurrentLogins.
export async function loadHistory(input: Input, active: () => boolean) {
  const { key, wallet, chain, count, cached, automatic } = input;
  // The cached prefix can be from a different network. Read the complete
  // range at one canonical block before merging or retiring local changes.
  const target = { wallet, chainId: chain, contract: getChainConfig(chain).address };
  const { entries } = await finalizedHistory(createChainClient(chain), target, cached.map(wireText), count);
  if (!entries || entries.length !== count) throw new Error("Chain count changed or is not finalized");
  const fresh = entries.slice(cached.length).map(parseEncryptedText);
  if (!active()) return;
  const result = await reconcileChainRead(key, cached, fresh);
  if (!active()) return;
  const confirmed = await protect(CREDS_BY_URL, JSON.stringify(getCredsByUrl(result.credentials)));
  await lock(CREDS_BY_URL, () => lock(PENDING_CREDS, async () => {
    if (!active()) return;
    const stored = await browser.storage.local.get([STEP, PUBKEY, ENCRYPTEDS, cacheField]);
    if (decode<number>(stored[STEP], 0) !== DASHBOARD || decode(stored[PUBKEY], "") !== wallet ||
      JSON.stringify(decode(stored[ENCRYPTEDS], [])) !== JSON.stringify(cached) ||
      !!decode(await reveal(cacheField, stored[cacheField]), null) !== automatic) return;
    const updates: Record<string, unknown> = { [CREDS_BY_URL]: confirmed };
    if (fresh.length) {
      updates[ENCRYPTEDS] = JSON.stringify([...cached, ...fresh]);
      if (!automatic) {
        const latest = await readPending();
        const remaining = result.reconcilePending(latest);
        if (!result.errors.length) {
          Object.assign(updates, await categoryUpdates(categorizeEntries(result.credentials, remaining)));
        }
        if (remaining.length !== latest.length) updates[PENDING_CREDS] = await protect(PENDING_CREDS, JSON.stringify(remaining));
      }
    }
    if (active()) await saveVaultData("local", updates);
  }));
  return result.errors;
}

export async function rebuildCategories(key: CryptoKey, history: Encrypted[], active: () => boolean) {
  const result = await decryptAndCategorizeEntries(key, history, await readPending());
  if (!active() || result.errors.length) return;
  const updates = await categoryUpdates(result);
  if (active()) await saveVaultData("local", updates);
}

async function categoryUpdates(result: ReturnType<typeof categorizeEntries>) {
  return {
    [KEYPAIRS]: await protect(KEYPAIRS, JSON.stringify(result.keypairs)),
    [SECRET_SHARES]: await protect(SECRET_SHARES, JSON.stringify(result.secretShares)),
  };
}
