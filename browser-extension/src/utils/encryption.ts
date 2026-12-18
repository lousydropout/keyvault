import { parseVersioned, type WireEntry } from "../../../shared/wire";
import { base64ToBuffer, bufferToBase64 } from "../../../shared/vaultCrypto";
import {
  decode as msgpackDecode,
  encode as msgpackEncode,
} from "@msgpack/msgpack";

export type Encrypted = WireEntry;

export * from "../../../shared/vaultCrypto";

/**
 * Exports a CryptoKey as a JsonWebKey.
 *
 * @param key - The CryptoKey to be exported.
 * @returns A promise that resolves with the exported JsonWebKey.
 */
export const exportCryptoKey = (key: CryptoKey): Promise<JsonWebKey> => {
  return crypto.subtle.exportKey("jwk", key);
};

/**
 * Imports a JSON Web Key (JWK) and returns a Promise that resolves to a CryptoKey.
 *
 * @param jwkString - The JSON Web Key string to import.
 * @returns A Promise that resolves to a CryptoKey.
 */
export const importCryptoKey = (jwkString: JsonWebKey): Promise<CryptoKey> => {
  return crypto.subtle.importKey(
    "jwk",
    jwkString,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
};

/**
 * Encrypts the given plaintext using 256-bit AES-GCM using the provided key.
 *
 * @param key - The cryptographic key used for encryption.
 * @param plainObj - The "plaintext" to be encrypted. It is expected to be an object.
 * @returns A promise that resolves to an object containing the initialization vector (iv) and the ciphertext.
 */
export const encrypt = async (
  key: CryptoKey,
  plainObj: object,
  options: {
    ivs?: Set<string>;
  } = {}
): Promise<Encrypted> => {
  const ivs = options.ivs ? options.ivs : new Set<string>();

  let iv: Uint8Array = new Uint8Array();
  let ivB64 = "";
  while (ivB64 === "" || ivB64 in ivs) {
    const ivTemp = crypto.getRandomValues(new Uint8Array(12));
    // Ensure iv has a proper ArrayBuffer (not SharedArrayBuffer)
    const ivBuffer = new ArrayBuffer(12);
    const ivArray = new Uint8Array(ivBuffer);
    ivArray.set(ivTemp);
    iv = ivArray;
    ivB64 = bufferToBase64(ivBuffer);
  }

  const secret = msgpackEncode(plainObj);
  // Ensure secret has a proper ArrayBuffer (not SharedArrayBuffer)
  // Create a new ArrayBuffer and copy the data to ensure proper type
  const secretBuffer = new ArrayBuffer(secret.length);
  const secretArray = new Uint8Array(secretBuffer);
  secretArray.set(secret);
  
  // Type assertions needed due to TypeScript's strict ArrayBufferLike checking
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource, tagLength: 128 },
    key,
    secretBuffer
  );

  return {
    iv: ivB64,
    ciphertext: bufferToBase64(ciphertext),
  };
};

/**
 * Parses an encrypted text string into its initialization vector (IV) and ciphertext components.
 *
 * @param encryptedText - The encrypted text string to be parsed. The first 16 characters are assumed to be the IV, and the rest is the ciphertext.
 * @returns An object containing the IV and ciphertext.
 * @throws {Error} If the encrypted text is empty, too short, or has an invalid IV length.
 */
export const parseEncryptedText = (encryptedText: string): Encrypted => {
  if (encryptedText?.startsWith("[")) return parseVersioned(encryptedText);
  // Validate non-empty input
  if (!encryptedText || encryptedText.length === 0) {
    throw new Error("Encrypted text cannot be empty");
  }

  // Validate minimum length (must be at least 16 characters for IV)
  if (encryptedText.length < 16) {
    throw new Error(
      `Encrypted text is too short (must be at least 16 characters for IV, got ${encryptedText.length})`
    );
  }

  // Extract IV (first 16 characters) and validate length
  const iv = encryptedText.slice(0, 16);
  if (iv.length !== 16) {
    throw new Error(
      `Invalid IV length (expected 16 base64 characters, got ${iv.length})`
    );
  }

  const ciphertext = encryptedText.slice(16);
  return { iv, ciphertext };
};

/**
 * Decrypts the given 256-bit AES-GCM encrypted data using the provided key.
 *
 * @param cryptoKey - The cryptographic key used for decryption.
 * @param encrypted - The encrypted data to be decrypted.
 * @returns A promise that resolves to the decrypted data as an object.
 */
export const decrypt = async (
  cryptoKey: CryptoKey,
  encrypted: Encrypted
): Promise<object> => {
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBuffer(encrypted.iv), tagLength: 128 },
    cryptoKey,
    base64ToBuffer(encrypted.ciphertext)
  );
  return msgpackDecode(new Uint8Array(decrypted)) as object;
};

/**
 * Computes the SHA-256 hash of the input string.
 *
 * @param inputString - The string to be hashed.
 * @returns A promise that resolves to the hexadecimal representation of the hash.
 */
export const hash = async (inputString: string): Promise<string> => {
  const encoder = new TextEncoder();
  const data = encoder.encode(inputString);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer)); // convert buffer to byte array
  const hashHex = hashArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hashHex;
};

// const generateQRCode = async (wrappedKey: string):void => {
//   // Assuming wrappedKey is a Base64 string
//   const typeNumber = 10; // Type number (1 to 40) indicates the size of the QR Code
//   const errorCorrectionLevel = "H"; // Error correction level: 'L', 'M', 'Q', 'H'
//   const qr = qrcode(typeNumber, errorCorrectionLevel);
//   qr.addData(wrappedKey);
//   qr.make();
//   document.getElementById("qr").innerHTML = qr.createImgTag();
// }
