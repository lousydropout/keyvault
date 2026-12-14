// Single-vault loopback service. Only load a policy received directly from
// the unlocked extension. Never accept a policy from an HTTP request or DB.
import { createClient } from "@libsql/client/web";
import { pinPolicy } from "../shared/signing";
import { cacheHandler } from "./http";
import { stagingClient } from "./staging";
import { TursoCache } from "./turso";

const [, , path, mode] = Bun.argv;
if (!path || (mode !== "--synthetic-staging" && mode !== "--configured"))
  throw new Error("Usage: bun cache/serve.ts POLICY_FILE --synthetic-staging|--configured");
const { origin, signed } = await Bun.file(path).json();
if (!/^(chrome|moz)-extension:\/\/[a-z0-9-]+$/.test(origin))
  throw new Error("Expected an extension origin");
const { vault, publicKey } = signed.policy;
const policy = await pinPolicy({ vault, publicKey, epoch: 1, revision: 1, tenant: "personal" }, signed);
if (policy.publicRead !== false) throw new Error("Expected private reads");

function configuredClient() {
  const url = Bun.env.TURSO_DATABASE_URL;
  const authToken = Bun.env.TURSO_AUTH_TOKEN;
  if (!url || !/^(libsql|https):\/\/[\w.-]+\.turso\.io\/?$/.test(url) || !authToken)
    throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN on the host");
  return createClient({ url, authToken });
}

const cache = new TursoCache(mode === "--synthetic-staging" ? await stagingClient() : configuredClient());
await cache.initialize();
const server = Bun.serve({
  hostname: "127.0.0.1", port: 8787, maxRequestBodySize: 1024 * 1024,
  fetch: cacheHandler(cache, origin, () => policy),
});
console.log("Listening at " + new URL("/sync", server.url).href);
