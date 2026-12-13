import { StorageSetter, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import {
  exportCryptoKey,
  generateKey,
  importCryptoKey,
} from "@/utils/encryption";
import { useEffect, useState } from "react";

export function useCryptoKeyManager(): [
  JsonWebKey | null,
  StorageSetter<JsonWebKey | null>,
  CryptoKey | null,
  () => Promise<void>,
  boolean
] {
  const [jwk, setJwk, loaded] = useBrowserStoreLocal<JsonWebKey | null>("jwk", null);
  const [imported, setImported] = useState<{ jwk: JsonWebKey; key: CryptoKey } | null>(null);

  const generateKeyHandler = async () => {
    const key = await generateKey(); // Generate the key
    const jwk = await exportCryptoKey(key); // Export the key to JWK for storage
    await setJwk(jwk);
  };

  useEffect(() => {
    let cancelled = false;
    setImported(null);
    const setKey = async () => {
      if (jwk) {
        const key = await importCryptoKey(jwk); // Import the key from JWK to get a CryptoKey object
        if (!cancelled) setImported({ jwk, key });
      }
    };
    void setKey().catch(() => { if (!cancelled) setImported(null); });
    return () => { cancelled = true; };
  }, [jwk]); // Re-run this effect if the JWK changes

  // Return the CryptoKey object and the handler function to allow generating a new key
  return [jwk, setJwk, imported?.jwk === jwk ? imported.key : null, generateKeyHandler, loaded];
}
