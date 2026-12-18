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

// Maps belong only to the saved HTTPS origin. A legacy bare hostname
// represents its own default HTTPS port, regardless of broader suggestions.
export function mappingOrigin(url: string) {
  return credentialOrigin(url) ?? (/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(url) ? credentialOrigin("https://" + url) : null);
}

// Linked addresses are exact origins, even when a linked host is a base domain.
export function validLinkedSites(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
    value.every(site => typeof site === "string" && credentialOrigin(site) === site);
}

// A primary login can descend through DNS labels within its registrable
// domain. Check both ends because a child can itself be a hosting boundary.
export function loginMatch(url: string, origin: string | null, linkedSites?: readonly string[]) {
  if (!url || !origin || credentialOrigin(origin) !== origin) return "none";
  const saved = credentialOrigin(url);
  if (saved === origin || linkedSites?.includes(origin)) return "exact";
  const site = new URL(origin);
  const host = saved ? new URL(saved).host : url.toLowerCase();
  if (site.port || !/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return "none";
  if (host === site.hostname) return "host";
  if (!site.hostname.endsWith("." + host)) return "none";
  const options = { allowPrivateDomains: true };
  const parent = parse(host, options);
  return parent.domain && (parent.isIcann || parent.isPrivate) &&
    parse(site.hostname, options).domain === parent.domain ? "host" : "none";
}

export function loginSite(url: string) {
  const origin = credentialOrigin(url);
  const bare = /^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(url);
  const host = origin ? new URL(origin).host : bare ? url.toLowerCase() : null;
  return { key: host ? "host:" + host : "label:" + url, site: host || url || "Login", host };
}

// Display only. Group after filtering and ranking so the first matching login
// determines the position of the group. Never use a group to authorize a fill.
export function groupLogins<T extends { url: string }>(logins: T[]) {
  const groups = new Map<string, { site: string; accounts: T[] }>();
  for (const login of logins) {
    const { key, site } = loginSite(login.url);
    const group = groups.get(key);
    if (group) group.accounts.push(login);
    else groups.set(key, { site, accounts: [login] });
  }
  return groups;
}
