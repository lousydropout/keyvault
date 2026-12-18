import { base32nopad, base64 } from "@scure/base";
import { createNewPasswordCred, updatePasswordCred, type PasswordCred, type PasswordAdditionCred as Login } from "./credentials";
import { decrypt, encrypt } from "./encryption";
import { isOtp, parseOtp, type Otp } from "./otp";

export type Entry = { issuer: string; account: string; otp: Otp };
export type Part = { id?: bigint; size: number; index: number; entries: Entry[] };
const prefix = "Authenticator · ";
const format = "keyvault-authenticators-v1";
const maxEntries = 1000;
export const maxBackupBytes = 8 * 1024 * 1024;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid authenticator transfer");
}

function label(value: string) {
  check(typeof value === "string" && value.length <= 512 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value));
  return value.trim();
}

function entry(issuer: string, name: string, otp: Otp): Entry {
  const separator = name.indexOf(":");
  if (separator >= 0 && (!issuer || name.slice(0, separator).trim() === issuer)) {
    issuer ||= name.slice(0, separator);
    name = name.slice(separator + 1);
  }
  check(isOtp(otp));
  return { issuer: label(issuer) || "Authenticator", account: label(name) || "Account", otp };
}

// Read the integer and length-delimited fields in Google Authenticator's
// MigrationPayload / OtpParameters. Reject ambiguous or truncated messages.
function* fields(bytes: Uint8Array) {
  let offset = 0;
  function integer() {
    let result = 0n;
    for (let i = 0; i < 10; ++i) {
      const byte = bytes[offset++];
      check(byte !== undefined && (i < 9 || byte <= 1));
      result |= BigInt(byte & 127) << BigInt(i * 7);
      if (!(byte & 128)) return result;
    }
    throw new Error("Invalid integer");
  }
  while (offset < bytes.length) {
    const tag = Number(integer());
    check(tag >= 8 && tag <= 0xffffffff);
    const number = tag >>> 3;
    if ((tag & 7) === 0) {
      yield { number, value: integer() };
    } else {
      check((tag & 7) === 2);
      const length = Number(integer());
      check(length <= bytes.length - offset);
      const value = bytes.subarray(offset, offset + length);
      offset += length;
      yield { number, value };
    }
  }
}

function unpack(bytes: Uint8Array, outer = false) {
  const ints = new Map<number, bigint>();
  const data = new Map<number, Uint8Array>();
  const entries: Entry[] = [];
  for (const { number, value } of fields(bytes)) {
    if (outer && number === 1) {
      check(value instanceof Uint8Array);
      entries.push(googleAccount(value));
    } else if (number <= (outer ? 5 : 7)) {
      if (!outer && number <= 3) {
        check(value instanceof Uint8Array && !data.has(number));
        data.set(number, value);
      } else {
        check(typeof value === "bigint" && !ints.has(number));
        ints.set(number, value);
      }
    }
  }
  return { ints, data, entries };
}

function googleAccount(bytes: Uint8Array): Entry {
  const { ints, data } = unpack(bytes);
  const secret = data.get(1);
  const algorithm = (["SHA1", "SHA1", "SHA256", "SHA512"] as const)[Number(ints.get(4) ?? 0)];
  const digits = ([6, 6, 8] as const)[Number(ints.get(5) ?? 0)];
  const kind = ints.get(6);
  check(secret && algorithm && digits && (kind === 1n || kind === 2n));
  const common = { secret: base32nopad.encode(secret), algorithm, digits };
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  return entry(utf8.decode(data.get(3)), utf8.decode(data.get(2)), kind === 1n
    ? { ...common, type: "hotp", counter: String(ints.get(7) ?? 0n) }
    : { ...common, type: "totp", period: 30 });
}

