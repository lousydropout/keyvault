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

// The editor and live Fill use the same field order and matching rules.
// Build the probe from an allowlist so values and custom labels stay in the vault.
export function mappingPlan(fields: FormField[], username = true, password = true, usernameOnly = false) {
  const extras = usernameOnly ? [] : fields.filter(field => field.fill && !builtin(field.role));
  const specs: FieldSpec[] = extras.map(({ role, target }) => ({ role, target }));
  const labels = extras.map(field => field.label);
  function standard(role: "username" | "password", label: string) {
    specs.push({ role, target: fields.find(row => row.role === role)?.target ?? {} });
    labels.push(label);
  }
  if (username) standard("username", "Username");
  if (password && !usernameOnly) standard("password", "Password");
  return { specs, labels, extras };
}

// Send only descriptors for the probe. Project secrets only for the unique
// matches the isolated script confirms on this step.
export async function fillMapped(login: PasswordAdditionCred, origin: string, tab: number,
  usernameOnly: boolean, current: () => Promise<boolean>) {
  if (mappingOrigin(login.url) !== origin || !validFields(login.formFields)) throw Error("Invalid mapping");
  const { specs, extras } = mappingPlan(login.formFields, !!login.username, !!login.password, usernameOnly);
  const request = { type: "FROM_EXTENSION", expectedOrigin: origin, specs, usernameOnly };
  if (!await current()) throw Error("Changed tab");
  const matches = await chrome.tabs.sendMessage(tab, { ...request, action: "checkMappedFields" }, { frameId: 0 });
  if (!Array.isArray(matches) || matches.length !== specs.length || !matches.includes(true)) return 0;
  if (!await current()) throw Error("Changed tab");
  const result = await chrome.tabs.sendMessage(tab, { ...request, action: "fillMappedFields",
    values: specs.map(({ role }, i) => matches[i] !== true ? null :
      role === "username" ? login.username : role === "password" ? login.password : extras[i].value) }, { frameId: 0 });
  return result?.filled === specs.length ? 1 : result?.filled > 0 ? -1 : 0;
}
