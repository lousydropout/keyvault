import { maxKeyBytes } from "./messageLimits";
import { CONTACT_TYPE, CURRENT_VERSION, credentialRevisionKey, generateId, isContactCred, type ContactCred, type Cred } from "./credentials";

export const contactMethod = "openpgp-v1";
export const localContacts = "localContactsV1";
export { maxKeyBytes };
export type Trust = "unverified" | "verified" | "untrusted" | "deleted";
export type Contact = { row: ContactCred; certificate: string; trust: Trust };
export const displayFingerprint = (value: string) => value.toUpperCase().match(/.{1,4}/g)?.join(" ") ?? "";
export const trustLabel = { unverified: "Unverified", verified: "Verified", untrusted: "Untrusted", deleted: "Deleted" };

export function contactData(row: ContactCred): Contact {
  const { certificate, trust } = JSON.parse(row.additionalInfo);
  if (row.method !== contactMethod || !/^(?:[\da-f]{40}|[\da-f]{64})$/.test(row.address) ||
      typeof certificate !== "string" || certificate.length > maxKeyBytes ||
      !labelValid(row.name) || !Object.hasOwn(trustLabel, trust) || typeof trust !== "string" ||
      (trust === "deleted" ? certificate !== "" : !certificate.startsWith("-----BEGIN PGP PUBLIC KEY BLOCK-----")))
    throw new Error("Invalid contact");
  return { row, certificate, trust: trust as Trust };
}

export function labelValid(name: string) {
  return !!name.trim() && name.length <= 100 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name);
}

// Only the latest revision for each ID can authorize a message. Preserve
// unrelated legacy contacts without interpreting their metadata as trust.
export function phonebook(rows: Cred[]) {
  const latest = new Map<number, ContactCred>();
  for (const row of rows) {
    if (!isContactCred(row)) continue;
    if ((latest.get(row.id)?.timestamp ?? -1) <= row.timestamp) latest.set(row.id, row);
  }
  return [...latest.values()].filter(row => row.method === contactMethod)
    .map(contactData).filter(contact => contact.trust !== "deleted");
}

export function newContact(name: string, address: string, certificate: string) {
  if (!labelValid(name)) throw new Error("Invalid contact name");
  const row: ContactCred = {
    type: CONTACT_TYPE, version: CURRENT_VERSION, id: generateId(), timestamp: Date.now(),
    method: contactMethod, name: name.trim(), address,
    additionalInfo: JSON.stringify({ certificate, trust: "unverified" }),
  };
  return contactData(row).row;
}

export function changeTrust(row: ContactCred, trust: Trust): ContactCred {
  const { certificate } = contactData(row);
  return { ...row, timestamp: Math.max(row.timestamp + 1, Date.now()),
    additionalInfo: JSON.stringify({ certificate: trust === "deleted" ? "" : certificate, trust }) };
}

export function currentContact(rows: Cred[], base: ContactCred) {
  const matching = phonebook(rows).filter(c => c.row.address === base.address);
  const contact = matching.find(c => c.row.id === base.id);
  if (!contact || credentialRevisionKey(contact.row) !== credentialRevisionKey(base))
    throw new Error("Contact changed");
  return { contact, unique: matching.length === 1 };
}

// Run inside the same Web Lock as the profile's storage writer.
export function appendContact(rows: Cred[], next: ContactCred, base?: ContactCred) {
  const { trust, certificate } = contactData(next);
  if (base) {
    const { contact, unique } = currentContact(rows, base);
    if (next.id !== base.id || next.address !== base.address || next.timestamp <= base.timestamp ||
        (trust !== "deleted" && certificate !== contact.certificate) || (!unique && trust === "verified"))
      throw new Error("Conflicting change");
  } else if (trust !== "unverified" || rows.some(r => r.type === CONTACT_TYPE && r.id === next.id) ||
      phonebook(rows).some(c => c.row.address === next.address)) {
    throw new Error("Duplicate contact");
  }
  rows.push(next);
}

// A sync decision can retain the chosen certificate. It cannot authenticate
// the owner of a disputed key, even if one side previously verified it.
export function resolveContact(row: Cred): Cred {
  if (!isContactCred(row) || row.method !== contactMethod || contactData(row).trust === "deleted") return row;
  return changeTrust(row, "untrusted");
}
