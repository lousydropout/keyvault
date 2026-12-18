export type Keys = {
  key: CryptoKey;
  wrappedKey: string;
};

/**
 * Converts an ArrayBuffer to a base64 string.
 *
 * @param buffer - The ArrayBuffer to convert.
 * @returns The base64 string representation of the ArrayBuffer.
 */
export const bufferToBase64 = (buffer: ArrayBuffer): string => {
  // Large encrypted backups can exceed the argument limit of fromCharCode.
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};

/**
 * Converts a base64 string to an ArrayBuffer.
 *
 * @param base64 - The base64 string to convert.
 * @returns The converted ArrayBuffer.
 */
export const base64ToBuffer = (base64: string): ArrayBuffer => {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer as ArrayBuffer;
};

/**
 * Derives a cryptographic key from a password using PBKDF2.
 *
 * @param password - The password to derive the key from.
 * @param salt - The salt value used in the key derivation process.
 * @returns A promise that resolves to the derived CryptoKey.
 */
export const deriveKeyFromPassword = async (
  password: string,
  salt: Uint8Array
): Promise<CryptoKey> => {
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits", "deriveKey"]
  );

  // Ensure salt is a proper ArrayBuffer (not SharedArrayBuffer)
  const saltBuffer = salt.buffer instanceof ArrayBuffer
    ? salt.buffer
    : new Uint8Array(salt).buffer;

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBuffer,
      iterations: 1_000_000,
      hash: { name: "SHA-512" },
    },
    passwordKey,
    { name: "AES-KW", length: 256 },
    false,
    ["wrapKey", "unwrapKey"]
  );
};

/**
 * Generates a cryptographic key using AES-GCM algorithm with a length of 256 bits.
 * The generated key can be used for encryption and decryption operations.
 *
 * @returns A promise that resolves to a CryptoKey object representing the generated key.
 */
export const generateKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);

/**
 * Generates a wrapped key using the provided password.
 *
 * @param password - The password used to generate the key.
 * @returns A Promise that resolves to an object containing the generated key and the wrapped key.
 */
export const generateWrappedKey = async (password: string): Promise<Keys> => {
  const key = await generateKey();
  const wrappedKey = await wrapKey(key, password);

  return { key, wrappedKey };
};

/**
 * Wraps a given target key with a wrapping key derived from a password.
 *
 * @param targetKey - The target key to be wrapped.
 * @param password - The password used to derive the wrapping key.
 * @returns A promise that resolves to the wrapped key as a string.
 *
 * Note: The resulting wrapped key can be "unwrapped" using the `unwrapKey` function.
 */
export const wrapKey = async (
  targetKey: CryptoKey,
  password: string
): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const wrappingKey = await deriveKeyFromPassword(password, salt);

  const wrappedKey = await crypto.subtle.wrapKey(
    "raw",
    targetKey,
    wrappingKey,
    { name: "AES-KW" }
  );

  const result = new Uint8Array(salt.length + wrappedKey.byteLength);
  result.set(salt, 0);
  result.set(new Uint8Array(wrappedKey), salt.length);

  return bufferToBase64(result.buffer as ArrayBuffer);
};

/**
 * Unwraps the base64 string of wrapped key using a password.
 *
 * @param wrappedKeyWithSalt - The wrapped key with salt encoded as a base64 string.
 * @param password - The password used to derive the wrapping key.
 * @returns A promise that resolves to the unwrapped CryptoKey.
 */
export const unwrapKey = async (
  wrappedKeyWithSalt: string,
  password: string
): Promise<CryptoKey> => {
  const decodedData = base64ToBuffer(wrappedKeyWithSalt);
  const salt = new Uint8Array(decodedData.slice(0, 16));
  const wrappedKey = new Uint8Array(decodedData.slice(16));
  const wrappingKey = await deriveKeyFromPassword(password, salt);

  return crypto.subtle.unwrapKey(
    "raw",
    wrappedKey,
    wrappingKey,
    { name: "AES-KW" },
    { name: "AES-GCM", length: 256 }, // Assumes the unwrapped key is for AES-GCM encryption/decryption
    true,
    ["encrypt", "decrypt"]
  );
};
