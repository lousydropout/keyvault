import { describe, expect, it } from "bun:test";
import { credentialOrigin } from "./credentialOrigin";
import { createNewPasswordCred, assertLoginRevision } from "./credentials";
import { decrypt, encrypt } from "./encryption";
import { parseOtp } from "./otp";
import {
  addPart, duplicates, exportAuthenticators, importAuthenticators, loginEntry, parseTransfer,
  planTransfer, setupLink, type Entry,
} from "./otpTransfer";

const secret = "JBSWY3DPEHPK3PXP";
const login = createNewPasswordCred({ url: "https://example.test/path?token=private", username: "Zoë + test",
  password: "private", description: "private note" });
const item = loginEntry({ ...login, otp: parseOtp(secret) });
const google = "otpauth-migration://offline?data=";
// Synthetic OtpParameters with a ten-byte secret, name alex and issuer HQ.
const account = [10,10,49,50,51,52,53,54,55,56,57,48,18,4,97,108,101,120,26,2,72,81];
const wrap = (bytes: number[]) => google + encodeURIComponent(btoa(String.fromCharCode(...bytes)));
const payload = (options: number[], fields = [16,1,24,1]) => wrap([10, account.length + options.length, ...account, ...options, ...fields]);
const key = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

describe("setup QR", () => {
  it("round-trips encoded labels, digits, hash and period without URL credentials", () => {
    const custom: Entry = { ...item, otp: { ...item.otp, type: "totp", algorithm: "SHA512", digits: 7, period: 65 } };
    const link = setupLink(custom);
    expect(link).not.toContain("private");
    expect(parseTransfer(link).entries).toEqual([custom]);
  });
  it("preserves a full unsigned HOTP counter", () => {
    const counter = "18446744073709551615";
    const hotp = { ...item, otp: parseOtp(secret, "hotp", counter) };
    expect(parseTransfer(setupLink(hotp)).entries).toEqual([hotp]);
  });
  it("extracts the provider from a label without an issuer parameter", () => {
    expect(parseTransfer("otpauth://totp/HQ%3A%20alex?secret=" + secret).entries[0]).toMatchObject({ issuer: "HQ", account: "alex" });
  });
  for (const invalid of ["https://example.test", secret, google, google + "%", google + "AAAA&data=abc",
    "otpauth://hotp/X?secret=" + secret, "otpauth://totp/%00?secret=" + secret]) {
    it("rejects a non-setup or malformed QR", () => expect(() => parseTransfer(invalid)).toThrow());
  }
});

describe("Google Authenticator transfer", () => {
  it("decodes the single account fixture", () => {
    expect(parseTransfer(google + "ChwKCjEyMzQ1Njc4OTASBGFsZXgaAkhRIAEoATACEAEYAShN").entries).toEqual([
      { issuer: "HQ", account: "alex", otp: { type: "totp", secret: "GEZDGNBVGY3TQOJQ", period: 30, digits: 6, algorithm: "SHA1" } },
    ]);
  });
  it("decodes repeated entries and preserves large counters", () => {
    const first = [...account,32,2,40,2,48,1,56,129,128,128,128,128,128,128,16];
    const second = [...account,32,3,48,2];
    const { entries } = parseTransfer(wrap([10,first.length,...first,10,second.length,...second,16,1]));
    expect(entries[0].otp).toMatchObject({ algorithm: "SHA256", digits: 8, type: "hotp", counter: "9007199254740993" });
    expect(entries[1].otp).toMatchObject({ algorithm: "SHA512", digits: 6, type: "totp" });
  });
  it("orders a batch and refuses repeats, size changes and mixed IDs", () => {
    const part = (index: number, id = 42, size = 2) => parseTransfer(payload([48,1], [24,size,32,index,40,id]));
    const initial = [part(1)];
    expect(addPart(initial, part(0)).map(p => p.index)).toEqual([0,1]);
    for (const next of [part(1), part(0,43), part(0,42,3)]) expect(() => addPart(initial, next)).toThrow();
    expect(initial).toHaveLength(1);
  });
  for (const invalid of [wrap([10,100]), wrap([10,128]), wrap([10,...Array(10).fill(255)]), wrap([10,0]),
    payload([48,0]), payload([32,4,48,2]), payload([40,3,48,1]), payload([48,1,48,2]),
    payload([48,2],[16,2]), payload([48,2],[24,0]), payload([48,2],[24,2]), payload([48,1],[24,1,32,1])]) {
    it("rejects invalid fields, truncation or unsupported parameters", () => expect(() => parseTransfer(invalid)).toThrow());
  }
});

describe("transfer decisions", () => {
  it("never turns an untrusted issuer into an autofill origin", () => {
    const [{ next }] = planTransfer([{ ...item, issuer: "https://untrusted.test" }], ["new"], []);
    expect(credentialOrigin(next.url)).toBeNull();
    expect(next).toMatchObject({ password: "", otp: item.otp });
  });
  it("preserves the login and binds writes to the reviewed revision", () => {
    const [{ base, next }] = planTransfer([item], [login], [login]);
    expect(next).toMatchObject({ ...login, otp: item.otp, timestamp: expect.any(Number) });
    expect(() => assertLoginRevision({ ...login, password: "changed" }, base!, next)).toThrow();
  });
  it("blocks a second selection for the same login", () => {
    const other = { ...item, otp: parseOtp("GEZDGNBVGY3TQOJQ") };
    expect(() => planTransfer([item, other], [login, login], [login])).toThrow();
  });
  it("does not overwrite a configured login", () => {
    expect(() => planTransfer([item], [{ ...login, otp: parseOtp("GEZDGNBVGY3TQOJQ") }], [])).toThrow();
  });
  it("skips repeated secrets across files, counter changes or concurrent edits", () => {
    const existing = { ...login, otp: parseOtp(secret, "hotp", "42") };
    const old = { ...item, otp: parseOtp(secret, "hotp", "2") };
    expect(duplicates([old, item], [])).toEqual([false, true]);
    expect(duplicates([old], [existing])).toEqual([true]);
    expect(planTransfer([old], ["skip"], [existing])).toEqual([]);
    expect(() => planTransfer([old], ["new"], [existing])).toThrow();
  });
});

describe("authenticator files", () => {
  it("exports only labels and OTP settings, with a fresh IV each time", async () => {
    const k = await key();
    const source = { ...item, ...login, otp: { ...item.otp, password: "private" } };
    const file = await exportAuthenticators(k, [source]);
    expect(file.iv).not.toBe((await exportAuthenticators(k, [source])).iv);
    expect(JSON.stringify(file)).not.toContain(secret);
    expect(await decrypt(k, file)).toEqual({ format: file.format, entries: [item] });
    expect(await importAuthenticators(k, JSON.stringify(file))).toEqual([item]);
  });
  it("rejects a wrong key, modified ciphertext and unrelated encrypted payloads", async () => {
    const k = await key();
    const file = await exportAuthenticators(k, [item]);
    await expect(importAuthenticators(await key(), JSON.stringify(file))).rejects.toThrow();
    const fake = { ...file, ciphertext: "AAAA" + file.ciphertext.slice(4) };
    await expect(importAuthenticators(k, JSON.stringify(fake))).rejects.toThrow();
    for (const data of [{ entries: [item] }, { format: file.format, entries: [{ ...item, otp: {} }] }]) {
      const invalid = { ...file, ...await encrypt(k, data) };
      await expect(importAuthenticators(k, JSON.stringify(invalid))).rejects.toThrow();
    }
  });
});
