import type { Detection, FieldRole, FieldSpec, Target } from "../../../shared/formFields";

type Control = HTMLInputElement | HTMLSelectElement;
type Candidate = Detection & { element: Control };

function safeText(value: string | null | undefined) {
  const text = value?.trim().replace(/\s+/g, " ");
  return text && text.length <= 128 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text) ? text : "";
}

// Inspect metadata only. Never read live values, checked states or option lists.
function labelText(label?: Element | null) {
  if (!label) return "";
  // Avoid cloning controls or using option text as a field label.
  const parts: string[] = [];
  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement?.closest("a,select,input,textarea,button,script,style,small,[hidden],[aria-hidden=true]"))
      parts.push(node.textContent ?? "");
  }
  return safeText(parts.join(" "));
}

export function describeField(element: Element): Candidate | undefined {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement) ||
      !element.isConnected || element.matches(":disabled,[readonly]") ||
      element.closest('[hidden],[inert],[aria-hidden="true"]') || !element.getClientRects().length ||
      !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
      (element.form && new URL(element.form.action, location.href).protocol !== "https:")) return;
  const type = element.type;
  if (!["text", "email", "tel", "number", "password", "checkbox", "select-one"].includes(type)) return;
  const tokens = (element.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
  if (tokens.some(t => /^(?:one-time-code|new-password|cc-.*)$/.test(t))) return;
  const label = labelText(element.labels?.[0]) || safeText(element.getAttribute("aria-label")) ||
    labelText(document.getElementById(element.getAttribute("aria-labelledby") || ""));
  const id = safeText(element.id), name = safeText(element.name);
  const placeholder = safeText(element.getAttribute("placeholder"));
  const autocomplete = tokens.find(t => ["username","email","current-password","organization"].includes(t));
  const target: Target = { ...(id && { id }), ...(name && { name }), ...(label && { label }),
    ...(placeholder && { placeholder }), ...(autocomplete && { autocomplete }) };
  const title = label || placeholder || name || id || autocomplete;
  if (!title) return;
  const username = [name, id, label, placeholder].some(t =>
    /^(?:iam[ _-]*)?(?:user([ _-]?name)?|e-?mail( address)?|login|email or phone( number)?)$/i.test(t));
  const account = /account[ _-]*(id|alias)|tenant|organization|workspace/i.test([label, id, name].join(" "));
  const role = type === "password" ? "password" : type === "select-one" ? "select" :
    type === "checkbox" ? "checkbox" : !account && (username || type === "email" ||
      autocomplete === "username" || autocomplete === "email") ? "username" : "text";
  return { role, label: title, target, element };
}

function candidates() {
  return Array.from(document.querySelectorAll("input,select")).map(describeField)
    .filter((row): row is Candidate => !!row);
}

export function detectFields(): Detection[] {
  const all = candidates();
  const passwordForms = new Set(all.filter(row => row.role === "password").map(row => row.element.form));
  // Do not guess which account form the owner wants.
  if (passwordForms.size > 1) return [];
  const list = all.filter(row => (!passwordForms.size || passwordForms.has(row.element.form)) &&
    !(row.role === "checkbox" && /remember|show password|stay signed/i.test(row.label)));
  if (list.length > 16 || new Set(list.map(row => row.element.form)).size > 1 ||
      list.filter(row => row.role === "username").length > 1 ||
      list.filter(row => row.role === "password").length > 1) return [];
  return list.map(({ role, label, target }) => ({ role, label, target }));
}

function compatible(role: FieldRole, actual: FieldRole) {
  return ["text", "hidden", "username"].includes(role) ? ["text", "username"].includes(actual) : role === actual;
}

function resolve(list: Candidate[], spec: FieldSpec) {
  const pool = list.filter(item => compatible(spec.role, item.role));
  if (!Object.keys(spec.target).length) {
    const automatic = pool.filter(item => item.role === spec.role);
    return automatic.length === 1 ? automatic[0].element : null;
  }
  // An explicit identifier must match. Never fall through to positional guesses.
  const strong = spec.target.id || spec.target.name;
  const keys: (keyof Target)[] = strong ? ["id","name"] : ["autocomplete","label","placeholder"];
  let selected: Candidate | undefined;
  for (const key of keys) {
    if (!spec.target[key]) continue;
    const matches = pool.filter(item => item.target[key] === spec.target[key]);
    if (matches.length > 1 || (selected && matches.length && selected !== matches[0])) return null;
    if (matches.length) selected = matches[0];
  }
  return selected?.element ?? null;
}

