import { validFields, type FormField } from "../../../shared/formFields";
import { decodeEntry, type Scope } from "../sync/protocol";
import { scopeForKey } from "../sync/vaultKeys";
import { validLinkedSites } from "./credentialOrigin";
import { isOtp, type Otp } from "./otp";
import { isPasskeyList, type Passkey } from "./passkeys";
import { base64ToBuffer, bufferToBase64, Encrypted, decrypt, encrypt } from "@/utils/encryption";
import { logger } from "@/utils/logger";
import { createKeyShortener } from "@/utils/utility";

/*******************************************************************************
 * Error Classification
 ******************************************************************************/
export enum DecryptionErrorType {
  INVALID_IV = "Invalid IV",
  BAD_KEY = "Bad Key or Passphrase",
  CORRUPTED_DATA = "Corrupted Data",
  UNKNOWN = "Unknown Error",
}

/*******************************************************************************
 * Types
 ******************************************************************************/
export const CURRENT_VERSION: number = 1;

export const PASSWORD_TYPE = 0;
export const KEYPAIR_TYPE = 1;
export const SECRET_SHARE_TYPE = 2;
export const CONTACT_TYPE = 3;

const baseIndex = ["version", "type", "id", "timestamp"];
export const passwordIndex = [
  ...baseIndex,
  "isDeleted",
  "url",
  "username",
  "password",
  "description",
  "otp",
  "passkeys",
  "linkedSites",
  "formFields",
];
export const keypairIndex = [...baseIndex, "publicKey", "privateKey"];
export const secretShareIndex = [
  ...baseIndex,
  "share",
  "for",
  "secretTitle",
  "additionalInfo",
];
export const contactIndex = [
  ...baseIndex,
  "name",
  "address",
  "method",
  "additionalInfo",
];

const shortPw = createKeyShortener(passwordIndex);
const shortKeypair = createKeyShortener(keypairIndex);
const shortSecretShare = createKeyShortener(secretShareIndex);
const shortCloudItem = createKeyShortener([...baseIndex, "title", "body", "isDeleted"]);
const shortContact = createKeyShortener(contactIndex);

export type CredsByUrl = Record<string, PasswordCred[][]>;
export type CredsMapping = Record<string, [string, number]>;

/**
 * Represents a decryption error with context for debugging and retry.
 */
export type DecryptionError = {
  entryIndex: number;
  error: Error;
  errorType: DecryptionErrorType;
  encrypted?: Encrypted; // For retry functionality
};

/**
 * Result of decrypting a single entry.
 */
export type DecryptEntryResult =
  | { success: true; creds: Cred[] }
  | {
      success: false;
      error: Error;
      entryIndex: number;
      errorType: DecryptionErrorType;
      encrypted?: Encrypted;
    };

/**
 * Result of decrypting multiple entries.
 */
export type DecryptionResult = {
  credentials: Cred[];
  errors: DecryptionError[];
};

/**
 * Represents a base credential.
 *
 * @remarks
 * `isValid` and `encrypted` are not part of the encrypted data.
 */
export type BaseCred = {
  version: number;
  id: number;
  type: number;
  timestamp: number;
};

export type PasswordBaseCred = BaseCred & {
  type: 0; // PASSWORD_TYPE;
  isDeleted: boolean;
};

export type PasswordAdditionCred = PasswordBaseCred & {
  isDeleted: false;
  url: string;
  username: string;
  password: string;
  description: string;
  otp?: Otp;
  passkeys?: Passkey[];
  linkedSites?: string[];
  formFields?: FormField[];
};

export type PasswordDeletionCred = PasswordBaseCred & {
  isDeleted: true;
  url: string;
};

export type PasswordCred = PasswordAdditionCred | PasswordDeletionCred;

export type KeypairCred = BaseCred & {
  type: 1; // KEYPAIR_TYPE;
  publicKey: string;
  privateKey: string;
};
export type SecretShareCred = BaseCred & {
  type: 2; // SECRET_SHARE_TYPE;
  share: string;
  for: string;
  secretTitle: string;
  additionalInfo: string;
};
export type ContactCred = BaseCred & {
  type: 3; // CONTACT_TYPE;
  name: string;
  address: string;
  method: string;
  additionalInfo: string;
};

