import assert from "node:assert/strict";

// Chrome omits extension resources from the page's Performance timeline.
// Enabling the debugger reports the scripts already parsed in this document.
export async function checkDashboardLoad(page, expected) {
  const session = await page.context().newCDPSession(page);
  const scripts = new Set();
  try {
    session.on("Debugger.scriptParsed", ({ url }) => {
      if (url.startsWith("chrome-extension://")) scripts.add(new URL(url).pathname);
    });
    await session.send("Debugger.enable");
  } finally {
    await session.detach();
  }
  assert(scripts.has("/assets/side_panel.js"), "Missing panel entry");
  for (const chunk of ["dashboard", "react", "ui"]) {
    assert.equal([...scripts].some(path => path.startsWith("/assets/" + chunk + "-") && path.endsWith(".js")),
      chunk === "dashboard" && expected, `Unexpected load state for ${chunk} on ${new URL(page.url()).pathname}`);
  }
}
