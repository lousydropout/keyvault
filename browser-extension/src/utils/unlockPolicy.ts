export const intervals = {
  idle: "After 5 minutes of inactivity",
  hour: "Hourly",
  day: "Daily",
  week: "Weekly",
  month: "Monthly (30 days)",
  browser: "After browser restart",
  screen: "On screen lock or browser restart",
} as const;
export type Frequency = keyof typeof intervals | "device";
export const idleTimeout = 5 * 60_000;
export const screenGrant = "keyvaultScreenUnlock";
export const browserGrant = "keyvaultBrowserUnlock";
const hour = 3_600_000;
const durations = { hour, day: 24 * hour, week: 168 * hour, month: 720 * hour };

export function duration(policy: Frequency) {
  return Object.prototype.hasOwnProperty.call(durations, policy) ? durations[policy as keyof typeof durations] : 0;
}

export function validGrant(policy: Frequency, start: number, now = Date.now()) {
  return policy === "device" || (duration(policy) > 0 && Number.isSafeInteger(start) &&
    start <= now && now - start < duration(policy));
}

export function sessionField(policy: Frequency) {
  return policy === "screen" ? screenGrant : policy === "browser" ? browserGrant : null;
}