// Stored only in a cloud history. Type 4 is a standalone note. Type 5
// maps an exact Vault group to a locally supplied, normalized PNG.
export type CloudItem = BaseCred & { type: 4 | 5; title: string; body: string; isDeleted: boolean };
export type Cred = PasswordCred | KeypairCred | SecretShareCred | ContactCred | CloudItem;

const pngPrefix = "data:image/png;base64,";
function validThumbnail(url: string) {
  if (url.length > 16384 || !url.startsWith(pngPrefix)) return false;
  try {
    const encoded = url.slice(pngPrefix.length);
    const bytes = base64ToBuffer(encoded);
    if (bytes.byteLength < 45 || bufferToBase64(bytes) !== encoded) return false;
    const header = new DataView(bytes);
    const width = header.getUint32(16), height = header.getUint32(20);
    return header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a &&
      header.getUint32(8) === 13 && header.getUint32(12) === 0x49484452 &&
      width > 0 && width <= 32 && height > 0 && height <= 32;
  } catch { return false; }
}

export function isCloudItem(value: unknown): value is CloudItem {
  if (!isBaseCred(value)) return false;
  const item = value as CloudItem;
  if ((item.type !== 4 && item.type !== 5) || item.version !== CURRENT_VERSION ||
      !Number.isSafeInteger(item.id) || !Number.isSafeInteger(item.timestamp) ||
      typeof item.title !== "string" || typeof item.body !== "string" || typeof item.isDeleted !== "boolean" ||
      Object.keys(item).length !== 7) return false;
  if (item.isDeleted) return item.body === "" && item.title === "";
  if (!item.title.trim() || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(item.title)) return false;
  if (item.type === 4) return item.title.length <= 120 && item.body.length <= 32768 && !!item.body.trim();
  return item.title.length <= 512 && /^(host|label):./.test(item.title) && validThumbnail(item.body);
}

export type Unencrypted = {
  passwords: PasswordCred[];
  keypairs: KeypairCred[];
};

const byTimestamp = (a: Cred, b: Cred) => a.timestamp - b.timestamp;

/*******************************************************************************
 * Type Guards
 ******************************************************************************/
const isEncryptedType = (obj: any): obj is Encrypted => {
  return (
    typeof obj === "object" &&
    "iv" in obj &&
    "ciphertext" in obj &&
    typeof obj.iv === "string" &&
    typeof obj.ciphertext === "string"
  );
};

export const isBaseCred = (obj: any): obj is BaseCred => {
  return (
    typeof obj === "object" &&
    obj !== null &&
    typeof obj.type === "number" &&
    typeof obj.id === "number" &&
    typeof obj.timestamp === "number"
  );
};

const isPasswordBaseCred = (obj: any): obj is PasswordBaseCred => {
  if (!isBaseCred(obj)) return false;
  return obj.type === PASSWORD_TYPE && "isDeleted" in obj && typeof obj.isDeleted === "boolean";
};

export const isPasswordAdditionCred = (
  obj: any
): obj is PasswordAdditionCred => {
  if (!isPasswordBaseCred(obj)) return false;

  return (
    !obj.isDeleted &&
    (!("otp" in obj) || isOtp(obj.otp)) &&
    (!("formFields" in obj) || validFields(obj.formFields)) &&
    (!("linkedSites" in obj) || validLinkedSites(obj.linkedSites)) &&
    (!("passkeys" in obj) || isPasskeyList(obj.passkeys)) &&
    "url" in obj &&
    typeof obj.url === "string" &&
    "username" in obj &&
    typeof obj.username === "string" &&
    "password" in obj &&
    typeof obj.password === "string" &&
    "description" in obj &&
    typeof obj.description === "string"
  );
};

export const isPasswordCred = (obj: any): obj is PasswordCred => {
  if (!isPasswordBaseCred(obj)) return false;
  return obj.isDeleted
    ? "url" in obj && typeof obj.url === "string" && !("otp" in obj) && !("passkeys" in obj) && !("linkedSites" in obj) && !("formFields" in obj)
    : isPasswordAdditionCred(obj);
};

