import { builtin, maxFields, template, validFields, validTarget, type Detection, type FieldSpec,
  type FormField } from "../../../shared/formFields";
import { mappingOrigin } from "./credentialOrigin";
import { isPasswordAdditionCred, type Cred, type PasswordAdditionCred } from "./credentials";

export function siteTemplate(logins: Cred[], origin: string) {
  const latest = logins.filter(isPasswordAdditionCred)
    .filter(row => mappingOrigin(row.url) === origin && row.formFields && validFields(row.formFields))
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  return latest?.formFields ? template(latest.formFields) : [];
}

export function applyDetected(fields: FormField[], detected: Detection[]) {
  const result = [...fields];
  for (const { role, target, label } of detected) {
    if (!validTarget(target) || result.length >= maxFields) continue;
    const existing = result.findIndex(row => row.role === role && builtin(role));
    if (existing >= 0) continue;
    if (result.some(row => (target.id && target.id === row.target.id) ||
      (!target.id && target.name && target.name === row.target.name) ||
      JSON.stringify(row.target) === JSON.stringify(target))) continue;
    result.push({ role, target, label, value: "", fill: true });
  }
  return result;
}

// Send only descriptors for the probe. Project secrets only for the unique
// matches the isolated script confirms on this step.
export async function fillMapped(login: PasswordAdditionCred, origin: string, tab: number,
  usernameOnly: boolean, current: () => Promise<boolean>) {
  if (mappingOrigin(login.url) !== origin || !validFields(login.formFields)) throw Error("Invalid mapping");
  const fields = login.formFields;
  const targetFor = (role: string) => fields.find(field => field.role === role)?.target ?? {};
  const specs: FieldSpec[] = [];
  const secrets: string[] = [];
  if (!usernameOnly) {
    for (const row of fields) if (row.fill && !builtin(row.role)) {
      specs.push({ target: row.target, role: row.role });
      secrets.push(row.value);
    }
  }
  if (login.username) {
    specs.push({ role: "username", target: targetFor("username") });
    secrets.push(login.username);
  }
  if (!usernameOnly && login.password) {
    specs.push({ role: "password", target: targetFor("password") });
    secrets.push(login.password);
  }
  const request = { type: "FROM_EXTENSION", expectedOrigin: origin, specs, usernameOnly };
  if (!await current()) throw Error("Changed tab");
  const matches = await chrome.tabs.sendMessage(tab, { ...request, action: "checkMappedFields" }, { frameId: 0 });
  if (!Array.isArray(matches) || matches.length !== specs.length || !matches.includes(true)) return 0;
  if (!await current()) throw Error("Changed tab");
  const result = await chrome.tabs.sendMessage(tab, { ...request, action: "fillMappedFields",
    values: secrets.map((value, i) => matches[i] === true ? value : null) }, { frameId: 0 });
  return result?.filled === specs.length ? 1 : result?.filled > 0 ? -1 : 0;
}
