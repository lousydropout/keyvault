// Called with Bun and the extension's tsconfig. Only the parent test receives
// this synthetic snapshot, its original key and the expected plaintext rows.
import { encrypt } from "../../../browser-extension/src/utils/encryption";
import { sealHistory } from "../../../browser-extension/src/github/history";
import { createVaultBackup, openVaultKeys } from "../../../browser-extension/src/sync/vaultKeys";
import { changeTrust, newContact } from "../../../browser-extension/src/utils/contacts";
import { createKeypairCred, createNewPasswordCred, deletePasswordCred } from "../../../browser-extension/src/utils/credentials";
import { parseOtp } from "../../../browser-extension/src/utils/otp";
import { createPasskey, parsePasskeyRequest } from "../../../browser-extension/src/utils/passkeys";

const backup = await createVaultBackup();
const keys = await openVaultKeys(backup);
const repo = { id: 143, owner: "demo-user", name: "keyvault", branch: "main" };
const url = "https://mapped.example.test";
const request = parsePasskeyRequest({
  kind: "create", ids: [], challenge: Buffer.alloc(32, 1).toString("base64url"), es256: true,
  userHandle: "AQI", username: "mapped-user", credProps: true,
}, url);
if (request.kind !== "create") throw Error();
const { passkey, response } = await createPasskey(request, true);
const login = createNewPasswordCred({
  url, username: request.username, password: "fictional-password", description: "Saved login note 🔑",
  linkedSites: ["https://second.example.test:8443"], passkeys: [passkey],
  formFields: [{ role: "text", label: "Account", value: "tenant-742", target: { id: "account" }, fill: true }],
  otp: parseOtp("JBSWY3DPEHPK3PXP", "hotp", "9007199254740993"),
});
const totp = createNewPasswordCred({
  url: "https://demo.test", username: "demo-login", password: "synthetic-password", description: "",
  otp: parseOtp("otpauth://totp/Example?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=60"),
});
const old = createNewPasswordCred({ url: "https://deleted.test", username: "retired", password: "old", description: "" });
const pair = await createKeypairCred({
  keyId: "legacy", publicKey: "synthetic-public-marker", privateKey: "synthetic-private-marker",
});
const contact = newContact("Previous contact", "b".repeat(40), "-----BEGIN PGP PUBLIC KEY BLOCK-----\nsynthetic");
const rows = [login, totp, old, deletePasswordCred(old), pair, contact, changeTrust(contact, "untrusted")];
const snapshot = await sealHistory(repo, keys, rows);
const unknownTransfer = await encrypt(keys.key, {
  format: "keyvault-logins-future", logins: [login],
  csv: "name,url,username,password,note\na,https://unintended.test,other,should-not-import,note",
});
process.stdout.write(JSON.stringify({ backup, rows, snapshot, publicKey: response.publicKey, unknownTransfer }));
