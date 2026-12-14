import { createChainClient } from "../config";
import { getChainConfig } from "../constants/chains";
import { PENDING_CREDS } from "../constants/hookVariables";
import { decryptEntries, type Cred } from "../utils/credentials";
import type { Encrypted } from "../utils/encryption";
import { exchange, projection, resolveConflict, type Conflict } from "./automatic";
import { browserJournal, protectedStore } from "./browserJournal";
import { finalizedHistory } from "./finality";
import { httpCache } from "./httpCache";
import { SyncProtocol } from "./protocol";
import type { openVaultKeys } from "./vaultKeys";

export type Keys = Awaited<ReturnType<typeof openVaultKeys>>;
export type Connection = { endpoint: string; wallet: string; vault: string };
export const cacheField = "automaticCacheV1";
export function policyFor(keys: Keys) {
  return { ...keys.scope, tenant: "personal", publicKey: keys.signing.publicKey, revision: 1, publicRead: false };
}

export async function syncBrowser(keys: Keys, connection: Connection, wallet: string,
  chainId: number | null, history: Encrypted[], active: () => boolean,
  choice?: { conflict: Conflict; index: number }) {
  return navigator.locks.request("keyvault:automatic", async () => {
    function check() {
      if (!active() || wallet.toLowerCase() !== connection.wallet || keys.scope.vault !== connection.vault)
        throw new Error("Inactive cache connection");
    }
    check();
    const protocol = new SyncProtocol(keys.scope, keys.key, browserJournal(keys.scope));
    const signer = { publicKey: keys.signing.publicKey, async sign(text: string) {
      check();
      const signature = await keys.signing.sign(text);
      check();
      return signature;
    } };
    const cache = httpCache(connection.endpoint, policyFor(keys), signer);
    await protocol.bindMirror(JSON.stringify([connection.endpoint, connection.wallet, "personal"]));
    const store = protectedStore<Cred[]>(PENDING_CREDS, []);
    const local = await store.update(current => current);
    const chain = await decryptEntries(keys.key, history);
    if (choice) await resolveConflict(protocol, choice.conflict, choice.index);
    check();
    const { offline } = await exchange(protocol, cache, signer, local, chain.credentials);
    check();
    let count: number | undefined;
    let verified = false;
    if (chainId) {
      const target = { chainId, contract: getChainConfig(chainId).address, wallet: connection.wallet };
      try {
        const result = await finalizedHistory(createChainClient(chainId), target,
          history.map(row => row.wire ?? row.iv + row.ciphertext));
        count = result.count;
        if (result.entries) {
          check();
          await protocol.observeChain(target, result.entries);
          verified = true;
        }
      } catch { /* An unavailable RPC cannot acknowledge new revisions. */ }
    }
    check();
    const { merge, conflicts } = await projection(protocol);
    await store.update(current => {
      check();
      const updated = merge(current);
      current.splice(0, current.length, ...updated);
    });
    return { offline, conflicts, count, verified };
  });
}
