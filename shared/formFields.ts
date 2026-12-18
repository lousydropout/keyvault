// Appended to the encrypted login. Username and password rows point to
// existing login properties. Additional rows own their values.
export type Target = { id?: string; name?: string; label?: string; placeholder?: string; autocomplete?: string };
export type FieldRole = "username" | "password" | "text" | "hidden" | "checkbox" | "select";
export type FormField = { role: FieldRole; target: Target; label: string; value: string; fill: boolean };
export type FieldSpec = Pick<FormField, "role" | "target">;
export type Detection = FieldSpec & { label: string };
export const maxFields = 16;
export const builtin = (role: FieldRole) => role === "username" || role === "password";
const clean = (s: unknown): s is string => typeof s === "string" && !!s.trim() &&
  s.length <= 128 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);

export function validTarget(target: Target) {
  return !!target && typeof target === "object" && !Array.isArray(target) && Object.keys(target).length > 0 &&
    Object.entries(target).every(([key, value]) =>
      ["id", "name", "label", "placeholder", "autocomplete"].includes(key) && clean(value));
}

export function validFields(input: unknown): input is FormField[] {
  if (!Array.isArray(input) || !input.length || input.length > maxFields) return false;
  const roles = new Set<string>();
  const targets = new Set<string>();
  return input.every((row: FormField) => {
    if (!row || Object.keys(row).some(k => !["role", "target", "label", "value", "fill"].includes(k)) ||
        !row.target || typeof row.target !== "object" || Array.isArray(row.target) ||
        !["username", "password", "text", "hidden", "checkbox", "select"].includes(row.role) ||
        !clean(row.label) || typeof row.fill !== "boolean" || typeof row.value !== "string" || row.value.length > 2048)
      return false;
    if (builtin(row.role)) {
      if (roles.has(row.role) || row.value || !row.fill) return false;
      roles.add(row.role);
    } else if (!row.value || (row.role === "checkbox" && !["true", "false"].includes(row.value))) return false;
    if (!row.fill && Object.keys(row.target).length === 0) return true;
    if (!validTarget(row.target)) return false;
    const key = JSON.stringify(Object.entries(row.target).sort());
    if (targets.has(key)) return false;
    targets.add(key);
    return true;
  });
}

// Build fresh objects from an allowlist. Never copy account values to another login.
export function template(fields: FormField[]) {
  return fields.map(({ role, label, fill, target }) => ({ role, label, fill, target: { ...target }, value: "" }));
}

// Imported JSON and compact entries may order the same attributes differently.
export function mappingKey(fields?: FormField[]) {
  return fields?.map(({ role, label, fill, value, target }) =>
    [role, label, fill, value, Object.entries(target).sort()]);
}
