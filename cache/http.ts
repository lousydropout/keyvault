import { InvalidRequest, type Grant, type CacheStore } from "./branch";

// Authorization is supplied by the host. Each accepted token maps to exactly
// one tenant, vault and epoch. No caller-controlled tenant or database path.
export function cacheHandler(cache: CacheStore, origin: string, authorize: (token: string) => Grant | null) {
  if (!origin || origin === "*" || origin === "null") throw new Error("Expected an explicit client origin");
  return async (request: Request) => {
    const headers = {
      "Cache-Control": "no-store", "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST",
    };
    const reject = (status: number) => new Response(null, { status, headers });
    const source = request.headers.get("origin");
    if (source !== null && source !== origin) return reject(403);
    if (new URL(request.url).pathname !== "/sync") return reject(404);
    if (request.method === "OPTIONS") return reject(204);
    if (request.method !== "POST") return reject(405);
    const match = /^Bearer ([\w.-]{1,4096})$/.exec(request.headers.get("authorization") ?? "");
    const grant = match && authorize(match[1]);
    if (!grant?.tenant || !grant.vault || !Number.isSafeInteger(grant.epoch) || grant.epoch < 1) return reject(401);
    if (request.headers.get("content-type") !== "application/json") return reject(415);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return reject(400);
    try {
      if (body.vault !== grant.vault || body.epoch !== grant.epoch) return reject(403);
      if (body.action === "append") return Response.json({ result: await cache.append(grant, body.records) }, { headers });
      if (body.action === "read" && (body.after === null || typeof body.after === "string"))
        return Response.json(await cache.read(grant, body.after), { headers });
      return reject(400);
    } catch (error) {
      return reject(error instanceof InvalidRequest ? 400 : 503);
    }
  };
}
