import { signerFromSeed } from "../../../shared/signing";
import { base64ToBuffer, bufferToBase64, importCryptoKey } from "../utils/encryption";
import { sessionId } from "../utils/vaultSession";
import type { Scope } from "./protocol";

type MasterBackup = { format: "keyvault-master-v1"; secret: string; publicKey: string };
export type VaultBackup = MasterBackup | JsonWebKey;
const encoder = new TextEncoder();
const transferKeys = new WeakMap<CryptoKey, CryptoKey>();
export function transferKeyFor(key: CryptoKey) {
  const transfer = transferKeys.get(key);
  if (!transfer) throw Error("Vault key required");
  return transfer;
}
const scopes = new WeakMap<CryptoKey, Scope>();
export const scopeForKey = (key: CryptoKey) => scopes.get(key);

async function derive(raw: ArrayBuffer, legacy: boolean, active: () => boolean) {
  const root = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits", "deriveKey"]);
  const expand = (purpose: string) => crypto.subtle.deriveBits({
    name: "HKDF", hash: "SHA-256", salt: encoder.encode("keyvault/v1"),
    info: encoder.encode(purpose),
  }, root, 256);
  const seed = await expand(legacy ? "legacy-jwk/ed25519" : "master/ed25519");
  const signing = await signerFromSeed(seed, active);
  // The wire format expects a UUID. Keep the full public key as the trust
  // anchor and derive a stable routing ID without another backup field.
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode("keyvault/vault/" + signing.publicKey));
  const id = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  const vault = [id.slice(0, 8), id.slice(8, 12), "4" + id.slice(13, 16),
    "8" + id.slice(17, 20), id.slice(20, 32)].join("-");
  const scope = Object.freeze({ vault, epoch: 1 });
  const aes = legacy ? raw : await expand("master/aes-256-gcm");
  try {
    const key = await crypto.subtle.importKey("raw", aes, "AES-GCM", false, ["encrypt", "decrypt"]);
    const transfer = await crypto.subtle.deriveKey({
      name: "HKDF", hash: "SHA-256", salt: encoder.encode("keyvault/v1"),
      info: encoder.encode((legacy ? "legacy-jwk" : "master") + "/browser-transfer/v1"),
    }, root, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    if (!active()) throw new Error("Vault session ended");
    transferKeys.set(key, transfer);
    scopes.set(key, scope);
    return { key, signing, scope };
  } finally {
    new Uint8Array(aes).fill(0);
  }
}

export async function createVaultBackup(): Promise<MasterBackup> {
  const session = sessionId();
  const raw = crypto.getRandomValues(new Uint8Array(32));
  try {
    const { signing } = await derive(raw.buffer, false, () => sessionId() === session);
    return { format: "keyvault-master-v1", secret: bufferToBase64(raw.buffer), publicKey: signing.publicKey };
  } finally {
    raw.fill(0);
  }
}

export async function openVaultKeys(backup: VaultBackup, valid: () => boolean = () => true) {
  const session = sessionId();
  const active = () => valid() && sessionId() === session;
  if (!backup || typeof backup !== "object" || Array.isArray(backup)) throw new Error("Invalid vault backup");
  if ("format" in backup) {
    if (backup.format !== "keyvault-master-v1" || Object.keys(backup).length !== 3 ||
      typeof backup.secret !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(backup.secret))
      throw new Error("Invalid vault backup");
    const raw = base64ToBuffer(backup.secret);
    try {
      if (bufferToBase64(raw) !== backup.secret) throw new Error("Invalid vault secret");
      const result = await derive(raw, false, active);
      if (result.signing.publicKey !== backup.publicKey) throw new Error("Vault backup check failed");
      return result;
    } finally { new Uint8Array(raw).fill(0); }
  }
  // Existing 256-bit AES backups must retain the exact key used on chain.
  if ("secret" in backup || "publicKey" in backup || backup.kty !== "oct" || typeof backup.k !== "string")
    throw new Error("Invalid legacy backup");
  const original = await importCryptoKey(backup);
  if ((original.algorithm as AesKeyAlgorithm).length !== 256) throw new Error("Expected AES-256");
  const raw = await crypto.subtle.exportKey("raw", original);
  try { return await derive(raw, true, active); }
  finally { new Uint8Array(raw).fill(0); }
}
