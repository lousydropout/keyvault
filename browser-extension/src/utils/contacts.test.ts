import { beforeAll, describe, expect, it } from "bun:test";
import { createMessage, encrypt, readKey } from "openpgp";
import { createKeypairCred, type ContactCred, type Cred, type KeypairCred } from "./credentials";
import { genKey, importPrivateKey, importPublicKey, reformatKey } from "./openpgp";
import { appendContact, changeTrust, contactData, currentContact, displayFingerprint, newContact, phonebook, resolveContact } from "./contacts";
import { contactMessage, readCertificate } from "./contactKeys";

let alice: KeypairCred, bob: KeypairCred, aliceRow: ContactCred, bobRow: ContactCred;
beforeAll(async () => {
  alice = await createKeypairCred(await genKey("Alice"));
  bob = await createKeypairCred(await genKey("Bob"));
  aliceRow = newContact("Alice", (await readCertificate(alice.publicKey)).getFingerprint(), alice.publicKey);
  bobRow = newContact("Bob", (await readCertificate(bob.publicKey)).getFingerprint(), bob.publicKey);
});

describe("private contacts", () => {
  it("uses safe row IDs and separate full fingerprints", () => {
    expect(Number.isSafeInteger(alice.id)).toBe(true);
    expect(displayFingerprint(aliceRow.address).replaceAll(" ", "")).toEqual(aliceRow.address.toUpperCase());
  });
  it("reads legacy compact keys", async () => {
    expect((await importPrivateKey(reformatKey(alice.privateKey))).getFingerprint()).toBe(aliceRow.address);
    expect((await importPublicKey(reformatKey(bob.publicKey))).getFingerprint()).toBe(bobRow.address);
  });
  it("rejects private keys, multiple blocks, malformed input and oversized keys", async () => {
    for (const text of [alice.privateKey, alice.publicKey + bob.publicKey, "invalid", " ".repeat(131073) + bob.publicKey])
      await expect(readCertificate(text)).rejects.toThrow();
  });
  it("binds the fingerprint to the actual certificate", async () => {
    await expect(readCertificate(alice.publicKey, bobRow.address)).rejects.toThrow();
  });
  it("rejects misleading contact labels", () => {
    for (const label of ["", "  ", "name\n", "A\u202eB", "x".repeat(101)])
      expect(() => newContact(label, bobRow.address, bob.publicKey)).toThrow();
  });
  it("keeps unrelated historical contacts outside the trusted book", () => {
    expect(phonebook([{ ...aliceRow, method: "email" }])).toEqual([]);
  });
  it("prevents a second copy of a key under an alias or conflicting ID", () => {
    const rows: Cred[] = [];
    appendContact(rows, aliceRow);
    expect(() => appendContact(rows, { ...aliceRow, name: "Alias", id: 75 })).toThrow();
    expect(() => appendContact(rows, { ...bobRow, id: aliceRow.id })).toThrow();
  });
  it("cannot insert a pre-trusted contact", () => {
    expect(() => appendContact([], changeTrust(bobRow, "verified"))).toThrow();
  });
  it("refuses stale decisions and key substitution", () => {
    const trusted = changeTrust(aliceRow, "verified");
    const revoked = changeTrust(trusted, "untrusted");
    const rows = [aliceRow, trusted];
    appendContact(rows, revoked, trusted);
    expect(() => currentContact(rows, trusted)).toThrow();
    expect(() => appendContact(rows, changeTrust(trusted, "verified"), trusted)).toThrow();
    expect(() => appendContact(rows, { ...changeTrust(revoked, "verified"), address: bobRow.address }, revoked)).toThrow();
    expect(phonebook(rows)[0].trust).toBe("untrusted");
  });
  it("keeps an untrusted certificate and handles deletes in revision order", () => {
    const removed = changeTrust(aliceRow, "untrusted");
    expect(phonebook([removed, aliceRow])[0].certificate).toBe(alice.publicKey);
    expect(phonebook([changeTrust(removed, "deleted"), removed, aliceRow])).toEqual([]);
  });
  it("never auto-verifies a retained key after a conflict", () => {
    const trusted = changeTrust(aliceRow, "verified");
    expect(phonebook([resolveContact(trusted)])[0].trust).toBe("untrusted");
    expect(phonebook([resolveContact(changeTrust(trusted, "deleted"))])).toEqual([]);
  });
  it("rejects invalid trust states", () => {
    expect(() => contactData({ ...aliceRow, additionalInfo: JSON.stringify({ trust: "yes", certificate: alice.publicKey }) })).toThrow();
  });
});

describe("OpenPGP with saved contacts", () => {
  it("blocks new sends both before verification and after withdrawal", async () => {
    for (const trust of ["untrusted", "unverified", "deleted"] as const)
      await expect(contactMessage(contactData(changeTrust(bobRow, trust)), alice, "private", true)).rejects.toThrow();
  });
  it("allows checking an earlier signed message after removing trust", async () => {
    const sent = await contactMessage(contactData(changeTrust(bobRow, "verified")), alice, "hello", true);
    expect(sent).not.toContain("hello");
    expect(await contactMessage(contactData(changeTrust(aliceRow, "untrusted")), bob, sent, false)).toBe("hello");
    await expect(contactMessage(contactData(bobRow), bob, sent, false)).rejects.toThrow();
    await expect(contactMessage(contactData(aliceRow), alice, sent, false)).rejects.toThrow();
  });
  it("withholds unsigned plaintext", async () => {
    const ciphertext = await encrypt({ message: await createMessage({ text: "private" }), encryptionKeys: await readKey({ armoredKey: bob.publicKey }) });
    await expect(contactMessage(contactData(aliceRow), bob, ciphertext, false)).rejects.toThrow();
  });
});
