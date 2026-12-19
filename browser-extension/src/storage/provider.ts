import { requireHostAccess } from "./http";
import { google } from "./drive";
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
    await requireHostAccess(target.kind === "s3" ? target.url : undefined);
    if (target.kind === "s3" && access.kind === "s3")
      return objects(s3(target, access, active), target, keys.key, active);
    if (target.kind === "drive" && access.kind === "drive")
      return objects(google(access, active).store(target.account, keys.scope.vault), target, keys.key, active);
  }
  throw new StorageError("Choose credentials for the original storage provider.");
}
