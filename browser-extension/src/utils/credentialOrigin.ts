/** A legacy hostname may have lost a subdomain, scheme or port. Require the
 * user to supply an explicit HTTPS URL before offering automatic fill. */
export function credentialOrigin(url?: string): string | null {
  if (!url || !/^https:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch { return null; }
}
