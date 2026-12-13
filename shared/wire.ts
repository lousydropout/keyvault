// Transport validation only. The extension authenticates the encrypted binding.
export type WireEntry = { iv: string; ciphertext: string; wire?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function parseEnvelope(wire: string) {
  if (typeof wire !== "string") throw new Error("Invalid envelope");
  const [binding, iv, ciphertext] = JSON.parse(wire);
  const [tag, version, vault, epoch, item, id, parents] = JSON.parse(binding);
  if (tag !== "keyvault-sync" || version !== 1 || !Number.isSafeInteger(epoch) || epoch < 1 ||
    !Array.isArray(parents) || ![vault, item, id, ...parents].every(x => typeof x === "string" && uuid.test(x)) ||
    new Set(parents).size !== parents.length || parents.includes(id) ||
    typeof iv !== "string" || !/^[a-zA-Z0-9+/]{16}$/.test(iv) ||
    typeof ciphertext !== "string" || !/^[a-zA-Z0-9+/]+={0,2}$/.test(ciphertext) ||
    binding !== JSON.stringify([tag, version, vault, epoch, item, id, parents]) ||
    wire !== JSON.stringify([binding, iv, ciphertext])) throw new Error("Invalid versioned entry");
  return { version: 1 as const, vault: vault as string, epoch: epoch as number, item: item as string,
    id: id as string, parents: parents as string[], iv: iv as string, ciphertext: ciphertext as string };
}

export function parseVersioned(wire: string) {
  const { iv, ciphertext } = parseEnvelope(wire);
  return { iv, ciphertext, wire };
}
export function wireText(entry: WireEntry) {
  if (entry.wire === undefined) {
    const legacy = entry.iv + entry.ciphertext;
    if (legacy.startsWith("[")) throw new Error("Missing versioned envelope");
    return legacy;
  }
  const parsed = parseVersioned(entry.wire);
  if (parsed.iv !== entry.iv || parsed.ciphertext !== entry.ciphertext) throw new Error("Inconsistent entry");
  return parsed.wire;
}
