import { expect, it } from "bun:test";
import { unwrapKey } from "../../../shared/vaultCrypto";
import { openVaultKeys } from "../sync/vaultKeys";
import { checkpoint, openHistory } from "./history";

// Public, deterministic examples from docs/papers/mathematics.md, sections 7 and 8.
// Generated separately with Node crypto. Never use these keys or IVs in a vault.
const testBytes = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

it("opens the published snapshot only under its signed repository ID", async () => {
  const keys = await openVaultKeys({
    format: "keyvault-master-v1",
    secret: testBytes,
    publicKey: "e1c2129c75ebeb903ee2c9d5a65748d78cdd18a8f9fb188341efccfae260ae75",
  });
  expect(keys.scope.vault).toBe("214de78b-35cd-4aab-895d-ce0bc135ac90");
  const repo = { owner: "demo", name: "vault", branch: "main", id: 174 };
  const file = JSON.stringify({
    format: "keyvault-github-v1",
    iv: "AAECAwQFBgcICQoL",
    ciphertext: "TfMghKAEp7xJ0KmJw/0TUGu4BRmNF6RtThCMRA==",
    signature: "fa9c7ad039bdb92f4900cc35bf25308af88a1b475b51f702bb0fbd0c8766244c" +
      "16856dcdfd1d365799a11c0a567f02574b1550bdc2493e046a9a17edbd1b1f02",
  });
  expect(file.length).toBe(254);
  const rows = await openHistory(repo, keys, file);
  expect(rows).toEqual([]);
  expect(await checkpoint(rows)).toEqual({
    count: 0,
    digest: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
  });
  await expect(openHistory({ ...repo, id: 175 }, keys, file)).rejects.toThrow();
});

it("recovers the published browser key from its salt and wrapped bytes", async () => {
  const slot = Buffer.from(
    "000102030405060708090a0b0c0d0e0f" +
    "617f61d8bd97d91cf959c14c894d07031cd1d83e781f2ff360d811500567aa1adeb8e0f3df75f19a",
    "hex",
  ).toString("base64");
  const key = await unwrapKey(slot, "public test phrase");
  expect(Buffer.from(await crypto.subtle.exportKey("raw", key)).toString("base64")).toBe(testBytes);
});
