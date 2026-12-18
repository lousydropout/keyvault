import { readKeys, SecretKeyPacket, SecretSubkeyPacket } from "openpgp";
import type { Contact } from "./contacts";
import { maxKeyBytes } from "./messageLimits";
import { decryptMessage, encryptMessage, importPrivateKey } from "./openpgp";
import type { KeypairCred } from "./credentials";

export async function readCertificate(text: string, fingerprint?: string) {
  const armor = text.trim();
  if (new TextEncoder().encode(text).length > maxKeyBytes ||
      !armor.startsWith("-----BEGIN PGP PUBLIC KEY BLOCK-----") ||
      !armor.endsWith("-----END PGP PUBLIC KEY BLOCK-----") ||
      armor.split("-----BEGIN ").length !== 2 || armor.split("-----END ").length !== 2)
    throw new Error("Expected a single public key");
  const keys = await readKeys({ armoredKeys: armor });
  const key = keys[0];
  if (keys.length !== 1 || key.isPrivate() || key.getKeys().some(({ keyPacket }) =>
      keyPacket instanceof SecretKeyPacket || keyPacket instanceof SecretSubkeyPacket) ||
      (fingerprint !== undefined && key.getFingerprint() !== fingerprint))
    throw new Error("Unexpected certificate");
  await key.verifyPrimaryKey();
  await key.getEncryptionKey();
  return key.toPublic();
}

export async function contactMessage(contact: Contact, pair: KeypairCred, text: string, encrypt: boolean) {
  if (contact.trust === "deleted" || (encrypt && contact.trust !== "verified"))
    throw new Error("Check trust first");
  const publicKey = await readCertificate(contact.certificate, contact.row.address);
  const privateKey = await importPrivateKey(pair.privateKey);
  if (encrypt) {
    if (!text.trim() || new TextEncoder().encode(text).length > 128 * 1024) throw new Error("Check the message size");
    return encryptMessage({ message: text, receviersPublicKey: publicKey, privateKey });
  }
  const result = await decryptMessage({ ciphertext: text, sendersPublicKey: publicKey, privateKey });
  if (!result.isValid) throw new Error("Invalid signature");
  return result.plaintext;
}
