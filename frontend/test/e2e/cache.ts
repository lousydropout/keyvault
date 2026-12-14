import { Database } from "bun:sqlite";
import { pinPolicy } from "../../../shared/signing";
import { cacheHandler } from "../../../cache/http";
import { SQLiteCache } from "../../../cache/sqlite";

// The parent supplies the trusted vault public key and signed read policy via stdin. Nothing is deployed.
const { origin, pin, signed, path, hosted } = await Bun.stdin.json();
const policy = await pinPolicy(pin, signed);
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
  fetch: cacheHandler(cache, origin, () => policy),
});
console.log(new URL("/sync", server.url).href);
