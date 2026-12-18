import { installPicker, mappedAction } from "./formMapping";
// A toolbar invocation can restore this script in an already-open document.
// Keep its bindings local and install at most one listener per live runtime.
(function installKeyvault() {
const runtime = globalThis.chrome?.runtime;
if (!runtime?.onMessage || !runtime.id || globalThis.keyvaultFillRuntime === runtime) return;

installPicker(runtime);

// Inject CSS style for visual feedback (only once)
let styleInjected = false;
function injectVisualFeedbackStyle() {
  if (styleInjected) return;
  const style = document.createElement("style");
  style.textContent = `.keyvault-filled { outline: 2px solid #22c55e; transition: outline 0.3s ease; }`;
  document.head.appendChild(style);
  styleInjected = true;
}

// Set field value using native setter to bypass React's shadowed value property
function setFieldValue(field, value) {
  try {
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set;
    
    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(field, value);
    } else {
      // Fallback if native setter not available
      field.value = value;
    }
    
    // Dispatch events for framework detection (React/Angular/Vue)
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (error) {
    // Fallback to simple assignment
    field.value = value;
  }
}

// Add visual feedback to filled field
function addVisualFeedback(field, duration = 800) {
  injectVisualFeedbackStyle();
  field.classList.add("keyvault-filled");
  setTimeout(() => {
    field.classList.remove("keyvault-filled");
  }, duration);
}

// A trusted origin can still have several unrelated forms. Never guess a
// password target from a field name, or fill a password creation form.
function available(input) {
  return input.isConnected && !input.matches(":disabled, [readonly]") &&
    !input.closest("[inert], [hidden]") && input.getClientRects().length > 0 &&
    input.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
}
function hasToken(field, token) {
  return field.autocomplete.toLowerCase().split(/\s+/).includes(token);
}
function safeForm(field) {
  return !field.form || new URL(field.form.action, location.href).protocol === "https:";
}
function loginPassword(field) {
  return field.type === "password" && !hasToken(field, "new-password") &&
    !hasToken(field, "one-time-code") && available(field) && safeForm(field);
}
function loginIdentifier(input) {
  if (input.type === "email" || hasToken(input, "email")) return true;
  const label = input.labels?.[0]?.textContent;
  return [input.name, input.id, input.placeholder, input.getAttribute("aria-label"), label].some(value =>
    /^(?:user(?:name)?|e-?mail(?: address)?|login|account(?:name)?|email or phone(?: number)?)$/i.test(value?.trim()));
}
function loginFields(message) {
  if (window !== window.top || location.protocol !== "https:" ||
      message.expectedOrigin !== location.origin) return false;
  try {
    const inputs = Array.from(document.querySelectorAll("input"));
    const candidates = inputs.filter(loginPassword);
    const current = candidates.filter(input => hasToken(input, "current-password"));
    const matches = current.length ? current : candidates;
    if (matches.length > 1) return false;
    const password = matches[0];
    if (!password && inputs.some(input => input.type === "password")) return false;
    const form = password?.form;
    const users = inputs.filter(input =>
      ["email", "text", "tel"].includes(input.type) && available(input) && safeForm(input) &&
      (!password || input.form === form) && !hasToken(input, "one-time-code"));
    const explicit = users.filter(input => hasToken(input, "username"));
    const names = explicit.length ? explicit : users.filter(input => loginIdentifier(input) ||
      (message.usernameOnly && /^example[ _-]username$/i.test(input.placeholder.trim())));
    const user = names.length === 1 ? names[0] : null;
    if ((!password || message.usernameOnly) && (!user || (!explicit.length && users.some(input =>
      input !== user && input.form === user.form)))) return false;
    // A passkey login may share a form with a password. Never fill or
    // request the password when the user selected only the account name.
    return { user, password: message.usernameOnly ? undefined : password, form };
  } catch { return false; }
}

function fillCredentials(message) {
  const fields = loginFields(message);
  if (!fields) return false;
  const { user, password, form } = fields;
  // Refuse a different step if the form changed after the panel checked it.
  if (!!password !== !!message.password || (!password && !message.username)) return false;
  try {
    if (user && message.username) {
      setFieldValue(user, message.username);
      addVisualFeedback(user);
    }
    if (!password) return !!user;
    // The username events may have replaced or changed the password input.
    if (password.form !== form || !loginPassword(password)) return false;
    setFieldValue(password, message.password);
    addVisualFeedback(password);
    return true;
  } catch { return false; }
}

// Only the unlocked extension panel initiates inspection. No page events,
// DOM changes, observers, persistent data or key material in this script.
let documentNonce;
async function inspectMessages(request) {
  if (window !== window.top || location.protocol !== "https:" || request.expectedOrigin !== location.origin ||
      document.visibilityState !== "visible" || !document.body) return null;
  const url = location.href;
  const start = performance.now();
  let remaining = 512 * 1024, nodes = 6000, limited = false;
  const fragments = [];
  const exclude = "script,style,template,noscript,input,textarea,select,option,button,iframe,object,embed," +
    "blockquote,q,[hidden],[inert],[aria-hidden=true],[role=textbox],[contenteditable],.gmail_quote,.gmail_signature";
  function walk(node, depth) {
    if (--nodes < 0 || depth > 64 || performance.now() - start > 35) {
      limited = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.length > remaining) { limited = true; return; }
      remaining -= node.length;
      fragments.push(node.data);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const style = getComputedStyle(node);
    if (node.matches(exclude) || node.isContentEditable || style.display === "none" ||
        style.visibility !== "visible" || style.opacity === "0" || style.contentVisibility === "hidden" ||
        (style.display !== "contents" && !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))) {
      fragments.push("\0");
      return;
    }
    const boundary = node.tagName === "BR" || !["inline", "contents"].includes(style.display);
    if (boundary) fragments.push("\n");
    for (let child = node.firstChild; child && !limited; child = child.nextSibling) walk(child, depth + 1);
    if (boundary && node.tagName !== "BR") fragments.push("\n");
  }
  if (document.designMode === "on") return null;
  walk(document.body, 0);
  const begin = "-----BEGIN PGP MESSAGE-----", end = "-----END PGP MESSAGE-----";
  const messages = [];
  for (const part of fragments.join("").split(begin).slice(1)) {
    const stop = part.indexOf(end);
    if (stop < 0) continue;
    if (stop > 256 * 1024 || messages.length === 5) { limited = true; continue; }
    const body = part.slice(0, stop);
    if (!/^[\r\n\t\x20-\x7e]+$/.test(body) || !/^\s*\n/.test(body) || !/\n[ \t]*$/.test(body)) continue;
    messages.push(begin + body + end);
  }
  // The opaque revision binds the selection to this document, route and exact
  // ordered blocks. Recompute it on demand rather than caching message bodies.
  documentNonce ??= crypto.randomUUID();
  const data = new TextEncoder().encode(JSON.stringify([documentNonce, url, messages]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  if (url !== location.href || document.visibilityState !== "visible") return null;
  const revision = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  if (request.revision !== undefined && request.revision !== revision) return null;
  const result = { revision, count: messages.length, limited };
  if (request.action === "readPageMessage") {
    if (!Number.isInteger(request.index) || request.revision !== revision || !messages[request.index]) return null;
    result.ciphertext = messages[request.index];
  }
  return result;
}

// Handle messages from background script
function handleMessage(msg, sender, sendResponse) {
  const extensionId = globalThis.chrome?.runtime?.id;
  if (!extensionId || sender?.id !== extensionId) return;

  // Parse message if needed
  let message;
  try {
    message = typeof msg === "string" ? JSON.parse(msg) : msg;
  } catch (e) {
    message = msg;
  }

  // Only process messages from extension
  if (message?.type !== "FROM_EXTENSION") {
    return;
  }

  if (message.action === "inspectPageMessages" || message.action === "readPageMessage") {
    if (sender.url !== runtime.getURL("side_panel/index.html")) return;
    void inspectMessages(message).then(sendResponse, () => sendResponse(null));
    return true;
  }
  if (message.action === "readOrigin") {
    if (window !== window.top) return;
    // The isolated world supplies only the origin. Never forward page messages,
    // paths, queries, titles, or embedded URL credentials to the vault.
    const url = new URL(location.href);
    if (!url.username && !url.password) sendResponse(location.origin);
    return;
  }
  if (["detectFields", "checkMappedFields", "fillMappedFields"].includes(message.action)) {
    if (sender.url !== chrome.runtime.getURL("side_panel/index.html") || window !== window.top ||
        location.protocol !== "https:" || location.origin !== message.expectedOrigin ||
        document.visibilityState !== "visible") return;
    try { sendResponse(mappedAction(message, addVisualFeedback)); } catch { sendResponse(null); }
    return;
  }
  if (message.action === "checkLoginFields") {
    const fields = loginFields(message);
    sendResponse(fields ? (fields.password ? "password" : "username") : null);
  } else if (message.action === "fillCredentials") {
    sendResponse({ filled: fillCredentials(message) });
  } else if ("data" in message) {
    if (window !== window.top || message.origin !== location.origin) return;
    if (message.action === "sharePublicKey") {
      if (location.pathname !== "/updatePublicKey") return;
      const { pubkey, address, chainId } = message.data ?? {};
      if (typeof pubkey !== "string" || typeof address !== "string" || !Number.isInteger(chainId)) return;
      window.postMessage({ type: "FROM_EXTENSION", data: { pubkey, address, chainId } }, location.origin);
      sendResponse({ delivered: true });
      return;
    }
    const publicationId = message.data?.publicationId;
    if (!publicationId) return;
    const probe = message.action === "publicationProbe";
    function finish(result) {
      clearTimeout(timer);
      window.removeEventListener("message", submitted);
      sendResponse(result);
    }
    function submitted(event) {
      if (event.source !== window || event.origin !== location.origin ||
          event.data?.publicationId !== publicationId) return;
      if (probe) {
        if (event.data.type === "KEYVAULT_READY") finish({ ready: true });
        return;
      }
      if (event.data.type !== "KEYVAULT_SUBMITTED" || typeof event.data.hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(event.data.hash)) return;
      finish({ hash: event.data.hash });
    }
    const timer = setTimeout(() => finish({}), probe ? 2500 : 120000);
    window.addEventListener("message", submitted);
    window.postMessage(message, location.origin);
    return true;
  }
}

runtime.onMessage.addListener(handleMessage);
globalThis.keyvaultFillRuntime = runtime;
})();
