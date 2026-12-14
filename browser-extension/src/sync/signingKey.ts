import { generateSigningKey, signer } from "../../../shared/signing";
import { sessionId } from "../utils/localVault";
import { protectedStore } from "./browserJournal";

type Material = Awaited<ReturnType<typeof generateSigningKey>>;
type Keys = { owner?: Material; device?: Material };

// Only the designated owner profile should create an owner key. Pairing
// transfers public keys and signed policies, never the private device key.
export async function vaultSigner(vault: string, role: keyof Keys) {
  const session = sessionId();
  const store = protectedStore<{ vault: string; keys: Keys }>("syncSigningV1", { vault, keys: {} });
  function read(state: { vault: string; keys: Keys }) {
    if (vault !== state.vault) throw new Error("Wrong signing vault");
    return state.keys[role];
  }
  let material = await store.update(read);
  if (!material) {
    const candidate = await generateSigningKey();
    material = await store.update(state => read(state) ?? (state.keys[role] = candidate));
  }
  return signer(material, () => sessionId() === session);
}
