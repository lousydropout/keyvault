import { mappingKey } from "../../../shared/formFields";
import { decrypt, encrypt, Encrypted } from "@/utils/encryption";
import {
  createNewPasswordCred,
  flattenCredsByUrl,
  getCredsByUrl,
  Cred,
  isPasswordAdditionCred,
  PasswordAdditionCred,
  CURRENT_VERSION,
} from "@/utils/credentials";
import { CsvError, passwordRecords } from "./csvRecords";
export { parseCSVRow, validateCSVHeader } from "./csvRecords";

/**
 * CSV header row for Chrome password manager compatible format.
 */
const CSV_HEADER = "name,url,username,password,note";

/**
 * Result of CSV import operation.
 */
export type CSVImportResult =
  | { success: true; credentials: PasswordAdditionCred[] }
  | { success: false; error: string };

/**
 * Escapes a string value for CSV format according to RFC 4180.
 * - Fields containing commas, double quotes, or newlines are enclosed in double quotes
 * - Double quotes within fields are escaped by doubling them
 *
 * @param value - The string value to escape
 * @returns The escaped string value
 */
export const escapeCSVField = (value: string): string => {
  if (value === null || value === undefined) {
    return "";
  }

  const stringValue = String(value);

  const needsQuoting =
    stringValue.includes(",") ||
    stringValue.includes('"') ||
    stringValue.includes("\n") ||
    stringValue.includes("\r");

  if (needsQuoting) {
    const escaped = stringValue.replace(/"/g, '""');
    return `"${escaped}"`;
  }

  return stringValue;
};

/**
 * Unescapes a CSV field according to RFC 4180.
 * - Removes surrounding double quotes if present
 * - Converts doubled double quotes back to single quotes
 *
 * @param value - The escaped string value
 * @returns The unescaped string value
 */
export const unescapeCSVField = (value: string): string => {
  if (!value) {
    return "";
  }

  let result = value.trim();

  if (result.startsWith('"') && result.endsWith('"')) {
    result = result.slice(1, -1);
    result = result.replace(/""/g, '"');
  }

  return result;
};

// Encrypted password-only backups share the browser CSV reader, but may
// contain legacy hostnames and logins with empty fields.
export function parseCSV(content: string): CSVImportResult {
  const credentials: PasswordAdditionCred[] = [];
  try {
    for (const row of passwordRecords(content)) {
      if (row.error) throw new CsvError("Line " + row.line + ". " + row.error);
      const { url, username, password, note, name } = row;
      if (url || username || password)
        credentials.push(createNewPasswordCred({ url, username, password, description: note || name }));
    }
    return { success: true, credentials };
  } catch (error) {
    return { success: false, error: error instanceof CsvError ? error.message : "Invalid CSV." };
  }
}

/**
 * Checks if content appears to be encrypted (JSON with iv and ciphertext).
 *
 * @param content - The content string to check
 * @returns True if content appears to be encrypted
 */
export const isEncryptedCSV = (content: string): boolean => {
  try {
    const parsed = JSON.parse(content);
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof parsed.iv === "string" &&
      typeof parsed.ciphertext === "string"
    );
  } catch {
    return false;
  }
};

/**
 * Decrypts encrypted CSV content and parses it.
 *
 * @param cryptoKey - The decryption key
 * @param encryptedContent - The encrypted content string (JSON format)
 * @returns Promise resolving to CSVImportResult
 */
export const decryptAndParseCSV = async (
  cryptoKey: CryptoKey,
  encryptedContent: string
): Promise<CSVImportResult> => {
  try {
    const encrypted: Encrypted = JSON.parse(encryptedContent);

    if (!encrypted.iv || !encrypted.ciphertext) {
      return { success: false, error: "Invalid encrypted format" };
    }

    const decrypted = (await decrypt(cryptoKey, encrypted)) as { csv?: string; format?: string; logins?: unknown };

    if (decrypted.format === "keyvault-logins-v1") {
      if (!Array.isArray(decrypted.logins) || !decrypted.logins.every(isPasswordAdditionCred) ||
          decrypted.logins.some(login => login.version !== CURRENT_VERSION))
        return { success: false, error: "Invalid login backup" };
      // Import creates new items just like CSV. Do not let an old backup
      // choose a revision ID or overwrite an existing HOTP counter.
      const credentials = decrypted.logins.map(({ url, username, password, description, otp, passkeys, linkedSites, formFields }) =>
        createNewPasswordCred({ url, username, password, description,
          ...(otp && { otp }), ...(passkeys && { passkeys }), ...(linkedSites && { linkedSites }), ...(formFields && { formFields }),
        }));
      return { success: true, credentials };
    }

    // Only legacy password-only backups may use the CSV path. A structured
    // backup's compatibility CSV omits links, mapped fields and sign-in methods.
    if ("format" in decrypted || "logins" in decrypted) {
      return { success: false, error: "Unsupported login backup format." };
    }
    if (typeof decrypted.csv !== "string" || !decrypted.csv) {
      return { success: false, error: "Decrypted content does not contain CSV data" };
    }

    return parseCSV(decrypted.csv);
  } catch {
    return { success: false, error: "Decryption failed. Check the vault key and file." };
  }
};

