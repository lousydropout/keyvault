import { StorageSetter, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { createVaultBackup, openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import { useEffect, useState } from "react";

type Keys = Awaited<ReturnType<typeof openVaultKeys>>;

export function useCryptoKeyManager(): [
  VaultBackup | null,
  StorageSetter<VaultBackup | null>,
  CryptoKey | null,
  () => Promise<string>,
  boolean,
  Keys | null,
] {
  // Keep the protected storage field so old AES JWKs open in place.
  const [backup, setBackup, loaded] = useBrowserStoreLocal<VaultBackup | null>("jwk", null);
  const [imported, setImported] = useState<{ backup: VaultBackup; keys: Keys } | null>(null);

  const generate = async () => {
    const candidate = await createVaultBackup();
    await setBackup(previous => previous ?? candidate);
    return candidate.publicKey;
  };

  useEffect(() => {
    let cancelled = false;
    setImported(null);
    if (backup) {
      void openVaultKeys(backup, () => !cancelled).then(keys => {
        if (!cancelled) setImported({ backup, keys });
      }).catch(() => { if (!cancelled) setImported(null); });
    }
    return () => { cancelled = true; };
  }, [backup]);

  const current = imported?.backup === backup ? imported.keys : null;
  return [backup, setBackup, current?.key ?? null, generate, loaded, current];
}
