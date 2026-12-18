import { parse } from "tldts";

/** Return only explicit HTTPS origins. Bare hosts are handled separately for manual fill. */
export function credentialOrigin(url?: string): string | null {
  if (!url || !/^https:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch { return null; }
}

// Only a registrable base (including private suffix rules) can suggest
// another host. Label the actual target on that button, including for
// historical bare hostnames where the original scheme and port were lost.
export function loginMatch(url: string, origin: string | null) {
  if (!url || !origin || credentialOrigin(origin) !== origin) return "none";
  const saved = credentialOrigin(url);
  if (saved === origin) return "exact";
  const site = new URL(origin);
  const host = saved ? new URL(saved).host : url.toLowerCase();
  if (site.port || !/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return "none";
  if (host === site.hostname) return "host";
  if (!site.hostname.endsWith("." + host)) return "none";
  const options = { allowPrivateDomains: true };
  const base = parse(host, options);
  return (base.isIcann || base.isPrivate) && base.domain === host &&
    parse(site.hostname, options).domain === host ? "host" : "none";
}