export const basePasswordCred: PasswordAdditionCred = {
  version: CURRENT_VERSION,
  type: PASSWORD_TYPE,
  url: "",
  username: "",
  password: "",
  description: "",
  isDeleted: false,
  id: -1,
  timestamp: Date.now(),
};

export const isContactCred = (obj: any): obj is ContactCred => {
  if (!isBaseCred(obj)) return false;

  return (
    obj.type === CONTACT_TYPE &&
    "name" in obj &&
    typeof obj.name === "string" &&
    obj.name !== null &&
    "address" in obj &&
    typeof obj.address === "string" &&
    obj.address !== null &&
    "method" in obj &&
    typeof obj.method === "string" &&
    obj.method !== null &&
    "additionalInfo" in obj &&
    typeof obj.additionalInfo === "string" &&
    obj.additionalInfo !== null
  );
};

/**
 * Generates a unique identifier using cryptographic random values.
 *
 * @returns {number} A randomly generated unique identifier.
 */
export const generateId = (): number => {
  const randomValues = new Uint32Array(1);
  crypto.getRandomValues(randomValues);

  return randomValues[0];
};

/**
 * Creates a new password credential object.
 *
 * @param params - An object containing the following properties:
 * - `url`: The URL associated with the credential.
 * - `username`: The username for the credential.
 * - `password`: The password for the credential.
 * - `description`: A description of the credential.
 *
 * @returns A `PasswordCred` object containing the new password credential.
 */
export const createNewPasswordCred = (params: {
  url: string;
  username: string;
  password: string;
  description: string;
  otp?: Otp;
  passkeys?: Passkey[];
  linkedSites?: string[];
  formFields?: FormField[];
}): PasswordAdditionCred => {
  const result: PasswordAdditionCred = {
    version: CURRENT_VERSION,
    type: PASSWORD_TYPE,
    isDeleted: false,
    id: generateId(),
    timestamp: Date.now(),
    ...params,
  };
  if (result.otp === undefined) delete result.otp;
  if (result.passkeys === undefined) delete result.passkeys;
  if (!result.formFields?.length) delete result.formFields;
  if (!result.linkedSites?.length) delete result.linkedSites;
  return result;
};

/**
 * Updates the properties of a given PasswordCred object with the provided parameters.
 *
 * @param cred - The original PasswordCred object to be updated.
 * @param params - An object containing optional properties to update in the PasswordCred object.
 * @param params.url - (Optional) The new URL to be set.
 * @param params.username - (Optional) The new username to be set.
 * @param params.password - (Optional) The new password to be set.
 * @param params.description - (Optional) The new description to be set.
 * @returns The updated PasswordCred object with the new properties and a current timestamp.
 */
export const updatePasswordCred = (
  cred: PasswordCred,
  params: {
    url?: string;
    username?: string;
    password?: string;
    description?: string;
    otp?: Otp;
    passkeys?: Passkey[];
    linkedSites?: string[];
    formFields?: FormField[];
  }
): PasswordCred => {
  const next = { ...cred, ...params, timestamp: Math.max(Date.now(), cred.timestamp + 1) };
  // Keep removed factors absent even before JSON or MessagePack serialization.
  if (!next.formFields?.length) delete next.formFields;
  if (!next.linkedSites?.length) delete next.linkedSites;
  if (!next.otp) delete next.otp;
  if (!next.passkeys?.length) delete next.passkeys;
  return next;
};

/**
 * Deletes a password credential by marking it as deleted and adding metadata.
 *
 * @param cred - The password credential to be deleted.
 * @returns An object representing the deleted password credential with additional metadata.
 */
export const deletePasswordCred = (
  cred: PasswordCred
): PasswordDeletionCred => {
  return {
    version: CURRENT_VERSION,
    type: PASSWORD_TYPE,
    id: cred.id,
    url: cred.url,
    timestamp: Math.max(Date.now(), cred.timestamp + 1),
    isDeleted: true,
  };
};

/**
 * Checks if the given object is a KeypairCred.
 */
