import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client/web";

// Only the local test service reads this file. Never forward it to browser code.
export async function stagingClient() {
  const path = join(homedir(), ".config/keyvault/turso-staging.env");
  if ((await stat(path)).mode & 0o077) throw new Error("Staging credentials must be private");
  const fields = new Map((await readFile(path, "utf8")).trim().split(/\r?\n/).map(line => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1)] as const;
  }));
  const url = fields.get("TURSO_DATABASE_URL");
  const authToken = fields.get("TURSO_AUTH_TOKEN");
  if (!url || !/^(libsql|https):\/\/keyvault-staging-[\w.-]+\.turso\.io\/?$/.test(url) || !authToken)
    throw new Error("Expected a keyvault-staging database and token");
  return createClient({ url, authToken });
}
