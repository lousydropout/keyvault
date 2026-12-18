// Classify Chrome's native messaging failures without displaying arbitrary
// exception text, local paths or data from a provider.
export function nativeConnectionError(message = "", id = "a setup ID") {
  if (/native messaging host.*not found/i.test(message))
    return "Browser helper not found. In the CLI choose Connect a browser and install the helper for this browser and extension ID.";
  if (/forbidden|not allowed|denied/i.test(message))
    return "The browser blocked the helper. Check the extension ID in Connect a browser and whether your browser allows native messaging.";
  if (/failed to start|could not start/i.test(message))
    return "The browser found the helper but could not start it. Check Node.js and choose Connect a browser → Update helper in the CLI.";
  if (/communicating|protocol/i.test(message))
    return "The browser could not read the helper response. Update the helper and reload Keyvault.";
  if (/connectNative.*not a function/i.test(message))
    return "Native messaging is unavailable. Check the extension permission and reload Keyvault.";
  return "The helper disconnected before sending " + id + ". Check the browser and extension ID in Connect a browser, then update the helper.";
}
