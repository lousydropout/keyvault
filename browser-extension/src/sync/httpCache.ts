import { parseEnvelope } from "../../../shared/wire";
import { serialize, type Cache, type Envelope, type Scope } from "./protocol";

export function httpCache(endpoint: string, token: () => Promise<string>): Cache {
  const url = new URL(endpoint);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1"))
    throw new Error("Cache requires HTTPS or loopback");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/sync")
    throw new Error("Invalid cache endpoint");
  async function request(scope: Scope, body: object) {
    const response = await fetch(url, {
      method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + await token() },
      body: JSON.stringify({ ...body, vault: scope.vault, epoch: scope.epoch }),
    });
    if (!response.ok) throw new Error("Cache request failed (" + response.status + ")");
    return response.json();
  }
  return {
    async append(scope: Scope, branch: Envelope[]) {
      const { result } = await request(scope, { action: "append", records: branch.map(serialize) });
      if (result !== "stored" && result !== "conflict") throw new Error("Invalid cache acknowledgement");
      return result;
    },
    async read(scope, after) {
      const page = await request(scope, { action: "read", after });
      if (!Array.isArray(page.records) || page.records.length > 32 || typeof page.more !== "boolean")
        throw new Error("Invalid cache page");
      const records: Envelope[] = page.records.map(parseEnvelope);
      if (page.cursor !== (records.length ? records[records.length - 1].id : after))
        throw new Error("Invalid cache cursor");
      return { records, more: page.more, cursor: page.cursor };
    },
  };
}
