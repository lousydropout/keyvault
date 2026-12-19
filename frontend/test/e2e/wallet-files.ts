// Bun helper for the packaged browser tests. All inputs and outputs are synthetic.
// Use the actual mobile file reader and writer, without launching a device.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { encryptedFile, exportExtension, importExtension } from "../../../mobile/src/transfer";
import { createVaultBackup, openVaultKeys } from "../../../browser-extension/src/sync/vaultKeys";
import { decrypt, encrypt } from "../../../browser-extension/src/utils/encryption";
import { createNewPasswordCred, encryptEntries, getCredsByUrl, updatePasswordCred, type PasswordCred } from "../../../browser-extension/src/utils/credentials";

const input = await Bun.stdin.json();
const backup = input.legacy ? await crypto.subtle.exportKey("jwk",
  await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"])) : input.backup;
const { key } = await openVaultKeys(backup);

if (!input.file) {
  const { rows } = input;
  const share = { version: 1, type: 2, id: 73, timestamp: 1300, share: "synthetic-share", for: "fixture",
    secretTitle: "Legacy share", additionalInfo: "" };
  const local = { ...rows[5], id: 74, name: "Only on the original browser", address: "d".repeat(40) };
  const edit = updatePasswordCred(rows[0], { password: "newest synthetic password" });
  const passwordless = createNewPasswordCred({ url: "https://otp-only.test", username: "code-only",
    password: "", description: "", otp: rows[1].otp });
  const pending = [edit, passwordless];
  const chain = [...rows, share];
  const encrypted = [await encryptEntries(key, chain.slice(0, 3)), await encryptEntries(key, chain.slice(3))];
  const wallet = {
    step: 3, jwk: backup, pubkey: "0x" + "1".repeat(40), enabledChainIds: [],
    credsByUrl: getCredsByUrl(chain), encrypteds: encrypted, pendingCreds: pending,
    keypairs: [rows[4]], secretShares: [share], localContactsV1: [local],
  };
  const state = Object.fromEntries(Object.entries(wallet).map(([name, value]) => [name, JSON.stringify(value)]));
  process.stdout.write(JSON.stringify({ backup, state, rows: [...chain, ...pending], logins: [edit, rows[1], passwordless] }));
} else {
  const master = JSON.stringify(backup);
  const file = encryptedFile(input.file, false);
  const wrong = JSON.stringify(await createVaultBackup());
  assert.throws(() => importExtension(file, wrong, "wrong"));
  assert.throws(() => encryptedFile(master, false));
  assert.throws(() => encryptedFile(file, true));
  // Both malformed files carry a perfectly readable CSV. Only the legacy
  // file without a structured payload may use that representation.
  const csv = "name,url,username,password,note\nold,https://old.test,previous,older-format,note";
  const login = input.logins[0];
  const unknown = await encrypt(key, { csv, format: "keyvault-logins-future", logins: [login] });
  const badCounter = await encrypt(key, { csv, format: "keyvault-logins-v1",
    logins: [login, { ...login, id: 7, otp: { ...login.otp, counter: "-1" } }] });
  for (const invalid of [unknown, badCounter])
    assert.throws(() => importExtension(JSON.stringify(invalid), master, "invalid"));
  const old = await encrypt(key, { csv });
  const oldLogins = importExtension(JSON.stringify(old), master, "legacy");
  assert(oldLogins.length === 1 && oldLogins[0].username === "previous" && oldLogins[0].password === "older-format");
  const payload = await decrypt(key, JSON.parse(file)) as { logins: PasswordCred[]; csv: string };
  assert(payload.csv === input.csv, "Plain CSV and compatibility CSV differ");
  const items = importExtension(file, master, "mobile");
  assert.equal(items.length, input.logins.length);
  assert.deepEqual(Object.keys(payload).sort(), ["csv", "format", "logins"]);
  for (const login of input.logins) {
    const { version, id, type, isDeleted, timestamp, ...fields } = login;
    const actual = items.find(row => row.username === login.username)!;
    assert(actual, "Expected current login");
    const { id: mobileId, updated, favorite, ...rest } = actual;
    assert.equal(favorite, false);
    assert(isDeepStrictEqual(fields, rest), "Mobile import changed supported login fields");
    assert(updated >= timestamp);
    assert(isDeepStrictEqual(payload.logins.find(row => row.id === id),
      { version, id, type, isDeleted, timestamp: updated, ...fields }), "Unexpected field in login export");
    assert(mobileId.startsWith("mobile-"));
  }
  for (const marker of ["synthetic-share", "synthetic-private-marker", "Previous contact", "Only on the original browser",
    "Private locations 1792", "example backup location 5281", "data:image/png", "deleted.test", "fictional-password"])
    assert(!JSON.stringify(payload).includes(marker), "Non-login, prior or deleted data in login export");
  for (const marker of ["code-only", "tenant-742", "JBSWY3DPEHPK3PXP", items.find(i => i.passkeys)!.passkeys![0].privateKey])
    assert(!payload.csv.includes(marker), "Structured-only data leaked into the compatibility CSV");
  const account = items.find(row => row.otp?.type === "hotp")!;
  if (account.otp?.type !== "hotp") throw Error("Missing HOTP");
  assert.equal(account.otp.counter, "9007199254740993");
  account.otp.counter = "9007199254740994";
  account.favorite = true;
  account.app = "org.example.demo:" + "a".repeat(64);
  const nonce = () => crypto.getRandomValues(new Uint8Array(12));
  assert.throws(() => exportExtension([...items, { ...account, url: "" }], master, nonce()), /Unsupported login/);
  assert.throws(() => exportExtension([...items, { ...account, description: "one\ntwo" }], master, nonce()), /Unsupported login/);
  const returned = exportExtension(items, master, nonce());
  process.stdout.write(JSON.stringify({ returned, unknown, badCounter, old, wrong: exportExtension(items, wrong, nonce()) }));
}