export const isKeypairCred = (obj: any): obj is KeypairCred => {
  if (!isBaseCred(obj)) return false;

  return (
    typeof obj === "object" &&
    obj.type === KEYPAIR_TYPE &&
    "publicKey" in obj &&
    typeof obj.publicKey === "string" &&
    obj.publicKey !== null &&
    "privateKey" in obj &&
    typeof obj.privateKey === "string" &&
    obj.privateKey !== null
  );
};

/**
 * Checks if the given object is a SecretShareCred.
 */
export const isSecretShareCred = (obj: any): obj is SecretShareCred => {
  if (!isBaseCred(obj)) return false;

  return (
    obj.type === SECRET_SHARE_TYPE &&
    "share" in obj &&
    typeof obj.share === "string" &&
    "for" in obj &&
    typeof obj.for === "string" &&
    "secretTitle" in obj &&
    typeof obj.secretTitle === "string" &&
    "additionalInfo" in obj &&
    typeof obj.additionalInfo === "string"
  );
};

/**
 * Checks if the given object is a valid credential.
 */
export const isValidCred = (obj: any): obj is PasswordCred | KeypairCred =>
  isPasswordCred(obj) || isKeypairCred(obj) || isSecretShareCred(obj);

export const isCred = (obj: any): obj is Cred =>
  isValidCred(obj) || obj.isValid === false;

/*******************************************************************************
 * End of Type Guards
 ******************************************************************************/

/**
 * Encrypts an array of credentials using the provided CryptoKey.
 *
 * @param {CryptoKey} cryptoKey - The cryptographic key used for encryption.
 * @param {Cred[]} creds - An array of credentials to be encrypted.
 * @returns {Promise<Encrypted>} - A promise that resolves to the encrypted credentials.
 *
 * @throws {Error} If a credential type is unrecognized.
 */
export const encryptEntries = async (
  cryptoKey: CryptoKey,
  creds: Cred[],
  destination: "chain" | "cloud" = "chain"
): Promise<Encrypted> => {
  const shortened = creds.map((u: Cred) => {
    if (u.type === PASSWORD_TYPE) {
      if (!isPasswordCred(u)) throw new Error("Invalid login credential");
      return shortPw.shorten(u);
    }
    if (u.type === KEYPAIR_TYPE) return shortKeypair.shorten(u);
    if (u.type === SECRET_SHARE_TYPE) return shortSecretShare.shorten(u);
    if (u.type === CONTACT_TYPE) return shortContact.shorten(u);
    if (destination === "cloud" && isCloudItem(u)) {
      // MessagePack can store the compressed PNG directly. Base64 is only
      // needed for the outer wire envelope and the local JSON representation.
      const body = u.type === 5 && !u.isDeleted ? new Uint8Array(base64ToBuffer(u.body.slice(pngPrefix.length))) : u.body;
      return shortCloudItem.shorten({ ...u, body });
    }
    throw new Error("Unrecognized type");
  });
  return encrypt(cryptoKey, shortened as object[]);
};

/**
 * Classifies a decryption error based on its message and content.
 *
 * @param error - The error to classify.
 * @returns The classified error type.
 */
const classifyDecryptionError = (error: Error): DecryptionErrorType => {
  const message = error.message.toLowerCase();
  const stack = error.stack?.toLowerCase() || "";

  // Check for IV-related errors
  if (
    message.includes("iv") ||
    message.includes("initialization vector") ||
    message.includes("invalid iv length") ||
    message.includes("encrypted text is too short")
  ) {
    return DecryptionErrorType.INVALID_IV;
  }

  // Check for key/passphrase errors
  if (
    message.includes("key") ||
    message.includes("passphrase") ||
    message.includes("authentication") ||
    message.includes("decrypt") ||
    message.includes("bad key")
  ) {
    return DecryptionErrorType.BAD_KEY;
  }

  // Check for data corruption errors
  if (
    message.includes("corrupt") ||
    message.includes("invalid") ||
    message.includes("malformed") ||
    message.includes("parse") ||
    message.includes("unrecognized version")
  ) {
    return DecryptionErrorType.CORRUPTED_DATA;
  }

  return DecryptionErrorType.UNKNOWN;
};

