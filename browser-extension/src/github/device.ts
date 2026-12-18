import { GitHubError } from "./api";

// The client ID of a registered OAuth app with device flow enabled is public.
// Never embed a client secret in an extension.
export async function authorize(clientId: string, signal: AbortSignal, show: (code: string) => void) {
  async function post(path: string, params: Record<string, string>) {
    const response = await fetch("https://github.com/login/" + path, {
      method: "POST", credentials: "omit", redirect: "error", cache: "no-store", signal,
      headers: { Accept: "application/json" }, body: new URLSearchParams({ client_id: clientId, ...params }),
    });
    if (!response.ok) throw new GitHubError("GitHub sign-in is unavailable. Retry or use a token.");
    return response.json();
  }
  const data = await post("device/code", { scope: "repo" });
  if (!data.device_code || !data.user_code || data.verification_uri !== "https://github.com/login/device" ||
      !Number.isFinite(data.expires_in) || !Number.isFinite(data.interval))
    throw new GitHubError("GitHub device sign-in is unavailable. Use a token or check the OAuth app settings.");
  show(data.user_code);
  let interval = Math.max(5, data.interval);
  const expires = Date.now() + data.expires_in * 1000;
  while (!signal.aborted && Date.now() + interval * 1000 < expires) {
    await new Promise<void>(resolve => {
      const timer = setTimeout(done, interval * 1000);
      function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
      signal.addEventListener("abort", done, { once: true });
    });
    if (signal.aborted) break;
    const result = await post("oauth/access_token", {
      device_code: data.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    if (typeof result.access_token === "string") return result.access_token as string;
    if (result.error === "slow_down") interval += 5;
    else if (result.error !== "authorization_pending") break;
  }
  throw new GitHubError("GitHub sign-in expired or was declined. Try again.");
}
