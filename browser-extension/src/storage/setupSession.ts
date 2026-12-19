import { createSelection } from "@/components/solidStore";
import { openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import { StorageError } from "./types";

export type SetupProps = { moving: boolean; cancel: () => void };

// Only moving an existing vault needs access to the local key file.
export function createSetupBackup(moving: boolean, candidate: () => VaultBackup | undefined) {
  if (!moving) return candidate;
  return createSelection("jwk", null as VaultBackup | null, backup => backup).value;
}

export async function readBackup(file: File, active: () => boolean): Promise<VaultBackup> {
  if (file.size > 16384) throw new StorageError("Choose a Keyvault backup file.");
  const parsed = JSON.parse(await file.text());
  if (!active()) throw new StorageError("Setup closed.");
  await openVaultKeys(parsed, active);
  return parsed;
}

export async function readCheckpoint(file?: File) {
  if (file && file.size > 16384) throw new StorageError("Choose a Keyvault checkpoint file.");
  return file?.text();
}