/**
 * Decrypts an encrypted entry using the provided crypto key.
 *
 * @param {CryptoKey} cryptoKey - The crypto key used for decryption.
 * @param {Encrypted} encrypted - The encrypted data to be decrypted.
 * @param {number} entryIndex - The index of this entry in the array (for error tracking).
 * @returns {Promise<DecryptEntryResult>} A promise that resolves to a result containing either credentials or error information.
 */
export const decryptEntry = async (
  cryptoKey: CryptoKey,
  encrypted: Encrypted,
  entryIndex: number = 0,
  trustedScope?: Scope,
  strict = false,
  source: "chain" | "cloud" = "chain"
): Promise<DecryptEntryResult> => {
  try {
    if (encrypted.wire !== undefined) {
      const scope = trustedScope ?? scopeForKey(cryptoKey)
        ?? await (await import("../sync/storedScope")).storedScope();
      const { credential } = await decodeEntry(cryptoKey, scope, encrypted.wire);
      return { success: true, creds: [credential] };
    }
    const _decrypteds = (await decrypt(cryptoKey, encrypted)) as any[];
    const decrypteds = _decrypteds.map((u) => {
      if (u[0] !== 1) throw new Error(`unrecognized version '${u[0]}`);
      if (u[1] === PASSWORD_TYPE) return shortPw.recover(u);
      if (u[1] === KEYPAIR_TYPE) return shortKeypair.recover(u);
      if (u[1] === SECRET_SHARE_TYPE) return shortSecretShare.recover(u);
      if (u[1] === CONTACT_TYPE) return shortContact.recover(u);
      if (u[1] === 4 || u[1] === 5) {
        if (source !== "cloud") throw new Error("Cloud item in wallet history");
        const item = shortCloudItem.recover(u) as { type: number; body: unknown };
        if (item.type === 5 && item.body instanceof Uint8Array) {
          if (item.body.length > 12288) throw new Error("Icon too large");
          item.body = pngPrefix + bufferToBase64(item.body.slice().buffer);
        }
        return item;
      }
    }) as Cred[];

    const validCreds = decrypteds.filter((decrypted) => isValidCred(decrypted) || isContactCred(decrypted) || isCloudItem(decrypted));
    if (strict && validCreds.length !== decrypteds.length) throw new Error("Invalid legacy credential");
    return { success: true, creds: validCreds };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    const errorType = classifyDecryptionError(err);
    return {
      success: false,
      error: err,
      entryIndex,
      errorType,
      encrypted,
    };
  }
};

/**
 * Decrypts an array of encrypted entries using the provided crypto key.
 *
 * @param cryptoKey - The crypto key used for decryption.
 * @param encrypteds - The array of encrypted entries to be decrypted.
 * @returns {Promise<DecryptionResult>} A promise that resolves to a result containing credentials and any errors.
 */
export const decryptEntries = async (
  cryptoKey: CryptoKey,
  encrypteds: Encrypted[]
): Promise<DecryptionResult> => {
  const results = await Promise.allSettled(
    encrypteds.map((encrypted, index) =>
      decryptEntry(cryptoKey, encrypted, index)
    )
  );

  const credentials: Cred[] = [];
  const errors: DecryptionError[] = [];

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.status === "fulfilled") {
      const entryResult = result.value;
      if (entryResult.success) {
        credentials.push(...entryResult.creds);
      } else {
        errors.push({
          entryIndex: entryResult.entryIndex,
          error: entryResult.error,
          errorType: entryResult.errorType,
          encrypted: entryResult.encrypted,
        });
      }
    } else {
      // Promise was rejected (shouldn't happen with our implementation, but handle it)
      const error =
        result.reason instanceof Error
          ? result.reason
          : new Error(String(result.reason));
      errors.push({
        entryIndex: i,
        error,
        errorType: classifyDecryptionError(error),
        encrypted: encrypteds[i],
      });
    }
  }

  return { credentials, errors };
};

/** Cached entries contribute to display history only. A fresh chain read
 * supplies the only revisions eligible for pending-work acknowledgement. */
