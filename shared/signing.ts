import { parseEnvelope } from "./wire";

type Scope = { vault: string; epoch: number };
export type Identity = Scope & { tenant: string; owner: string };
export type Policy = Identity & {
  revision: number;
  devices: string[];
  publicRead: boolean;
  // Explicitly retain only these already verified signatures from retired devices.
  retained: string[];
};
export type Signer = { publicKey: string; sign: (text: string) => Promise<string> };
export type RequestBody = Scope & { tenant: string } & (
  { action: "append"; records: string[] } | { action: "read"; after: string | null }
);
const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), x => x.toString(16).padStart(2, "0")).join("");
function bytes(value: string, length: number) {
  if (typeof value !== "string" || value.length !== length * 2 || !/^[0-9a-f]+$/.test(value))
    throw new Error("Invalid signing material");
  return Uint8Array.from(value.match(/../g)!, pair => parseInt(pair, 16));
}

export async function generateSigningKey() {
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]) as CryptoKeyPair;
  return { publicKey: hex(await crypto.subtle.exportKey("raw", pair.publicKey)),
    privateKey: hex(await crypto.subtle.exportKey("pkcs8", pair.privateKey)) };
}

export async function signer(material: Awaited<ReturnType<typeof generateSigningKey>>,
  active: () => boolean = () => true): Promise<Signer> {
  const key = await crypto.subtle.importKey("pkcs8", bytes(material.privateKey, 48), "Ed25519", false, ["sign"]);
  return { publicKey: material.publicKey, async sign(text) {
    if (!active()) throw new Error("Vault session ended");
    const result = hex(await crypto.subtle.sign("Ed25519", key, encoder.encode(text)));
    if (!active()) throw new Error("Vault session ended");
    return result;
  } };
}

async function verify(publicKey: string, signature: string, text: string) {
  const key = await crypto.subtle.importKey("raw", bytes(publicKey, 32), "Ed25519", false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", key, bytes(signature, 64), encoder.encode(text)))
    throw new Error("Invalid signature");
}

const identity = (p: Identity) => [p.tenant, p.vault, p.epoch, p.owner];
function policyText(p: Policy) {
  if (!p.tenant || !p.vault || !Number.isSafeInteger(p.epoch) || p.epoch < 1 ||
      !Number.isSafeInteger(p.revision) || p.revision < 1 || typeof p.publicRead !== "boolean" ||
      !Array.isArray(p.devices) || !Array.isArray(p.retained) || p.devices.includes(p.owner) ||
      new Set(p.devices).size !== p.devices.length) throw new Error("Invalid device policy");
  bytes(p.owner, 32);
  for (const key of p.devices) bytes(key, 32);
  for (const signature of p.retained) bytes(signature, 64);
  return JSON.stringify(["keyvault-policy", 1, ...identity(p), p.revision, p.devices, p.publicRead, p.retained]);
}

export async function approve(owner: Signer, policy: Policy) {
  if (owner.publicKey !== policy.owner) throw new Error("Wrong vault owner");
  const snapshot = structuredClone(policy);
  return { policy: snapshot, signature: await owner.sign(policyText(snapshot)) };
}

// The host and client must supply the trusted owner and current revision
// independently of the cache. A signed but obsolete policy cannot replace it.
export async function pinPolicy(pin: Identity & { revision: number }, signed: Awaited<ReturnType<typeof approve>>) {
  const { policy, signature } = structuredClone(signed);
  if (JSON.stringify(identity(pin)) !== JSON.stringify(identity(policy)) || pin.revision !== policy.revision)
    throw new Error("Untrusted device policy");
  await verify(pin.owner, signature, policyText(policy));
  Object.freeze(policy.devices);
  Object.freeze(policy.retained);
  return Object.freeze(policy);
}

const recordText = (p: Identity, key: string, wire: string) =>
  JSON.stringify(["keyvault-cache-record", 1, ...identity(p), key, wire]);

export async function signRecord(p: Policy, device: Signer, wire: string) {
  const signature = await device.sign(recordText(p, device.publicKey, wire));
  return JSON.stringify([device.publicKey, signature, wire]);
}

export function unpack(record: string) {
  if (typeof record !== "string" || record.length > 131072) throw new Error("Invalid record");
  const [key, signature, wire] = JSON.parse(record);
  if (typeof wire !== "string" || wire.length > 65536 || JSON.stringify([key, signature, wire]) !== record)
    throw new Error("Invalid signed record");
  bytes(key, 32);
  bytes(signature, 64);
  return { key: key as string, signature: signature as string, wire: wire as string };
}

export async function verifyRecord(p: Policy, record: string, writer?: string) {
  const { key, signature, wire } = unpack(record);
  if (writer !== undefined ? key !== writer || !p.devices.includes(key)
    : !p.devices.includes(key) && !p.retained.includes(signature)) throw new Error("Untrusted record signer");
  await verify(key, signature, recordText(p, key, wire));
  const row = parseEnvelope(wire);
  if (row.vault !== p.vault || row.epoch !== p.epoch) throw new Error("Record scope mismatch");
  return row;
}

type Proof = { key: string; time: number; nonce: string; signature: string };
function requestText(p: Policy, body: RequestBody, proof: Omit<Proof, "signature">) {
  return JSON.stringify(["keyvault-cache-request", 1, ...identity(p), p.revision, proof.key, proof.time,
    proof.nonce, body.action, body.action === "read" ? body.after : body.records]);
}

export async function signRequest(p: Policy, device: Signer, body: RequestBody, time = Date.now()) {
  const meta = { key: device.publicKey, time, nonce: crypto.randomUUID() };
  return { ...meta, signature: await device.sign(requestText(p, body, meta)) };
}

export async function verifyRequest(p: Policy, body: RequestBody, proof: Proof) {
  if (!proof || !p.devices.includes(proof.key) || !Number.isSafeInteger(proof.time) ||
      Math.abs(Date.now() - proof.time) > 60000 || typeof proof.nonce !== "string" ||
      !/^[0-9a-f-]{36}$/.test(proof.nonce)) throw new Error("Invalid request");
  await verify(proof.key, proof.signature, requestText(p, body, proof));
  if (body.action === "append") {
    for (const record of body.records) await verifyRecord(p, record, proof.key);
  }
}
