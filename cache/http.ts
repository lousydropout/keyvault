import { InvalidRequest, type CacheStore } from "./branch";
import { verifyRequest, type Policy } from "../shared/signing";

// resolve() returns a host-pinned policy. Never accept a vault key from the request.
export function cacheHandler(cache: CacheStore, origin: string,
  resolve: (tenant: string, vault: string, epoch: number) => Policy | null) {
  if (!origin || origin === "*" || origin === "null") throw new Error("Expected an explicit client origin");
  const seen = new Map<string, number>();
  return async (request: Request) => {
    const headers = {
      "Cache-Control": "no-store", "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST",
    };
    const reject = (status: number) => new Response(null, { status, headers });
    const source = request.headers.get("origin");
    if (source !== null && source !== origin) return reject(403);
    if (new URL(request.url).pathname !== "/sync") return reject(404);
    if (request.method === "OPTIONS") return reject(204);
    if (request.method !== "POST") return reject(405);
    if (request.headers.get("content-type") !== "application/json") return reject(415);
    const body = await request.json().catch(() => null);
    if (!body || typeof body.tenant !== "string" || typeof body.vault !== "string" ||
        !Number.isSafeInteger(body.epoch)) return reject(400);
    const { tenant, vault, epoch, action, records, after, proof } = body;
    const policy = resolve(tenant, vault, epoch);
    if (!policy || policy.tenant !== tenant || policy.vault !== vault || policy.epoch !== epoch) return reject(403);
    if (action === "append") {
      if (!Array.isArray(records) || !records.length || records.length > 128 ||
          records.some((r: unknown) => typeof r !== "string" || r.length > 131072)) return reject(400);
    } else if (action !== "read" || !(after === null || typeof after === "string")) return reject(400);

    if (action === "append" || !policy.publicRead || proof !== undefined) {
      try { await verifyRequest(policy, body, proof); }
      catch { return reject(401); }
      const now = Date.now();
      // Bound nonce retention. Durable operation IDs also make retries
      // idempotent after a restart or on another instance.
      for (const [id, expiry] of seen) if (expiry < now) seen.delete(id);
      if (seen.has(proof.signature)) return reject(409);
      if (seen.size >= 10000) return reject(429);
      if (resolve(tenant, vault, epoch)?.revision !== policy.revision) return reject(403);
      seen.set(proof.signature, proof.time + 60000);
    }
    try {
      if (action === "append") return Response.json({ result: await cache.append(policy, records) }, { headers });
      return Response.json(await cache.read(policy, after), { headers });
    } catch (error) {
      return reject(error instanceof InvalidRequest ? 400 : 503);
    }
  };
}
