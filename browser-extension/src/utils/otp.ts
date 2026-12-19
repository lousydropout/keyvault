import { base32nopad } from "@scure/base";

const algorithms = { SHA1: "SHA-1", SHA256: "SHA-256", SHA512: "SHA-512" };
const maxCounter = (1n << 64n) - 1n;

// Keep counters as decimal strings across JSON, MessagePack and browser storage.
export type Otp = {
  secret: string;
  digits: 6 | 7 | 8;
  algorithm: keyof typeof algorithms;
} & ({ type: "totp"; period: number } | { type: "hotp"; counter: string });

function validSecret(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Z2-7]{2,1024}$/.test(value)) return false;
  try { return base32nopad.encode(base32nopad.decode(value)) === value; }
  catch { return false; }
}

export function isOtp(value: unknown): value is Otp {
  const otp = value as Otp;
  if (!validSecret(otp?.secret) || ![6, 7, 8].includes(otp.digits) ||
      typeof otp.algorithm !== "string" || !Object.prototype.hasOwnProperty.call(algorithms, otp.algorithm)) return false;
  if (otp.type === "totp") return Number.isSafeInteger(otp.period) && otp.period > 0 && otp.period <= 86400;
  return otp.type === "hotp" && typeof otp.counter === "string" &&
    /^(0|[1-9]\d{0,19})$/.test(otp.counter) && BigInt(otp.counter) <= maxCounter;
}

export function parseOtp(input: string, rawType: Otp["type"] = "totp", counter = "0"): Otp {
  const text = input.trim();
  let secret = text;
  let type: string = rawType;
  let params = new URLSearchParams();
  if (/^otpauth:/i.test(text)) {
    let uri: URL;
    try { uri = new URL(text); } catch { throw new Error("Invalid otpauth link."); }
    type = uri.hostname.toLowerCase();
    params = uri.searchParams;
    if ((type !== "totp" && type !== "hotp") || uri.port || uri.username || uri.password ||
        uri.hash || [...params.keys()].some(key => params.getAll(key).length > 1) ||
        params.has(type === "hotp" ? "period" : "counter")) {
      throw new Error("Check the authenticator type and link parameters.");
    }
    counter = params.get("counter") ?? "";
    secret = params.get("secret") ?? "";
  }
  const padded = secret.replace(/[\s-]/g, "").toUpperCase();
  secret = padded.replace(/=+$/, "");
  if (!validSecret(secret) || (padded !== secret && padded !== secret.padEnd(Math.ceil(secret.length / 8) * 8, "=")))
    throw new Error("Enter a valid Base32 key or otpauth link.");
  const algorithm = (params.get("algorithm") ?? "SHA1").toUpperCase().replace(/^SHA-/, "SHA");
  const digits = params.get("digits") ?? "6";
  const period = params.get("period") ?? "30";
  if (!/^[678]$/.test(digits) || !/^\d+$/.test(period))
    throw new Error("Use 6–8 digits and a whole number of seconds.");
  const otp = {
    secret, algorithm, digits: Number(digits),
    ...(type === "totp" ? { type, period: Number(period) } : { type, counter: counter.replace(/^0+(?=\d)/, "") }),
  };
  if (!isOtp(otp)) throw new Error("Check the algorithm, time period or HOTP counter.");
  return otp;
}

export function advanceHotp(otp: Otp): Otp {
  if (otp.type !== "hotp" || BigInt(otp.counter) >= maxCounter) throw new Error("Counter exhausted");
  return { ...otp, counter: String(BigInt(otp.counter) + 1n) };
}

// RFC 4226 dynamic truncation. TOTP uses the time step as the moving factor.
export async function otpCode(otp: Otp, now = Date.now()): Promise<string> {
  if (!isOtp(otp)) throw new Error("Invalid OTP settings");
  const counter = otp.type === "hotp" ? BigInt(otp.counter) : BigInt(Math.floor(now / 1000 / otp.period));
  const message = new DataView(new ArrayBuffer(8));
  message.setBigUint64(0, counter);
  const key = await crypto.subtle.importKey("raw", new Uint8Array(base32nopad.decode(otp.secret)),
    { name: "HMAC", hash: algorithms[otp.algorithm] }, false, ["sign"]);
  const digest = new DataView(await crypto.subtle.sign("HMAC", key, message));
  const offset = digest.getUint8(digest.byteLength - 1) & 0xf;
  const number = digest.getUint32(offset) & 0x7fffffff;
  return String(number % (10 ** otp.digits)).padStart(otp.digits, "0");
}