// Recompute before every write. Framework input handlers can replace a form
// synchronously, including changing a password input into ordinary text.
export function resolveFields(specs: FieldSpec[], usernameOnly: boolean) {
  const all = candidates();
  const controls = specs.map(spec => resolve(all, spec));
  const unique = controls.map((field, i) => !!field && controls.indexOf(field) === controls.lastIndexOf(field) &&
    (!usernameOnly || specs[i].role === "username"));
  const forms = new Set(controls.filter((_, i) => unique[i]).map(field => field!.form));
  if (forms.size !== 1) return [];
  return controls.map((field, i) => unique[i] ? field : null);
}

function write(element: Control, value: string) {
  const checkbox = element.type === "checkbox";
  if (element instanceof HTMLSelectElement &&
      !Array.from(element.options).some(o => o.value === value && !o.matches(":disabled"))) return false;
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const prop = checkbox ? "checked" : "value";
  const expected = checkbox ? value === "true" : value;
  const setter = Object.getOwnPropertyDescriptor(prototype, prop)?.set;
  if (!setter) return false;
  setter.call(element, expected);
  if (Reflect.get(element, prop) !== expected) return false;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

export function mappedAction(message: { specs: FieldSpec[]; action: string; usernameOnly: boolean;
  preview?: boolean; values?: (string | null)[] }, feedback: (field: Element, duration?: number) => void) {
  const { specs, values, usernameOnly } = message;
  if (message.action === "detectFields") return detectFields();
  if (!Array.isArray(specs) || specs.length > 18) return null;
  const fields = resolveFields(specs, usernameOnly);
  if (message.action === "checkMappedFields") {
    if (!message.preview) return fields.map(Boolean);
    const matches = specs.map((_, i) => {
      const field = fields[i];
      return field ? describeField(field)?.label ?? null : null;
    });
    for (const field of fields) if (field) feedback(field, 3000);
    return matches;
  }
  if (message.action !== "fillMappedFields") return null;
  if (!values || values.length !== fields.length) return null;
  let filled = 0;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i], value = values[i];
    if (field && typeof value === "string" && resolveFields(specs, usernameOnly)[i] === field && write(field, value)) {
      feedback(field);
      filled++;
    }
  }
  return { filled };
}

// The extension port owns the picker. Closing the form, switching tabs or
// locking closes the port and removes all temporary document listeners.
export function installPicker(runtime: typeof chrome.runtime) {
  runtime.onConnect?.addListener(port => {
    if (port.name !== "keyvault-field-picker" || port.sender?.id !== runtime.id ||
        port.sender.url !== runtime.getURL("side_panel/index.html") ||
        window !== window.top || location.protocol !== "https:") return;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    let highlight: HTMLElement | undefined;
    function stop() {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      highlight?.remove();
      controller.abort();
      port.disconnect();
    }
    const timer = setTimeout(stop, 30000);
    port.onDisconnect.addListener(stop);
    port.onMessage.addListener(({ origin, role }) => {
      if (origin !== location.origin || highlight || document.visibilityState !== "visible") return stop();
      const marker = highlight = document.createElement("div");
      marker.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;outline:3px solid #8b5cf6;border-radius:5px;background:#8b5cf622;display:none";
      document.documentElement.appendChild(marker);
      function candidate(event: MouseEvent) {
        if (!event.isTrusted || !(event.target instanceof Element) || origin !== location.origin) return;
        const found = describeField(event.target);
        return found && compatible(role, found.role) ? found : undefined;
      }
      window.addEventListener("mousemove", event => {
        const found = candidate(event);
        if (!found) { marker.style.display = "none"; return; }
        const box = found.element.getBoundingClientRect();
        Object.assign(marker.style, { display: "block", left: box.left + "px", top: box.top + "px",
          height: box.height + "px", width: box.width + "px" });
      }, options);
      window.addEventListener("click", event => {
        if (!event.isTrusted) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const found = candidate(event);
        if (found) port.postMessage({ label: found.label, target: found.target });
        stop();
      }, options);
      window.addEventListener("keydown", event => { if (event.key === "Escape") stop(); }, options);
      window.addEventListener("pagehide", stop, options);
      document.addEventListener("visibilitychange", stop, options);
    });
  });
}
