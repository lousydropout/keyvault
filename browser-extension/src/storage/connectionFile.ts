import { base64ToBuffer, bufferToBase64 } from "../../../shared/vaultCrypto";
import { transferKeyFor } from "../sync/vaultKeys";
import { validateConnections, type ConnectionTransfer } from "./connectionTransfer";

// Distinct authenticated context from interactive, expiring browser packets.
// Only the version, nonce and ciphertext appear outside the encrypted payload.
const format = "keyvault-connections-v1";
const encoder = new TextEncoder();
const parameters = (iv: ArrayBuffer) => ({ name: "AES-GCM", iv, additionalData: encoder.encode(format) });
export const fileLimit = 1024 * 1024;

export async function sealFile(key: CryptoKey, item: ConnectionTransfer) {
  const iv = crypto.getRandomValues(new Uint8Array(12)).buffer;
  const data = encoder.encode(JSON.stringify(validateConnections(item)));
  try {
    const ciphertext = await crypto.subtle.encrypt(parameters(iv), transferKeyFor(key), data);
    const file = { format, iv: bufferToBase64(iv), ciphertext: bufferToBase64(ciphertext) };
    if (JSON.stringify(file, null, 2).length > fileLimit) throw Error("Too many connections");
    return file;
  } finally { data.fill(0); }
}

export async function openFile(key: CryptoKey, text: string) {
  if (text.length > fileLimit) throw Error("File too large");
  const file = JSON.parse(text);
  if (file?.format !== format || typeof file.iv !== "string" || !/^[a-zA-Z0-9+/]{16}$/.test(file.iv) ||
      typeof file.ciphertext !== "string") throw Error("Invalid connections file");
  const data = await crypto.subtle.decrypt(parameters(base64ToBuffer(file.iv)), transferKeyFor(key),
    base64ToBuffer(file.ciphertext));
  try {
    return validateConnections(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)));
  } finally { new Uint8Array(data).fill(0); }
}
