import { signRecord, signRequest, verifyRecord, type Policy, type RequestBody, type Signer } from "../../../shared/signing";
import { serialize, type Cache, type Envelope, type Scope } from "./protocol";

export function httpCache(endpoint: string, policy: Policy, vaultSigner?: Signer): Cache {
  const url = new URL(endpoint);
  if (url.protocol !== "https:" && !(import.meta.env?.MODE !== "chrome" && url.protocol === "http:" && url.hostname === "127.0.0.1"))
    throw new Error("Cache requires HTTPS or loopback");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/sync")
    throw new Error("Invalid cache endpoint");
  async function request(body: RequestBody) {
    const proof = vaultSigner ? await signRequest(policy, vaultSigner, body) : undefined;
    const response = await fetch(url, {
      method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, proof }),
    });
    if (!response.ok) throw new Error("Cache request failed (" + response.status + ")");
    return response.json();
  }
  function destination(scope: Scope) {
    if (scope.vault !== policy.vault || scope.epoch !== policy.epoch) throw new Error("Cache scope mismatch");
    return { tenant: policy.tenant, vault: scope.vault, epoch: scope.epoch };
  }
  return {
    async append(scope: Scope, branch: Envelope[]) {
      const target = destination(scope);
      if (!vaultSigner) throw new Error("Missing vault signer");
      const records = await Promise.all(branch.map(row => signRecord(policy, vaultSigner, serialize(row))));
      const { result } = await request({ ...target, action: "append", records });
      if (result !== "stored" && result !== "conflict") throw new Error("Invalid cache acknowledgement");
      return result;
    },
    async read(scope, after) {
      const page = await request({ ...destination(scope), action: "read", after });
      if (!Array.isArray(page.records) || page.records.length > 32 || typeof page.more !== "boolean")
        throw new Error("Invalid cache page");
      const records: Envelope[] = await Promise.all(page.records.map((record: string) => verifyRecord(policy, record)));
      if (page.cursor !== (records.length ? records[records.length - 1].id : after))
        throw new Error("Invalid cache cursor");
      return { records, more: page.more, cursor: page.cursor };
    },
  };
}