export async function reconcileChainRead(
  key: CryptoKey, cached: Encrypted[], fetched: Encrypted[]
) {
  const [history, fresh] = await Promise.all([
    decryptEntries(key, cached), decryptEntries(key, fetched),
  ]);
  return {
    credentials: [...history.credentials, ...fresh.credentials],
    errors: [...history.errors, ...fresh.errors.map((error) => ({
      ...error, entryIndex: cached.length + error.entryIndex,
    }))],
    reconcilePending: (current: Cred[]) => prunePendingCreds(fresh.credentials, current),
  };
}

// Legacy records have no operation ID. Use locale-independent key ordering so
// signed revision digests match on browsers with different language settings.
export const credentialRevisionKey = (cred: Cred): string =>
  JSON.stringify(cred, (_key, value: unknown) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    }
    return value;
  });

export function assertLoginRevision(current: Cred | undefined, base: PasswordAdditionCred, next: PasswordCred) {
  if (!current || next.id !== base.id || credentialRevisionKey(current) !== credentialRevisionKey(base))
    throw new Error("Credential changed during editing");
}

// Recheck the form's base while holding the pending queue write lock.
export function appendPasswordChange(previous: Cred[], base: PasswordAdditionCred, next: PasswordCred,
  confirmed: CredsByUrl): Cred[] {
  const same = [...Object.values(confirmed).flat(2), ...previous]
    .filter(row => row.type === PASSWORD_TYPE && row.id === base.id);
  const latest = same.sort(byTimestamp).pop();
  assertLoginRevision(latest, base, next);
  return [...previous, next];
}

export const prunePendingCreds = (onChain: Cred[], pending: Cred[]): Cred[] => {
  const confirmed = new Set(onChain.map(credentialRevisionKey));
  return pending.filter((cred) => !confirmed.has(credentialRevisionKey(cred)));
};

// Parser exceptions may quote decrypted input. Only log a category and position.
const logDecryptionError = ({ entryIndex, errorType }: DecryptionError): void => {
  logger.error("Could not decrypt entry", { entryIndex, errorType });
};

/**
 * Decrypts and categorizes encrypted credential entries.
 *
 * @param {CryptoKey} cryptoKey - The cryptographic key used for decryption.
 * @param {Encrypted[]} encrypteds - An array of encrypted credential entries.
 * @param {Cred[]} pendings - An array of pending credential entries.
 * @returns {Promise<{
 *   passwords: CredsByUrl;
 *   keypairs: KeypairCred[];
 *   secretShares: SecretShareCred[];
 *   contacts: ContactCred[];
 *   pendings: Cred[];
 *   errors: DecryptionError[];
 * }>} A promise that resolves to an object containing categorized credentials and any errors:
 *   - `passwords`: An object mapping URLs to password credentials.
 *   - `keypairs`: An array of keypair credentials.
 *   - `secretShares`: An array of secret share credentials.
 *   - `contacts`: An array of contact credentials.
 *   - `pendings`: An array of pending credentials.
 *   - `errors`: An array of decryption errors.
 */
export const decryptAndCategorizeEntries = async (
  cryptoKey: CryptoKey,
  encrypteds: Encrypted[],
  pendings: Cred[]
): Promise<{
  passwords: CredsByUrl;
  keypairs: KeypairCred[];
  secretShares: SecretShareCred[];
  contacts: ContactCred[];
  pendings: Cred[];
  errors: DecryptionError[];
}> => {
  const result: {
    passwords: CredsByUrl;
    keypairs: KeypairCred[];
    secretShares: SecretShareCred[];
    contacts: ContactCred[];
    pendings: Cred[];
    errors: DecryptionError[];
  } = {
    passwords: {},
    keypairs: [],
    secretShares: [],
    contacts: [],
    pendings: [],
    errors: [],
  };

  // Decrypt entries and collect errors
  const { credentials: _creds, errors } = await decryptEntries(
    cryptoKey,
    encrypteds
  );

  // Log all errors
  for (const error of errors) {
    logDecryptionError(error);
  }

  // Store errors in result
  result.errors = errors;

  // Continue processing successful decryptions
  result.pendings = prunePendingCreds(_creds, pendings);
  const allCreds = [..._creds, ...pendings];
  const seen = new Set();

  const passwords: PasswordCred[] = [];
  for (const cred of allCreds) {
    const revision = credentialRevisionKey(cred);
    if (seen.has(revision)) continue;
    seen.add(revision);

    if (isPasswordCred(cred)) {
      passwords.push(cred);
    } else if (isKeypairCred(cred)) {
      result.keypairs.push(cred);
    } else if (isSecretShareCred(cred)) {
      result.secretShares.push(cred);
    } else if (isContactCred(cred)) {
      result.contacts.push(cred);
    } else {
      logger.warn(
        "Unrecognized credential"
      );
    }
  }

  result.passwords = getCredsByUrl(passwords);
  result.keypairs = result.keypairs.sort(byTimestamp);
  result.secretShares = result.secretShares.sort(byTimestamp);
  result.contacts = result.contacts.sort(byTimestamp);

  return result;
};

