// Single-vault loopback service. Only load a policy received directly from
// the unlocked extension. Never accept a policy from an HTTP request or DB.
import { Database } from "bun:sqlite";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pinPolicy } from "../shared/signing";
import type { CacheStore } from "./branch";
import { cacheHandler } from "./http";
import { SQLiteCache } from "./sqlite";

const [, , first, second] = Bun.argv;
const local = first === "--local-test";
const mode = local ? first : second;
const path = local ? second ?? join(homedir(), "Downloads", "keyvault-cache-policy.json") : first;
if (!path || (!local && mode !== "--synthetic-staging" && mode !== "--configured"))
  throw new Error("Usage: bun cache/serve.ts --local-test [POLICY_FILE] or bun cache/serve.ts POLICY_FILE --synthetic-staging|--configured");
const file = Bun.file(path);
if (!await file.exists()) throw new Error("Download the sync setup file first. Expected " + path);
const { origin, signed } = await file.json();
if (!/^(chrome|moz)-extension:\/\/[a-z0-9-]+$/.test(origin) || !signed?.policy)
  throw new Error("Use the public sync setup file from Keyvault.");
const { vault, publicKey } = signed.policy;
const policy = await pinPolicy({ vault, publicKey, epoch: 1, revision: 1, tenant: "personal" }, signed);
if (policy.publicRead !== false) throw new Error("Expected private reads");

async function localTestCache(): Promise<CacheStore> {
  // Retain the history across restarts. A linked browser resumes at its last cursor.
  const state = Bun.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  const dir = join(state, "keyvault", "sync-tests");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // pinPolicy verified the signing key as 64 lowercase hex characters.
  const path = join(dir, policy.publicKey + ".sqlite");
  const cache = new SQLiteCache(new Database(path));
  console.log("Local test only. SQLite file saved at " + path);
  return {
    append(grant, records) {
      const result = cache.append(grant, records);
      console.log(result === "stored" ? "Encrypted edit stored." : "Conflicting edit received.");
      return result;
    },
    read(grant, after) {
      const page = cache.read(grant, after);
      console.log("Sync check completed.");
      return page;
    },
  };
}

async function hostedCache(): Promise<CacheStore> {
  const { TursoCache } = await import("./turso");
  const { createClient } = await import("@libsql/client/web");
  function configuredClient() {
    const url = Bun.env.TURSO_DATABASE_URL;
    const authToken = Bun.env.TURSO_AUTH_TOKEN;
    if (!url || !/^(libsql|https):\/\/[\w.-]+\.turso\.io\/?$/.test(url) || !authToken)
      throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN on the host");
    return createClient({ url, authToken });
  }
  const cache = new TursoCache(mode === "--synthetic-staging"
    ? await (await import("./staging")).stagingClient() : configuredClient());
  await cache.initialize();
  return cache;
}

const cache = local ? await localTestCache() : await hostedCache();
const server = Bun.serve({
  hostname: "127.0.0.1", port: 8787, maxRequestBodySize: 1024 * 1024,
  fetch: cacheHandler(cache, origin, () => policy),
});
console.log("Listening at " + new URL("/sync", server.url).href);
