// Observe extension setup in a disposable profile before any provider is selected.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const path = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
for (const protectedMode of [true, false]) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging", "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  try {
    let requests = 0;
    // Install before loading the extension. Never log URLs or request bodies.
    await context.route(/^https?:/, route => {
      requests++;
      return route.abort();
    });
    const browser = await context.browser().newBrowserCDPSession();
    const { id } = await browser.send("Extensions.loadUnpacked", { path });
    const panel = context.pages()[0];
    panel.setDefaultTimeout(12000);
    await panel.goto("chrome-extension://" + id + "/side_panel/index.html");
    const button = name => panel.getByRole("button", { name, exact: true });
    if (protectedMode) {
      for (const name of ["password", "confirm"])
        await panel.locator('[name="' + name + '"]').fill("synthetic setup passphrase");
    } else {
      await button("No passphrase").click();
    }
    await panel.getByRole("checkbox").check();
    await button(protectedMode ? "Encrypt local vault" : "Continue without passphrase").click();
    await button("Use GitHub").waitFor();
    // Include deferred requests immediately after the storage chooser mounts.
    await panel.waitForTimeout(2000);
    assert.equal(requests, 0, "Unexpected HTTP request during local setup");
    console.log("PASS no observed HTTP requests during local setup", protectedMode ? "with passphrase" : "without passphrase");
  } finally {
    await context.close();
  }
}
