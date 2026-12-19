import { createSelection } from "@/components/solidStore";
import { KEYPAIRS } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import type { KeypairCred } from "@/utils/credentials";
import type { View } from "@/components/header";

export type Navigate = (view: View) => void;

// Keep the private half out of subscriptions, component props and actor snapshots.
export function createPublicKey() {
  return createSelection(KEYPAIRS, [] as KeypairCred[], rows => rows.at(-1)?.publicKey);
}

export function readMessagePair(publicKey: string, active: () => boolean) {
  return protectedStore<KeypairCred[]>(KEYPAIRS, []).update(rows => {
    const pair = rows.at(-1);
    if (!active() || !pair || pair.publicKey !== publicKey) throw new Error("Message key changed");
    return pair;
  });
}
