export type Bucket = { kind: "s3"; url: string; region: string };
export type Drive = { kind: "drive"; account: string };
export type Destination = Bucket | Drive;
export const providerName = (target?: Destination) => target?.kind === "s3" ? "S3" : target ? "Google Drive" : "GitHub";
// Positions follow the verification table: primary first, then backups in configuration order.
export const locationLabel = (index: number, backups: number) =>
  index === 0 ? "Primary" : backups === 1 ? "Backup" : "Backup " + index;
export type S3Access = { kind: "s3"; id: string; secret: string; session?: string };
export type DriveAccess = { kind: "drive"; token?: string };
export type CloudAccess = S3Access | DriveAccess;

// Existing GitHub records have no destination. The signed index binds id and
// branch. Object stores use a domain-separated location digest for branch.
export type Repository = { id: number; owner: string; name: string; branch: string; destination?: Destination };
export type FileVersion = { sha: string; text: string };
export type Head = { sha: string; tree: string; index?: string; snapshot?: string; files: Map<string, string> };
export const vaultFile = "keyvault.json";
export const snapshotFile = "keyvault-v1.json";
export const directory = "keyvault-entries";
export const partPath = /^keyvault-entries\/[1-9]\d*(?:-[1-9]\d*\.group)?\.enc$/;
export const maxFileBytes = 6 * 1024 * 1024;

export class StorageError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
export class InvalidVaultFile extends StorageError {}

// A head pins one consistent view. Publish must reject a stale base and
// expose all changes together. Only an uninitialized Git repo has a null head.
export interface VaultStorage {
  verify(repo: Repository): Promise<void>;
  head(repo: Repository): Promise<Head | null>;
  read(repo: Repository, path: string, version: string): Promise<FileVersion>;
  publish(repo: Repository, base: Head, index: string, changes: Map<string, string | null>): Promise<string>;
  write?(repo: Repository, index: string): Promise<string>;
}

export interface ObjectStore {
  latest(): Promise<FileVersion | null>;
  prepareCreate?(): Promise<void>;
  get(id: string): Promise<string>;
  put(body: string): Promise<string>;
  commit(base: string | null, body: string): Promise<string>;
}

export function requireActive(active: () => boolean) {
  if (!active()) throw new StorageError("This vault session has ended.");
}
