import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { generateWrappedKey, unwrapKey } from "../../shared/vaultCrypto.ts";
import type { Tokens } from "./providers.ts";

// Independent, local-only tokens. Never open a personal backup or browser profile.
export function privateDirectory(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid!() || stat.mode & 0o077)
    throw Error("Unsafe storage directory");
  return path;
}

const binding = (provider: keyof Tokens) => new TextEncoder().encode("keyvault/agent/v1/" + provider);
const valid = (token: unknown) => typeof token === "string" && /^[!-~]{1,4096}$/.test(token);

export async function store(root: string, provider: keyof Tokens, passphrase: string, token: string) {
  if (passphrase.length < 15 || !valid(token)) throw Error("Invalid credentials");
  const { key, wrappedKey } = await generateWrappedKey(passphrase);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(token);
  try {
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: binding(provider) },
      key,
      plaintext,
    );
    const box = JSON.stringify({
      version: 1,
      wrappedKey,
      iv: Buffer.from(iv).toString("base64"),
      data: Buffer.from(sealed).toString("base64"),
    });
    const temp = join(root, randomUUID());
    writeFileSync(temp, box, { flag: "wx", mode: 0o600, flush: true });
    try {
      renameSync(temp, join(root, provider + ".json"));
    } catch (err) {
      unlinkSync(temp);
      throw err;
    }
  } finally {
    plaintext.fill(0);
  }
}

export async function unlock(root: string, provider: keyof Tokens, passphrase: string) {
  const file = join(root, provider + ".json");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.uid !== process.getuid!() || stat.mode & 0o077 || stat.size > 8192)
    throw Error("Unsafe credential file");
  const box = JSON.parse(readFileSync(file, "utf8"));
  if (
    box.version !== 1 ||
    typeof box.wrappedKey !== "string" ||
    typeof box.iv !== "string" ||
    typeof box.data !== "string" ||
    box.iv.length !== 16
  )
    throw Error("Invalid credential file");
  const key = await unwrapKey(box.wrappedKey, passphrase);
  const bytes = new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: Buffer.from(box.iv, "base64"),
        additionalData: binding(provider),
      },
      key,
      Buffer.from(box.data, "base64"),
    ),
  );
  try {
    const token = new TextDecoder().decode(bytes);
    if (!valid(token)) throw Error("Invalid token");
    return token;
  } finally {
    bytes.fill(0);
  }
}
