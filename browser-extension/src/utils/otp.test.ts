import { describe, it, expect } from "bun:test";
import { createHmac } from "node:crypto";
import { base32nopad } from "@scure/base";
import { advanceHotp, isOtp, otpCode, parseOtp } from "./otp";

const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
describe("authenticator codes", () => {
  it("matches all ten RFC 4226 vectors without advancing on read", async () => {
    let otp = parseOtp("otpauth://hotp/site?secret=" + secret + "&counter=0");
    for (const code of ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"]) {
      expect(await otpCode(otp)).toBe(code);
      expect(await otpCode(otp)).toBe(code);
      otp = advanceHotp(otp);
    }
  });

  it("matches RFC 6238 across algorithms and time boundaries", async () => {
    for (const [algorithm, length, code] of [["SHA1", 20, "94287082"], ["SHA256", 32, "46119246"], ["SHA512", 64, "90693936"]] as const) {
      const key = base32nopad.encode(new TextEncoder().encode("1234567890".repeat(7).slice(0, length)));
      const otp = parseOtp(`otpauth://totp/Example:alice?secret=${key}&algorithm=${algorithm}&digits=8`);
      expect(await otpCode(otp, 59000)).toBe(code);
    }
    const otp = parseOtp("otpauth://totp/Test?secret=" + secret + "&period=60");
    expect(await otpCode(otp, 59999)).toBe("755224");
    expect(await otpCode(otp, 60000)).toBe("287082");
    expect(await otpCode(parseOtp("otpauth://totp/Test?digits=8&secret=" + secret), 1111111109000)).toBe("07081804");
  });

  it("normalizes raw keys and retains full precision through JSON", () => {
    expect(parseOtp(" my====== ")).toEqual({ type: "totp", period: 30, algorithm: "SHA1", digits: 6, secret: "MY" });
    const otp = parseOtp("jbsw y3dp-ehpk3pxp", "hotp", "9007199254740992");
    expect(advanceHotp(JSON.parse(JSON.stringify(otp)))).toMatchObject({ counter: "9007199254740993" });
    expect(() => advanceHotp(parseOtp(secret, "hotp", "18446744073709551615"))).toThrow();
    expect(isOtp({ ...otp, counter: 0 })).toBe(false);
  });

  it("rejects broken keys, ambiguous settings and unsupported parameters", () => {
    for (const text of ["", "A", "MF", "MY=", "aa09", "otpauth://other/key?secret=MY",
      "otpauth://hotp/key?secret=MY", "otpauth://totp/test?counter=0&secret=MY",
      ...["-1", "2.2", "18446744073709551616"].map(n => "otpauth://hotp/a?secret=MY&counter=" + n),
      ...["period=0", "period=1.5", "digits=00", "algorithm=md5", "secret=ME"].map(p => "otpauth://totp/a?secret=MY&" + p)
    ]) expect(() => parseOtp(text)).toThrow();
  });
});

it("computes distinct codes beyond Number precision and preserves a leading zero at the last counter", async () => {
  // Independent Node HMAC-SHA1 calculation with unsigned big-endian uint64 input.
  const large = parseOtp(secret, "hotp", "9007199254740992");
  expect(await otpCode(large)).toBe("860690");
  expect(await otpCode(advanceHotp(large))).toBe("354518");
  const last = parseOtp(secret, "hotp", "18446744073709551615");
  expect(await otpCode(last)).toBe("094451");
  expect(() => advanceHotp(last)).toThrow("exhausted");
});

it("takes type, algorithm and digits from the URI instead of stale editor fields", async () => {
  const otp = parseOtp("otpauth://TOTP/Example?algorithm=sha-1&digits=7&secret=" + secret, "hotp", "999");
  expect(otp).toEqual({ type: "totp", period: 30, digits: 7, algorithm: "SHA1", secret });
  expect(await otpCode(otp, 59000)).toBe("4287082");
  expect(() => advanceHotp(otp)).toThrow();
  expect(parseOtp("otpauth://hotp/Test?counter=00042&secret=" + secret))
    .toMatchObject({ type: "hotp", counter: "42" });
});

it("rejects ambiguous URLs, duplicate decoded parameters and out-of-range periods", () => {
  for (const prefix of ["user@totp", "totp:80", "user:pass@hotp", "[bad"]) {
    expect(() => parseOtp("otpauth://" + prefix + "/x?secret=" + secret)).toThrow();
  }
  for (const suffix of ["#fragment", "&%73ecret=MY", "&period=86401", "&algorithm=constructor", "&digits=9"])
    expect(() => parseOtp("otpauth://totp/Test?secret=" + secret + suffix)).toThrow();
  expect(() => parseOtp("otpauth://hotp/Test?secret=MY&counter=0&period=30")).toThrow();
  expect(parseOtp("otpauth://totp/a?secret=MY&period=86400")).toMatchObject({ period: 86400 });
});

it("refuses to generate codes for malformed settings loaded from a backup", async () => {
  const otp = parseOtp(secret);
  for (const change of [{ digits: 5 }, { secret: "MY=" }, { period: 0 }, { period: 2.5 }, { algorithm: "MD5" }, { algorithm: ["SHA1"] }]) {
    const value = { ...otp, ...change };
    expect(isOtp(value)).toBe(false);
    await expect(otpCode(value as typeof otp)).rejects.toThrow("Invalid OTP settings");
  }
});

it("agrees with an independent issuer at custom periods, backward clock changes and 64-bit counters", async () => {
  const seed = Buffer.from("synthetic interoperability fixture");
  const key = base32nopad.encode(seed);
  for (const algorithm of ["SHA1", "SHA256", "SHA512"]) {
    for (const digits of [6, 7, 8]) {
      const params = "?secret=" + key + "&digits=" + digits + "&algorithm=" + algorithm;
      function issue(counter: bigint) {
        const message = Buffer.alloc(8);
        message.writeBigUInt64BE(counter);
        const digest = createHmac(algorithm, seed).update(message).digest();
        const value = digest.readUInt32BE(digest[digest.length - 1] & 15) & 0x7fffffff;
        return String(value).padStart(digits, "0").slice(-digits);
      }
      const timed = parseOtp("otpauth://totp/Example" + params + "&period=45");
      for (const time of [44_999, 45_000, 135_001, 89_999, 20_000_000_000_000]) {
        expect(await otpCode(timed, time)).toBe(issue(BigInt(Math.floor(time / 45_000))));
      }
      const counter = 2n ** 53n + 1n;
      const hotp = parseOtp("otpauth://hotp/Example" + params + "&counter=" + counter);
      expect(await otpCode(hotp)).toBe(issue(counter));
      expect(await otpCode(advanceHotp(hotp))).toBe(issue(counter + 1n));
    }
  }
});
