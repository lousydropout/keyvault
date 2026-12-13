import { Database } from "bun:sqlite";

import { cacheHandler } from "../../../cache/http";
import { SQLiteCache } from "../../../cache/sqlite";

// The parent supplies a short-lived test grant via stdin. Nothing is deployed.
const { origin, scope, token, path } = await Bun.stdin.json();
const db = new Database(path);
const cache = new SQLiteCache(db, 1);
const server = Bun.serve({
  hostname: "127.0.0.1", port: 0, maxRequestBodySize: 1024 * 1024,
  fetch: cacheHandler(cache, origin, supplied => supplied === token ? { tenant: "fixture", ...scope } : null),
});
console.log(new URL("/sync", server.url).href);