export function parseTransfer(text: string): Part {
  check(text.length <= 16384);
  const url = new URL(text.trim());
  if (url.protocol === "otpauth:") {
    const item = entry(url.searchParams.get("issuer") ?? "", decodeURIComponent(url.pathname.slice(1)), parseOtp(text));
    return { size: 1, index: 0, entries: [item] };
  }
  check(url.protocol === "otpauth-migration:" && url.host === "offline" &&
    !url.username && !url.password && !url.hash && !url.pathname && url.searchParams.getAll("data").length === 1);
  const encoded = url.searchParams.get("data")!.replace(/ /g, "+");
  const { ints, entries } = unpack(base64.decode(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")), true);
  const size = Number(ints.get(3) ?? 1n);
  const index = Number(ints.get(4) ?? 0n);
  const id = ints.get(5);
  check((ints.get(2) ?? 1n) === 1n && size >= 1 && size <= 100 && index < size &&
    (size === 1 || id !== undefined) && entries.length && entries.length <= maxEntries);
  return { id, size, index, entries };
}

export function addPart(parts: Part[], next: Part) {
  check(parts.every(part => part.id === next.id && part.size === next.size && part.index !== next.index));
  const result = [...parts, next].sort((a, b) => a.index - b.index);
  check(result.reduce((n, part) => n + part.entries.length, 0) <= maxEntries);
  return result;
}

export function loginEntry(login: Pick<Login, "url" | "username" | "otp">): Entry {
  check(login.otp && isOtp(login.otp));
  let issuer = login.url.replace(/^Authenticator · /, "");
  // Keep paths, queries and URL credentials out of QR codes and backups.
  if (/^https?:\/\//i.test(issuer)) issuer = new URL(issuer).hostname;
  return { issuer: label(issuer) || "Authenticator", account: label(login.username) || "Account", otp: login.otp };
}

export function setupLink({ issuer, account, otp }: Entry) {
  const encode = (text: string) => encodeURIComponent(text.replace(/:/g, " "));
  const provider = encode(issuer);
  return "otpauth://" + otp.type + "/" + provider + ":" + encode(account) +
    "?secret=" + otp.secret + "&issuer=" + provider + "&algorithm=" + otp.algorithm +
    "&digits=" + otp.digits + (otp.type === "totp" ? "&period=" + otp.period : "&counter=" + otp.counter);
}

function validate(items: Entry[]) {
  check(Array.isArray(items) && items.length && items.length <= maxEntries);
  return items.map(({ issuer, account, otp }) => {
    check(isOtp(otp) && typeof otp.algorithm === "string");
    const { secret, algorithm, digits } = otp;
    const clean: Otp = otp.type === "totp" ? { secret, algorithm, digits, type: "totp", period: otp.period }
      : { secret, algorithm, digits, type: "hotp", counter: otp.counter };
    return { issuer: label(issuer), account: label(account), otp: clean };
  });
}

export async function exportAuthenticators(key: CryptoKey, entries: Entry[]) {
  const result = { format, ...await encrypt(key, { format, entries: validate(entries) }) };
  check(JSON.stringify(result).length <= maxBackupBytes);
  return result;
}

export async function importAuthenticators(key: CryptoKey, text: string) {
  check(text.length <= maxBackupBytes);
  const file = JSON.parse(text);
  check(file.format === format && typeof file.iv === "string" && file.iv.length === 16 && typeof file.ciphertext === "string");
  const body = await decrypt(key, file) as { format: string; entries: Entry[] };
  check(body.format === format);
  return validate(body.entries);
}

export function duplicates(entries: Entry[], logins: Login[]) {
  const seen = new Set(logins.map(row => row.otp?.secret));
  return entries.map(({ otp }) => {
    const duplicate = seen.has(otp.secret);
    seen.add(otp.secret);
    return duplicate;
  });
}

export type Target = Login | "new" | "skip";

export function planTransfer(entries: Entry[], targets: Target[], current: Login[]) {
  check(entries.length === targets.length);
  const blocked = duplicates(entries, current);
  const linked = new Set<number>();
  return entries.flatMap<{ next: PasswordCred; base?: Login }>(({ issuer, account, otp }, i) => {
    const target = targets[i];
    if (target === "skip") return [];
    check(!blocked[i]);
    if (target === "new") return [{ next: createNewPasswordCred({
      url: prefix + issuer, username: account, password: "", description: "", otp,
    }), base: undefined }];
    check(!linked.has(target.id) && !target.otp);
    linked.add(target.id);
    return [{ next: updatePasswordCred(target, { otp }), base: target }];
  });
}
