import { Database } from "bun:sqlite";
import { cacheHandler } from "../../../cache/http";
import { SQLiteCache } from "../../../cache/sqlite";

// The parent supplies a short-lived test grant via stdin. Nothing is deployed.
const { origin, scope, token, path, hosted } = await Bun.stdin.json();
async function hostedCache() {
  const { TursoCache } = await import("../../../cache/turso");
  const { stagingClient } = await import("../../../cache/staging");
  const store = new TursoCache(await stagingClient(), 1);
  await store.initialize();
  return store;
}

const cache = hosted ? await hostedCache() : new SQLiteCache(new Database(path), 1);
const server = Bun.serve({
  hostname: "127.0.0.1", port: 0, maxRequestBodySize: 1024 * 1024,
  fetch: cacheHandler(cache, origin, supplied => supplied === token ? { tenant: "fixture", ...scope } : null),
});
console.log(new URL("/sync", server.url).href);
