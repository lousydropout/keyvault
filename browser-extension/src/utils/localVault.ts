import { advanceSession, sessionId } from "./vaultSession";
export { sessionId };
import browser from "webextension-polyfill";
import { generateKey, unwrapKey, wrapKey, base64ToBuffer } from "./encryption";

export const HEADER = "localVaultV1";
const fields = ["automaticCacheV1", "syncSigningV1", "publicationV1", "syncJournalV1", "jwk", "pendingCreds", "credsByUrl", "credentials", "keypairs",
  "secretShares", "private_key", "githubRepos", "credToBeEdited"];
export const protectedField = (key: string) => fields.includes(key);
type Header = { version: 1; password: string; recovery: string };
type Box = { sealed: 1; iv: string; data: string };
let active: CryptoKey | null = null;
export function closeVault() { active = null; advanceSession(); }

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
export const newRecoveryCode = () => base64(crypto.getRandomValues(new Uint8Array(32)));

function params(field: string, iv: ArrayBuffer) {
  return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode("keyvault/local/v1/" + field) };
}
async function seal(key: CryptoKey, field: string, value: unknown): Promise<Box> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(params(field, iv.buffer), key,
    new TextEncoder().encode(JSON.stringify(value)));
  return { sealed: 1, iv: base64(iv), data: base64(new Uint8Array(data)) };
}
async function open(key: CryptoKey, field: string, value: unknown) {
  const box = value as Box;
  if (box?.sealed !== 1) throw new Error("Invalid protected record");
  const plain = await crypto.subtle.decrypt(params(field, base64ToBuffer(box.iv)), key, base64ToBuffer(box.data));
  return JSON.parse(new TextDecoder().decode(plain)) as unknown;
}
export async function protect(field: string, value: unknown) {
  if (!active) throw new Error("Vault locked");
  return seal(active, field, value);
}
export async function reveal(field: string, value: unknown) {
  if (!active) throw new Error("Vault locked");
  return value === undefined ? undefined : open(active, field, value);
}

export async function hasVault() {
  const result = await browser.storage.local.get([HEADER]);
  return result[HEADER] !== undefined;
}

// Serialize setup and recovery across panels. Replace all legacy fields and
// install the header in one storage operation, without first deleting anything.
export async function unlockVault(mode: "create" | "unlock" | "recover",
  password: string, code = "") {
  const started = sessionId();
  if (mode !== "unlock" && password.length < 15) throw new Error("Choose a longer passphrase");
  if (mode !== "unlock" && !/^[A-Za-z0-9+/]{43}=$/.test(code)) throw new Error("Invalid recovery code");
  await navigator.locks.request("keyvault:local-vault", async () => {
    const local = browser.storage.local;
    const stored = await local.get([HEADER, ...fields]);
    const header = stored[HEADER] as Header | undefined;
    const changes: Record<string, unknown> = {};
    let key: CryptoKey;
    if (mode === "create") {
      if (header !== undefined) throw new Error("Vault already exists");
      key = await generateKey();
      for (const field of fields) {
        const value = stored[field];
        if (value === undefined) continue;
        if ((value as Box)?.sealed) throw new Error("Missing vault header");
        const box = await seal(key, field, value);
        await open(key, field, box);
        changes[field] = box;
      }
      changes[HEADER] = { version: 1, password: await wrapKey(key, password), recovery: await wrapKey(key, code) };
    } else {
      if (header?.version !== 1) throw new Error("Invalid vault header");
      key = mode === "recover" ? await unwrapKey(header.recovery, code) : await unwrapKey(header.password, password);
      for (const field of fields) {
        if (stored[field] !== undefined) await open(key, field, stored[field]);
      }
      if (mode === "recover") changes[HEADER] = { ...header, password: await wrapKey(key, password) };
    }
    if (started !== sessionId()) throw new Error("Unlock cancelled");
    if (mode !== "unlock") await local.set(changes);
    if (started !== sessionId()) throw new Error("Unlock cancelled");
    active = key;
    advanceSession();
  });
}