/**
 * Retrieves credentials by URL.
 *
 * @param {Cred[]} creds - An array of credentials.
 * @returns {CredsByUrl} An object containing credentials grouped by URL.
 * @example See credentials.test.ts for usage examples.
 */
export const getCredsByUrl = (creds: Cred[]): CredsByUrl => {
  const chains: Record<string, PasswordCred[]> = {};
  const credsByUrl: CredsByUrl = Object.create(null);

  // group by `id` into `chains`
  for (let i = 0; i < creds.length; i++) {
    const cred = creds[i];
    if (!isPasswordCred(cred)) continue;
    const id = cred.id.toString(16);

    if (!(id in chains)) chains[id] = [];
    chains[id].push(cred);
  }

  // sort each `chain` by timestamp
  for (const id in chains) chains[id] = chains[id].sort(byTimestamp);

  // add chains into credsByUrl
  for (const id in chains) {
    const chain = chains[id];
    const url = chain[chain.length - 1].url;
    if (!(url in credsByUrl)) credsByUrl[url] = [];
    credsByUrl[url].push(chain);
  }

  // order chains by timestamp in reverse order
  for (const url in credsByUrl) {
    credsByUrl[url] = credsByUrl[url].sort(
      (a, b) => b[b.length - 1].timestamp - a[a.length - 1].timestamp
    );
  }

  return credsByUrl;
};

/**
 * Flattens a CredsByUrl object into a flat array of credentials.
 * Takes the latest version of each credential chain.
 *
 * @param credsByUrl - The CredsByUrl object to flatten
 * @returns A flat array of the most recent credential from each chain
 */
export const flattenCredsByUrl = (credsByUrl: CredsByUrl): Cred[] => {
  const creds: Cred[] = [];
  for (const url in credsByUrl) {
    const chains = credsByUrl[url];
    for (const chain of chains) {
      if (chain.length > 0) {
        creds.push(chain[chain.length - 1]);
      }
    }
  }
  return creds;
};

/**
 * Merges two CredsByUrl objects, combining credential chains for the same URLs
 * and deduplicating by credential ID and timestamp.
 *
 * @param existing - The existing CredsByUrl object to merge into
 * @param newCreds - The new CredsByUrl object to merge from
 * @returns A merged CredsByUrl object
 */
export const mergeCredsByUrl = (
  existing: CredsByUrl,
  newCreds: CredsByUrl
): CredsByUrl => {
  // Merge by revision before grouping by URL, so a pending URL change or
  // tombstone belongs to the same history as its confirmed predecessor.
  const revisions = new Map<string, PasswordCred>();
  for (const records of [existing, newCreds]) {
    for (const chains of Object.values(records)) {
      for (const chain of chains) {
        for (const cred of chain) revisions.set(credentialRevisionKey(cred), structuredClone(cred));
      }
    }
  }
  return getCredsByUrl([...revisions.values()]);
};

/**
 * Generates a mapping from credentials by URL.
 *
 * This function takes an object where the keys are URLs and the values are arrays of credential chains.
 * It returns a mapping where the keys are credential IDs and the values are arrays containing the URL and the index of the credential chain.
 *
 * @param credsByUrl - An object where the keys are URLs and the values are arrays of credential chains.
 * @returns A mapping where the keys are credential IDs and the values are arrays containing the URL and the index of the credential chain.
 */
