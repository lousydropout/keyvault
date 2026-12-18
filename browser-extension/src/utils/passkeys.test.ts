import { expect, it } from "bun:test";
import { createHash, createPublicKey, verify } from "node:crypto";
import { decode } from "cborg";
import { createPasskey, isPasskey, matchesRequest, parsePasskeyRequest, signPasskey } from "./passkeys";
import { createNewPasswordCred, deletePasswordCred, encryptEntries, decryptEntries, updatePasswordCred,
  isPasswordCred, prunePendingCreds } from "./credentials";
import { generateKey } from "./encryption";
import { parseOtp } from "./otp";
import { credentialsToCSV, encryptLoginBackup, decryptAndParseCSV } from "./csv";

const origin = "https://login.example.com:8443";
const input = {
  kind: "create", rpId: "example.com", ids: [], challenge: Buffer.alloc(32, 1).toString("base64url"),
  es256: true, userHandle: "AQI", username: "alice", credProps: true,
};
const bytes = (text: string) => Buffer.from(text, "base64url");
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest();

async function register() {
  const request = parsePasskeyRequest(input, origin);
  if (request.kind !== "create") throw new Error();
  return createPasskey(request, true);
}

it("enforces an HTTPS RP boundary, public and private suffixes and canonical binary inputs", () => {
  expect(parsePasskeyRequest({ ...input, rpId: undefined }, origin).rpId).toBe("login.example.com");
  for (const [rpId, site] of [["example.com", "https://notexample.com"], ["example.com", "http://example.com"],
    ["co.uk", "https://victim.co.uk"], ["github.io", "https://victim.github.io"], ["com", origin],
    ["127.0.0.1", "https://127.0.0.1"], ["example.com:8443", origin], ["example.com/", origin]]) {
    expect(() => parsePasskeyRequest({ ...input, rpId }, site)).toThrow();
  }
  for (const invalid of [{ challenge: "QQ" }, { ids: ["!"] }, { ids: null }, { es256: false },
    { userHandle: "" }, { userHandle: "a".repeat(88) }, { username: null }]) {
    expect(() => parsePasskeyRequest({ ...input, ...invalid }, origin)).toThrow();
  }
});

it("produces a discoverable ES256 registration and a verifiable, challenge-bound assertion", async () => {
  const { passkey, response } = await register();
  expect(isPasskey(passkey)).toBe(true);
  expect(response.extensions.credProps?.rk).toBe(true);
  expect(JSON.stringify(response)).not.toContain(passkey.privateKey);
  expect(JSON.parse(bytes(response.clientDataJSON).toString())).toEqual({
    type: "webauthn.create", challenge: input.challenge, origin, crossOrigin: false,
  });
  const attestation = decode(bytes(response.attestationObject));
  expect(attestation.fmt).toBe("none");
  expect(attestation.attStmt).toEqual({});
  const auth = Buffer.from(attestation.authData);
  expect(auth).toEqual(bytes(response.authenticatorData));
  expect(auth.subarray(0, 32)).toEqual(hash(input.rpId));
  expect(auth[32]).toBe(0x4d);
  expect(auth.readUInt16BE(53)).toBe(32);
  expect(auth.subarray(55, 87)).toEqual(bytes(response.id));
  const cose = decode(auth.subarray(87), { useMaps: true });
  expect([cose.get(1), cose.get(3), cose.get(-1)]).toEqual([2, -7, 1]);
  const key = createPublicKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", x: Buffer.from(cose.get(-2)).toString("base64url"),
    y: Buffer.from(cose.get(-3)).toString("base64url"),
  } });
  expect(key.export({ format: "der", type: "spki" })).toEqual(bytes(response.publicKey));

  const get = parsePasskeyRequest({ ...input, kind: "get" }, origin);
  if (get.kind !== "get") throw new Error();
  const signed = await signPasskey(get, passkey, true);
  const presence = await signPasskey(get, passkey);
  expect(bytes(presence.authenticatorData)[32]).toBe(0x09);
  await expect(signPasskey({ ...get, requireVerification: true }, passkey)).rejects.toThrow();
  expect(signed.id).toBe(response.id);
  expect(signed.userHandle).toBe(input.userHandle);
  expect(JSON.stringify(signed)).not.toContain(passkey.privateKey);
  const data = bytes(signed.authenticatorData);
  expect(data.subarray(0, 32)).toEqual(hash(input.rpId));
  expect([...data.subarray(32)]).toEqual([0x0d, 0, 0, 0, 0]);
  const message = Buffer.concat([data, hash(bytes(signed.clientDataJSON))]);
  expect(verify("sha256", message, key, bytes(signed.signature))).toBe(true);
  message[42] ^= 1;
  expect(verify("sha256", message, key, bytes(signed.signature))).toBe(false);
  expect(matchesRequest(parsePasskeyRequest(input, origin), passkey)).toBe(false);
  expect(matchesRequest(parsePasskeyRequest({ ...input, ids: [passkey.id] }, origin), passkey)).toBe(true);
  await expect(signPasskey({ ...get, ids: ["AQI"] }, passkey)).rejects.toThrow();
  await expect(signPasskey({ ...get, rpId: "other.com" }, passkey)).rejects.toThrow();
});

it("preserves both factors through edits and legacy encryption without copying them to tombstones or CSV", async () => {
  const { passkey } = await register();
  const otp = parseOtp("JBSWY3DPEHPK3PXP", "hotp");
  const login = createNewPasswordCred({ url: origin, username: "alice", password: "password", description: "", otp, passkeys: [passkey] });
  const changed = updatePasswordCred(login, { password: "new" });
  expect(changed).toMatchObject({ otp, passkeys: [passkey] });
  const stripped = updatePasswordCred(changed, { otp: undefined, passkeys: [] });
  const deleted = deletePasswordCred(login);
  expect(isPasswordCred(stripped)).toBe(true);
  expect(isPasswordCred({ ...login, otp: { ...otp, counter: "-1" } })).toBe(false);
  expect(isPasswordCred({ ...login, passkeys: [passkey, passkey] })).toBe(false);
  expect(isPasswordCred({ ...deleted, passkeys: [passkey] })).toBe(false);
  for (const secret of [otp.secret, passkey.privateKey]) {
    expect(credentialsToCSV([login])).not.toContain(secret);
    expect(JSON.stringify([stripped, deleted])).not.toContain(secret);
  }
  const key = await generateKey();
  const removed = { ...login, id: login.id + 1, username: "removed" };
  const backup = JSON.stringify(await encryptLoginBackup(key, [login, changed, removed, deletePasswordCred(removed)]));
  expect(backup).not.toContain(passkey.privateKey);
  expect(backup).not.toContain(otp.secret);
  const imported = await decryptAndParseCSV(key, backup);
  if (!imported.success) throw new Error(imported.error);
  expect(imported.credentials).toHaveLength(1);
  expect(imported.credentials[0]).toMatchObject({ username: "alice", password: "new", otp, passkeys: [passkey] });
  expect(imported.credentials[0].id).not.toBe(login.id);
  expect((await decryptAndParseCSV(await generateKey(), backup)).success).toBe(false);
  const records = [login, changed, stripped, deleted];
  const encrypted = await encryptEntries(key, records);
  expect((await decryptEntries(key, [encrypted])).credentials).toEqual(records);
  expect(prunePendingCreds([{ ...login, otp: undefined }], [login])).toEqual([login]);
});
