import { createChainClient } from "../config";
import { getChainConfig } from "../constants/chains";
import { protectedStore } from "./browserJournal";
import { publishFrozen, type Publication, type Outbox } from "./publication";
import type { SyncProtocol } from "./protocol";

export async function publishToBrowser(request: Publication, protocol?: SyncProtocol) {
  const store = protectedStore<Outbox>("publicationV1", {});
  return navigator.locks.request("keyvault:publish", { ifAvailable: true }, async lock => {
    if (!lock) throw new Error("Another publication is in progress");
    const config = getChainConfig(request.chainId);
    if (config.address.toLowerCase() !== request.contract.toLowerCase())
      throw new Error("Contract configuration changed");
    const origin = new URL(config.dappUrl).origin;
    async function activeTab() {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || new URL(tab.url).origin !== origin)
        throw new Error("Open the configured Keyvault website in the active tab first.");
      return tab.id;
    }
    if (!request.hash) {
      const tab = await activeTab();
      const result = await chrome.tabs.sendMessage(tab, {
        type: "FROM_EXTENSION", origin, action: "publicationProbe", data: { publicationId: crypto.randomUUID() },
      }, { frameId: 0 });
      if (!result?.ready) throw new Error("Refresh the Keyvault website to load publication recovery.");
    }
    await publishFrozen(store, createChainClient(request.chainId), async data => {
      const id = await activeTab();
      const result = await chrome.tabs.sendMessage(id, { type: "FROM_EXTENSION", origin, data }, { frameId: 0 });
      return result?.hash;
    }, request, protocol);
  });
}
