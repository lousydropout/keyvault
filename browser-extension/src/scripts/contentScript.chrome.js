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
function addVisualFeedback(field) {
  injectVisualFeedbackStyle();
  field.classList.add("keyvault-filled");
  setTimeout(() => {
    field.classList.remove("keyvault-filled");
  }, 800);
}

// Find username field with priority: autocomplete attributes > type selectors > name patterns
function findUsernameField() {
  // Priority 1: autocomplete attributes
  let field = document.querySelector('input[autocomplete="username"]');
  if (field) return field;
  
  field = document.querySelector('input[autocomplete="email"]');
  if (field) return field;
  
  // Priority 2: type selectors
  field = document.querySelector('input[type="email"]');
  if (field) return field;
  
  field = document.querySelector('input[type="text"]');
  if (field) return field;
  
  // Priority 3: name patterns (fallback) - case insensitive
  const namePatterns = ["username", "user", "email", "login", "account"];
  for (const pattern of namePatterns) {
    // Try exact match first
    field = document.querySelector(`input[name="${pattern}"]`);
    if (field) return field;
    // Try lowercase
    field = document.querySelector(`input[name="${pattern.toLowerCase()}"]`);
    if (field) return field;
    // Try uppercase
    field = document.querySelector(`input[name="${pattern.toUpperCase()}"]`);
    if (field) return field;
  }
  
  return null;
}

// Find password field with priority: autocomplete attributes > type selectors > name patterns
function findPasswordField() {
  // Priority 1: autocomplete attributes
  let field = document.querySelector('input[autocomplete="current-password"]');
  if (field) return field;
  
  field = document.querySelector('input[autocomplete="new-password"]');
  if (field) return field;
  
  // Priority 2: type selector
  field = document.querySelector('input[type="password"]');
  if (field) return field;
  
  // Priority 3: name patterns (fallback)
  const pwSpellings = ["Passwd", "password", "Password", "passwd", "pw"];
  for (const spelling of pwSpellings) {
    field = document.querySelector(`input[type="text"][name="${spelling}"]`);
    if (field) return field;
  }
  
  return null;
}

// Fill credentials into form fields
async function fillCredentials(username, password) {
  try {
    // Find and fill username field
    const usernameField = findUsernameField();
    if (usernameField) {
      usernameField.focus();
      setFieldValue(usernameField, username);
      addVisualFeedback(usernameField);
    }

    // Find and fill password field
    const passwordField = findPasswordField();
    if (passwordField) {
      passwordField.focus();
      setFieldValue(passwordField, password);
      addVisualFeedback(passwordField);
    }

  } catch {
    // The document may have navigated during fill.
  }
}

// Handle fill credentials message
function handlefillCredential(message) {
  if (window !== window.top || location.protocol !== "https:" ||
      message.expectedOrigin !== location.origin) return;
  if (!message.username || !message.password) {
    return;
  }
  
  fillCredentials(message.username, message.password);
}

// Handle messages from background script
function handleMessage(msg, sender, sendResponse) {
  // Parse message if needed
  let message;
  try {
    message = typeof msg === "string" ? JSON.parse(msg) : msg;
  } catch (e) {
    message = msg;
  }

  // Only process messages from extension
  if (message.type !== "FROM_EXTENSION") {
    return;
  }

  if (message.action === "readOrigin") {
    if (sender.id !== chrome.runtime.id || window !== window.top) return;
    // The isolated world supplies only the origin. Never forward page messages,
    // paths, queries, titles, or embedded URL credentials to the vault.
    const url = new URL(location.href);
    if (!url.username && !url.password) sendResponse(location.origin);
    return;
  }
  if (message.action === "fillCredentials") {
    handlefillCredential(message);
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

// Listen for messages from background script
chrome.runtime.onMessage.addListener(handleMessage);

// Reattach after a back/forward-cache restore.
window.addEventListener("pageshow", event => {
  if (event.persisted) chrome.runtime.onMessage.addListener(handleMessage);
});
// Remove the listener when the page is unloaded
// Use pagehide instead of unload for better compatibility (unload can be blocked by Permissions Policy)
try {
  window.addEventListener("pagehide", () => {
    chrome.runtime.onMessage.removeListener(handleMessage);
  });
} catch (error) {
  // Silently fail if event listener is blocked by Permissions Policy
  // Chrome will automatically clean up listeners when the page unloads anyway
}
