// A setup ID is the fingerprint of an ephemeral recipient public key. The
// browser never sends a vault key to the native host or the owner CLI.
export const setupLifetime = 300_000;
export const setupId = /^[0-9a-f]{32}$/;
export const awsRegion = /^(?:us|eu|ap|ca|sa|af|me|il|mx)-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-[1-9]\d?$/;
export type SetupEndpoint = { role: "s3"; id: string; until: number; publicKey: string };
export type S3Offer = { account: string; bucket: string; region: string; id: string; secret: string; proof: string; pending?: true };

export function setupEndpoint(value: unknown): SetupEndpoint {
  const e = value as SetupEndpoint;
  if (!e || e.role !== "s3" || typeof e.id !== "string" || !setupId.test(e.id) ||
      !Number.isSafeInteger(e.until) || e.until <= Date.now() || e.until > Date.now() + setupLifetime ||
      typeof e.publicKey !== "string" || !/^[A-Za-z0-9+/]{560,570}={0,2}$/.test(e.publicKey)) throw Error("Invalid setup");
  return { role: "s3", id: e.id, until: e.until, publicKey: e.publicKey };
}

export function validateOffer(value: unknown): S3Offer {
  const item = value as S3Offer;
  if (!item || ![item.account, item.bucket, item.region, item.id, item.secret, item.proof].every(v => typeof v === "string") ||
      !/^\d{12}$/.test(item.account) || !/^keyvault-[0-9a-f]{24}$/.test(item.bucket) ||
      !awsRegion.test(item.region) || !/^AKIA[A-Z0-9]{16}$/.test(item.id) ||
      !/^[a-zA-Z0-9+/]{40}$/.test(item.secret) || !setupId.test(item.proof)) throw Error("Invalid S3 setup");
  if (item.pending !== undefined && item.pending !== true) throw Error("Invalid delivery mode");
  return item;
}

export const awsUrl = (item: Pick<S3Offer, "region" | "bucket">) => `https://${item.bucket}.s3.${item.region}.amazonaws.com`;
const algorithm = { name: "RSA-OAEP", hash: "SHA-256" };
const encode = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const params = (e: SetupEndpoint) => ({
  name: algorithm.name,
  label: new TextEncoder().encode("keyvault/s3/setup/v1/" + e.id + "/" + e.until),
});

async function fingerprint(spki: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spki));
  return Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function newSetup() {
  const pair = await crypto.subtle.generateKey({
    ...algorithm, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]),
  }, false, ["encrypt", "decrypt"]);
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const self: SetupEndpoint = { role: "s3", id: await fingerprint(spki), publicKey: encode(spki), until: Date.now() + setupLifetime };
  return {
    self,
    async open(cipher: unknown) {
      setupEndpoint(self);
      if (typeof cipher !== "string" || !/^[a-zA-Z0-9+/]{512}$/.test(cipher)) throw Error("Invalid packet");
      const plain = await crypto.subtle.decrypt(params(self), pair.privateKey, decode(cipher));
      try { return validateOffer(JSON.parse(new TextDecoder().decode(plain))); }
      finally { new Uint8Array(plain).fill(0); }
    },
  };
}

export async function setupSender(expectedId: string, hello: unknown) {
  const endpoint = setupEndpoint(hello);
  const spki = decode(endpoint.publicKey).buffer;
  if (endpoint.id !== expectedId || await fingerprint(spki) !== expectedId) throw Error("Wrong browser");
  const key = await crypto.subtle.importKey("spki", spki, algorithm, false, ["encrypt"]);
  if (key.algorithm.name !== "RSA-OAEP" || (key.algorithm as RsaKeyAlgorithm).modulusLength !== 3072) throw Error("Invalid key");
  return async (item: S3Offer) => {
    setupEndpoint(endpoint);
    const plain = new TextEncoder().encode(JSON.stringify(validateOffer(item)));
    try { return encode(await crypto.subtle.encrypt(params(endpoint), key, plain)); }
    finally { plain.fill(0); }
  };
}
