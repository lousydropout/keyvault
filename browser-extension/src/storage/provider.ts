import { requireHostAccess } from "./http";
import { s3 } from "./s3";
import { github } from "../github/api";
import type { Keys } from "../sync/browserSync";
import { objects } from "./objects";
import { StorageError, type CloudAccess, type Repository, type VaultStorage } from "./types";

export type Access = string | CloudAccess;
export { grant } from "./http";

export async function provider(repo: Repository, access: Access, keys: Keys, active: () => boolean): Promise<VaultStorage> {
  const target = repo.destination;
  if (!target && typeof access === "string") return github(access, active);
  if (target && typeof access !== "string") {
    if (target.kind !== "s3") throw new StorageError("This preview provider is unavailable. Your remote files remain in place.");
    await requireHostAccess(target.url);
    if (access.kind === "s3")
      return objects(s3(target, access, active), target, keys.key, active);
  }
  throw new StorageError("Choose credentials for the original storage provider.");
}