/**
 * Converts a single credential to a CSV row.
 *
 * @param cred - The password credential to convert
 * @returns A CSV row string
 */
const credentialToCSVRow = (cred: PasswordAdditionCred): string => {
  const name = escapeCSVField(cred.description || "");
  const url = escapeCSVField(cred.url);
  const username = escapeCSVField(cred.username);
  const password = escapeCSVField(cred.password);
  const note = escapeCSVField(cred.description || "");

  return `${name},${url},${username},${password},${note}`;
};

/**
 * Converts an array of credentials to CSV format.
 * Uses Chrome password manager compatible format with columns: name, url, username, password, note
 *
 * @param credentials - Array of credentials to convert
 * @returns CSV formatted string with header row
 */
export const credentialsToCSV = (credentials: Cred[]): string => {
  const passwordCreds = credentials.filter(
    (cred): cred is PasswordAdditionCred =>
      isPasswordAdditionCred(cred) && !cred.isDeleted
  );

  const rows = passwordCreds.filter(login => login.password || (!login.otp && !login.passkeys?.length))
    .map(credentialToCSVRow);

  return [CSV_HEADER, ...rows].join("\n");
};

// Only authenticated, encrypted backups contain OTP seeds and signing keys.
// Retain the old CSV payload for password-only vaults and older clients.
export async function encryptLoginBackup(cryptoKey: CryptoKey, credentials: Cred[]) {
  // Resolve pending edits and deletion markers before dropping revision IDs.
  const logins = flattenCredsByUrl(getCredsByUrl(credentials)).filter(isPasswordAdditionCred);
  if (!logins.some(login => login.otp || login.passkeys?.length || login.linkedSites?.length || login.formFields?.length))
    return encryptCSV(cryptoKey, credentialsToCSV(logins));
  return encrypt(cryptoKey, { format: "keyvault-logins-v1", logins, csv: credentialsToCSV(logins) });
}

/**
 * Encrypts CSV content using the provided encryption key.
 *
 * @param cryptoKey - The encryption key to use
 * @param csvContent - The CSV content to encrypt
 * @returns Promise resolving to the encrypted data
 */
export const encryptCSV = async (
  cryptoKey: CryptoKey,
  csvContent: string
): Promise<Encrypted> => {
  return encrypt(cryptoKey, { csv: csvContent });
};

/**
 * Converts credentials to encrypted CSV format.
 *
 * @param cryptoKey - The encryption key to use
 * @param credentials - Array of credentials to convert and encrypt
 * @returns Promise resolving to the encrypted CSV data
 */
export const credentialsToEncryptedCSV = async (
  cryptoKey: CryptoKey,
  credentials: Cred[]
): Promise<Encrypted> => {
  const csvContent = credentialsToCSV(flattenCredsByUrl(getCredsByUrl(credentials)));
  return encryptCSV(cryptoKey, csvContent);
};

/**
 * Merges imported credentials with existing credentials.
 * Does not overwrite existing credentials with the same URL and username.
 *
 * @param existing - Existing credentials array
 * @param imported - Imported credentials array
 * @returns Merged credentials (only new credentials that don't duplicate existing ones)
 */
export const mergeImportedCredentials = (
  existing: Cred[],
  imported: PasswordAdditionCred[]
): PasswordAdditionCred[] => {
  const existingKeys = new Set<string>();

  for (const cred of existing) {
    if (isPasswordAdditionCred(cred) && !cred.isDeleted) {
      const key = JSON.stringify([cred.url, cred.username, mappingKey(cred.formFields)]);
      existingKeys.add(key);
    }
  }

  return imported.filter((cred) => {
    const key = JSON.stringify([cred.url, cred.username, mappingKey(cred.formFields)]);
    return !existingKeys.has(key);
  });
};
