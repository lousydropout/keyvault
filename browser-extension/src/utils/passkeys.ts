import { base64urlnopad as base64url } from "@scure/base";
import { encode } from "cborg";
import { parse } from "tldts";
import { credentialOrigin } from "./credentialOrigin";

// The PKCS#8 key belongs only to the encrypted login. Public responses are
// constructed separately and never include the stored credential object.
export type Passkey = {
  id: string;
  rpId: string;
  userHandle: string;
  username: string;
  privateKey: string;
  createdAt: number;
};

type RequestBase = { origin: string; rpId: string; challenge: string; ids: string[]; requireVerification?: boolean };
type CreateRequest = RequestBase & { kind: "create"; userHandle: string; username: string; credProps: boolean };
type GetRequest = RequestBase & { kind: "get" };
export type PasskeyRequest = CreateRequest | GetRequest;

function encoded(value: unknown, min: number, max: number): value is string {
  if (typeof value !== "string" || value.length > 2 * max) return false;
  try {
    const bytes = base64url.decode(value);
    return bytes.length >= min && bytes.length <= max && base64url.encode(bytes) === value;
  } catch { return false; }
}

function validDomain(domain: unknown): domain is string {
  if (typeof domain !== "string" || domain.length > 253 ||
      !domain.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  const parsed = parse(domain, { allowPrivateDomains: true });
  return !parsed.isIp && !!parsed.domain;
}

export function isPasskey(value: unknown): value is Passkey {
  const key = value as Passkey;
  return encoded(key?.id, 32, 32) && validDomain(key.rpId) && encoded(key.userHandle, 1, 64) &&
    typeof key.username === "string" && !!key.username && key.username.length <= 256 &&
    encoded(key.privateKey, 64, 512) && Number.isSafeInteger(key.createdAt);
}

export function isPasskeyList(value: unknown): value is Passkey[] {
  return Array.isArray(value) && value.every(isPasskey) && new Set(value.map(k => k.id)).size === value.length;
}

// Only the isolated top-frame connection supplies origin. Treat every field
// coming from the page (including the RP and credential lists) as untrusted.
export function parsePasskeyRequest(input: unknown, origin: string): PasskeyRequest {
  if (credentialOrigin(origin) !== origin) throw new Error("HTTPS required");
  const host = new URL(origin).hostname;
  const data = input as Record<string, unknown>;
  const rpId = data.rpId === undefined ? host : data.rpId;
  // A parent above a private hosting suffix is outside the tenant's domain.
  const options = { allowPrivateDomains: true };
  if (!validDomain(rpId) || (host !== rpId && (!host.endsWith("." + rpId) ||
      parse(host, options).domain !== parse(rpId, options).domain)))
    throw new Error("Invalid relying party");
  const { kind, challenge, ids, userHandle, username } = data;
  if (!encoded(challenge, 16, 4096) || !Array.isArray(ids) || ids.length > 256 ||
      !ids.every(id => encoded(id, 1, 1023))) throw new Error("Invalid challenge or credential list");
  const base = { origin, rpId, challenge, ids, requireVerification: data.requireVerification === true };
  if (kind === "get") return { ...base, kind };
  if (kind !== "create" || !encoded(userHandle, 1, 64) ||
      typeof username !== "string" || !username || username.length > 256 ||
      data.es256 !== true) throw new Error("Invalid account or unsupported algorithm");
  return { ...base, kind, username, userHandle, credProps: data.credProps === true };
}

export function matchesRequest(request: PasskeyRequest, key: Pick<Passkey, "id" | "rpId">) {
  return key.rpId === request.rpId && (request.ids.includes(key.id) ||
    (request.kind === "get" && request.ids.length === 0));
}

const encoder = new TextEncoder();
const ecdsa = { name: "ECDSA", namedCurve: "P-256" };
const hash = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", data));

function clientData(request: PasskeyRequest) {
  return encoder.encode(JSON.stringify({
    type: "webauthn." + request.kind, challenge: request.challenge,
    origin: request.origin, crossOrigin: false,
  }));
}

// A confirmed click establishes presence. Only fresh verification sets UV.
// No claim of completed backup. Multi-device keys use a zero signature counter.
async function authenticatorData(request: PasskeyRequest, verified: boolean) {
  if (request.requireVerification && !verified) throw new Error("User verification required");
  const rpHash = await hash(encoder.encode(request.rpId));
  const flags = 0x01 | (verified ? 0x04 : 0) | 0x08 | (request.kind === "create" ? 0x40 : 0);
  return new Uint8Array([...rpHash, flags, 0, 0, 0, 0]);
}

export async function createPasskey(request: CreateRequest, verified = false) {
  const pair = await crypto.subtle.generateKey(ecdsa, true, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  // COSE_Key: EC2, ES256, P-256, x, y.
  const cose = encode(new Map<number, number | Uint8Array>([
    [1, 2], [3, -7], [-1, 1], [-2, raw.slice(1, 33)], [-3, raw.slice(33)],
  ]));
  const id = crypto.getRandomValues(new Uint8Array(32));
  const authData = new Uint8Array([
    ...await authenticatorData(request, verified), ...new Uint8Array(16), // anonymous AAGUID
    0, id.length, ...id, ...cose,
  ]);
  const passkey: Passkey = {
    id: base64url.encode(id), rpId: request.rpId, userHandle: request.userHandle, username: request.username,
    privateKey: base64url.encode(new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))),
    createdAt: Date.now(),
  };
  const response = {
    id: passkey.id, clientDataJSON: base64url.encode(clientData(request)),
    authenticatorData: base64url.encode(authData),
    attestationObject: base64url.encode(encode({ fmt: "none", attStmt: {}, authData })),
    publicKey: base64url.encode(new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey))),
    extensions: request.credProps ? { credProps: { rk: true } } : {},
  };
  return { passkey, response };
}

// Web Crypto returns fixed-width r || s. WebAuthn ES256 requires ASN.1 DER.
function derInteger(bytes: Uint8Array) {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  const value = [...bytes.slice(i)];
  if (value[0] & 0x80) value.unshift(0);
  return [0x02, value.length, ...value];
}

export async function signPasskey(request: GetRequest, passkey: Passkey, verified = false) {
  if (!isPasskey(passkey) || !matchesRequest(request, passkey)) throw new Error("No matching passkey");
  const key = await crypto.subtle.importKey("pkcs8", new Uint8Array(base64url.decode(passkey.privateKey)),
    ecdsa, false, ["sign"]);
  const client = clientData(request);
  const authData = await authenticatorData(request, verified);
  const signed = new Uint8Array([...authData, ...await hash(client)]);
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, signed));
  const sequence = [...derInteger(raw.slice(0, 32)), ...derInteger(raw.slice(32))];
  return {
    id: passkey.id, clientDataJSON: base64url.encode(client), authenticatorData: base64url.encode(authData),
    signature: base64url.encode(new Uint8Array([0x30, sequence.length, ...sequence])),
    userHandle: passkey.userHandle, extensions: {},
  };
}
