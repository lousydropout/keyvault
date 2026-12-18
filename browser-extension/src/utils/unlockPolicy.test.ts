import { expect, it } from "bun:test";
import { duration, sessionField, validGrant } from "./unlockPolicy";

for (const [value, hours] of [["hour", 1], ["day", 24], ["week", 168], ["month", 720]] as const) {
  it("uses a fixed deadline and rejects clock rollback for " + value, () => {
    const start = 1000;
    expect(duration(value)).toBe(hours * 3600000);
    expect(validGrant(value, start, start - 1)).toBe(false);
    expect(validGrant(value, start, start + hours * 3600000 - 1)).toBe(true);
    expect(validGrant(value, start, start + hours * 3600000)).toBe(false);
    expect(validGrant(value, NaN)).toBe(false);
    expect(sessionField(value)).toBeNull();
  });
}
it("keeps browser-only and screen lock grants separate from persistent keys", () => {
  expect(sessionField("screen")).not.toBe(sessionField("browser"));
  expect(validGrant("browser", Date.now())).toBe(false);
  expect(validGrant("idle", Date.now())).toBe(false);
  expect(validGrant("device", 0)).toBe(true);
});
