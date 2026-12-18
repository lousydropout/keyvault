import { expect, it } from "bun:test";
import { validFields, type FormField } from "../../../shared/formFields";
import { mappingOrigin } from "./credentialOrigin";
import { createNewPasswordCred, updatePasswordCred, deletePasswordCred, isPasswordCred,
  encryptEntries, decryptEntries, prunePendingCreds } from "./credentials";
import { generateKey } from "./encryption";
import { credentialsToCSV, encryptLoginBackup, decryptAndParseCSV, mergeImportedCredentials } from "./csv";
import { applyDetected, siteTemplate } from "./fieldMappings";

const origin = "https://login.example.org";
const extra: FormField = { label: "Account", role: "text", value: "tenant-secret", target: { id: "account" }, fill: true };
const username: FormField = { label: "IAM user", role: "username", value: "", target: { name: "iam" }, fill: true };
const formFields: FormField[] = [extra, username,
  { label: "Region", role: "select", value: "east", target: { id: "region" }, fill: true },
  { label: "Code", role: "hidden", value: "copy-only", target: {}, fill: false },
  { label: "Remember", role: "checkbox", value: "false", target: { id: "remember" }, fill: true }];
const login = createNewPasswordCred({ url: origin + "/auth", username: "alex", password: "secret", description: "", formFields });

it("preserves extra fields and targets in encrypted logins and backups only", async () => {
  const key = await generateKey();
  const edited = updatePasswordCred(login, { description: "edited" });
  const entry = await encryptEntries(key, [edited]);
  expect((await decryptEntries(key, [entry])).credentials).toEqual([edited]);
  const backup = JSON.stringify(await encryptLoginBackup(key, [login, edited]));
  for (const data of [JSON.stringify(entry), backup, credentialsToCSV([login])])
    expect(data).not.toMatch(/tenant-secret|copy-only|IAM user/);
  const imported = await decryptAndParseCSV(key, backup);
  if (!imported.success) throw Error(imported.error);
  expect(imported.credentials).toHaveLength(1);
  expect(imported.credentials[0]).toMatchObject({ formFields, description: "edited" });
  expect(mergeImportedCredentials([login], imported.credentials)).toHaveLength(0);
});

it("distinguishes tenants even with the same username, and drops mappings on removal", () => {
  const other = { ...login, formFields: [{ ...extra, value: "B" }] };
  expect(mergeImportedCredentials([login], [other])).toHaveLength(1);
  expect(prunePendingCreds([login], [other])).toEqual([other]);
  expect(updatePasswordCred(login, { formFields: [] })).not.toHaveProperty("formFields");
  const deleted = deletePasswordCred(login);
  expect(deleted).not.toHaveProperty("formFields");
  expect(isPasswordCred({ ...deleted, formFields })).toBe(false);
});

it("reuses the newest same-site mapping without retaining values or mutable references", () => {
  const old = { ...login, timestamp: 1, formFields: [username] };
  const template = siteTemplate([old, login], origin);
  expect(template).toEqual(formFields.map(row => ({ ...row, value: "" })));
  template[0].target.id = "edited";
  expect(extra.target.id).toBe("account");
  for (const site of [origin + ":8443", "https://example.org", "https://other.login.example.org", "http://login.example.org"])
    expect(siteTemplate([{ ...login, linkedSites: [site] }], site)).toEqual([]);
  expect(mappingOrigin("LOGIN.example.org")).toBe(origin);
  expect(mappingOrigin("http://login.example.org")).toBeNull();
  expect(mappingOrigin("https://a:b@login.example.org")).toBeNull();
});

it("preserves manual mappings and never imports a value from detection", () => {
  expect(applyDetected([username], [extra, extra, { ...username, target: { id: "replacement" } }]))
    .toEqual([username, { ...extra, value: "" }]);
  expect(applyDetected([], [{ ...username, target: {} }])).toEqual([]);
});

it("rejects invalid roles, targets, values and ambiguous mappings", () => {
  expect(validFields(formFields)).toBe(true);
  for (const fields of [[], null, [extra, extra], [username, { ...username, target: { name: "other" } }],
    [{ ...extra, target: {} }], [{ ...extra, target: { selector: "input" } }], [{ ...username, value: "user" }],
    [{ ...extra, role: "checkbox" }], [{ ...extra, value: "" }], [{ ...extra, role: "script" }],
    [{ ...extra, label: "label\n" }], [{ ...extra, value: "x".repeat(2049) }],
    Array.from({ length: 17 }, (_, i) => ({ ...extra, target: { name: "a" + i } }))])
    expect(isPasswordCred({ ...login, formFields: fields })).toBe(false);
});
