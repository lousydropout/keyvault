import { parseEnvelope } from "./wire";

type Scope = { vault: string; epoch: number };
export type Identity = Scope & { tenant: string; publicKey: string };
export type Policy = Identity & {
  revision: number;
  publicRead: boolean;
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

// RFC 8410 PKCS#8 encoding of an Ed25519 seed, without optional attributes.
export async function signerFromSeed(seed: ArrayBuffer, active: () => boolean): Promise<Signer> {
  if (seed.byteLength !== 32) throw new Error("Invalid signing seed");
  const der = new Uint8Array(48);
  der.set(bytes("302e020100300506032b657004220420", 16));
  der.set(new Uint8Array(seed), 16);
  try {
    const key = await crypto.subtle.importKey("pkcs8", der, "Ed25519", true, ["sign"]);
    const { x } = await crypto.subtle.exportKey("jwk", key);
    if (!x) throw new Error("Missing Ed25519 public key");
    const raw = Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), ch => ch.charCodeAt(0));
    const privateKey = await crypto.subtle.importKey("pkcs8", der, "Ed25519", false, ["sign"]);
    return signingHandle(hex(raw.buffer), privateKey, active);
  } finally {
    der.fill(0);
    new Uint8Array(seed).fill(0);
  }
}

function signingHandle(publicKey: string, key: CryptoKey, active: () => boolean): Signer {
  return { publicKey, async sign(text) {
    if (!active()) throw new Error("Vault session ended");
    const result = hex(await crypto.subtle.sign("Ed25519", key, encoder.encode(text)));
    if (!active()) throw new Error("Vault session ended");
    return result;
  } };
}

export async function verify(publicKey: string, signature: string, text: string) {
  const key = await crypto.subtle.importKey("raw", bytes(publicKey, 32), "Ed25519", false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", key, bytes(signature, 64), encoder.encode(text)))
    throw new Error("Invalid signature");
}

const identity = (p: Identity) => [p.tenant, p.vault, p.epoch, p.publicKey];
function policyText(p: Policy) {
  if (!p.tenant || !p.vault || !Number.isSafeInteger(p.epoch) || p.epoch < 1 ||
      !Number.isSafeInteger(p.revision) || p.revision < 1 || typeof p.publicRead !== "boolean" ||
      Object.keys(p).length !== 6) throw new Error("Invalid vault policy");
  bytes(p.publicKey, 32);
  return JSON.stringify(["keyvault-policy", 2, ...identity(p), p.revision, p.publicRead]);
}

export async function approve(vault: Signer, policy: Policy) {
  if (vault.publicKey !== policy.publicKey) throw new Error("Wrong vault key");
  const snapshot = structuredClone(policy);
  return { policy: snapshot, signature: await vault.sign(policyText(snapshot)) };
}

// The host and client must supply the trusted vault key and current revision
// independently of the cache. A signed but obsolete policy cannot replace it.
export async function pinPolicy(pin: Identity & { revision: number }, signed: Awaited<ReturnType<typeof approve>>) {
  const { policy, signature } = structuredClone(signed);
  if (JSON.stringify(identity(pin)) !== JSON.stringify(identity(policy)) || pin.revision !== policy.revision)
    throw new Error("Untrusted vault policy");
  await verify(pin.publicKey, signature, policyText(policy));
  return Object.freeze(policy);
}

const recordText = (p: Identity, key: string, wire: string) =>
  JSON.stringify(["keyvault-cache-record", 1, ...identity(p), key, wire]);

export async function signRecord(p: Policy, vault: Signer, wire: string) {
  const signature = await vault.sign(recordText(p, vault.publicKey, wire));
  return JSON.stringify([vault.publicKey, signature, wire]);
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
  if (key !== p.publicKey || (writer !== undefined && key !== writer)) throw new Error("Untrusted record signer");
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

export async function signRequest(p: Policy, vault: Signer, body: RequestBody, time = Date.now()) {
  const meta = { key: vault.publicKey, time, nonce: crypto.randomUUID() };
  return { ...meta, signature: await vault.sign(requestText(p, body, meta)) };
}

export async function verifyRequest(p: Policy, body: RequestBody, proof: Proof) {
  if (!proof || proof.key !== p.publicKey || !Number.isSafeInteger(proof.time) ||
      Math.abs(Date.now() - proof.time) > 60000 || typeof proof.nonce !== "string" ||
      !/^[0-9a-f-]{36}$/.test(proof.nonce)) throw new Error("Invalid request");
  await verify(proof.key, proof.signature, requestText(p, body, proof));
  if (body.action === "append") {
    for (const record of body.records) await verifyRecord(p, record, proof.key);
  }
}