export const getMappingFromCredsByUrl = (
  credsByUrl: CredsByUrl
): CredsMapping => {
  const mapping: CredsMapping = {};

  for (const url in credsByUrl) {
    for (let i = 0; i < credsByUrl[url].length; i++) {
      const chain = credsByUrl[url][i];
      const cred = chain[0];
      mapping[cred.id] = [url, i];
    }
  }

  return mapping;
};

export const updateOrAddPasswordCred = (
  cred: Cred,
  record: CredsByUrl
): CredsByUrl => {
  if (!isPasswordCred(cred))
    throw new Error("[updateWithNewPasswordCred] Invalid Password Cred");
  const result = structuredClone(record);
  const map = getMappingFromCredsByUrl(record);

  updateWithNewPasswordCredInPlace(cred, result, map);
  return result;
};

/**
 * Updates the credentials record with a new password credential.
 *
 * @param cred - The new password credential to be added.
 * @param record - The current credentials record, indexed by URL.
 * @param mapping - A mapping of credential IDs to their respective URL and index in the record.
 * @returns An object containing the updated credentials record and mapping.
 * @throws Will throw an error if the provided credential is not a valid password credential.
 * @throws Will throw an error if the mapping contains invalid data for `cred.id`.
 */
export const updateWithNewPasswordCred = (
  cred: Cred,
  record: CredsByUrl,
  mapping: CredsMapping
): {
  record: CredsByUrl;
  mapping: CredsMapping;
} => {
  if (!isPasswordCred(cred))
    throw new Error("[updateWithNewPasswordCred] Invalid Password Cred");
  const result = structuredClone(record);
  const map = structuredClone(mapping);

  updateWithNewPasswordCredInPlace(cred, result, map);
  return { record: result, mapping: map };
};

export const updateWithNewPasswordCredInPlace = (
  cred: Cred,
  record: CredsByUrl,
  mapping: CredsMapping
) => {
  if (!isPasswordCred(cred))
    throw new Error("[updateWithNewPasswordCredInPlace] Invalid Password Cred");

  const { id, url } = cred;
  if (!(url in record)) record[url] = [];

  const val = mapping[id];
  if (val) {
    const [prevUrl, prevIdx] = val;
    if (
      !(prevUrl in record) ||
      prevIdx > record[prevUrl].length ||
      record[prevUrl][prevIdx][0].id !== cred.id
    ) {
      // if the [prevUrl, prevIdx] we got from `mapping` is invalid, then
      // something is really wrong with our data
      throw new Error(
        `[updateWithNewPasswordCred] mapping['${prevUrl}'][${prevIdx}] does not exist`
      );
    }

    // move chain to new url
    const chain = record[prevUrl][prevIdx];
    record[url].push(chain);
    record[prevUrl].splice(prevIdx, 1);
  }

  const chainIdx = record[url].findIndex((u) => u[0].id === cred.id);
  if (val !== undefined && chainIdx === -1)
    throw new Error(`Chain with id ${cred.id} not found`);

  // add cred to chain
  if (chainIdx !== -1) record[url][chainIdx].push(cred);
  if (chainIdx === -1) record[url].push([cred]);

  // order chains by timestamp in reverse order
  record[url] = record[url].sort(
    (a, b) => b[b.length - 1].timestamp - a[a.length - 1].timestamp
  );

  // update mapping
  mapping[cred.id] = [url, chainIdx > -1 ? chainIdx : 0];
};

/*******************************************************************************
 * Keypairs
 *
 * type KeypairCred = BaseCred & {
 *   type: "keypair";
 *   privateKey: string;
 *   publicKey: string;
 * };
 ******************************************************************************/
export const createKeypairCred = async ({
  privateKey,
  publicKey,
}: {
  keyId: string;
  privateKey: string;
  publicKey: string;
}): Promise<KeypairCred> => {
  const timestamp = Date.now();

  return {
    // A 64-bit OpenPGP key ID cannot be stored safely as a JS number.
    id: generateId(),
    version: CURRENT_VERSION,
    type: KEYPAIR_TYPE,
    timestamp,
    privateKey,
    publicKey,
  } as KeypairCred;
};

/*******************************************************************************
 * End of Keypairs
 ******************************************************************************/
