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
      const contrast = await panel.locator("[name=password]").evaluate(input => {
        const luminance = rgb => {
          const channels = rgb.match(/\d+/g).map(Number).map(value => value / 255)
            .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
          return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
        };
        const field = getComputedStyle(input);
        return (luminance(field.borderTopColor) + 0.05) / (luminance(field.backgroundColor) + 0.05);
      });
      assert(contrast >= 3, "An empty passphrase field needs a distinguishable boundary");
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
    await panel.setViewportSize({ width: 320, height: 410 });
    await button("Use S3").press("Enter");
    await panel.getByLabel(/Bucket URL/).waitFor();
    assert(await panel.evaluate(() => scrollY === 0 && document.querySelector("h1").getBoundingClientRect().top >= 0),
      "S3 setup must start at the title, with Back and the first step visible");
    await button("Back").press("Enter");
    await button("Use GitHub").waitFor();
    assert(await panel.evaluate(() => scrollY === 0));
    if (protectedMode) {
      await button("Lock vault").click();
      const field = panel.locator("[name=password]");
      await field.fill("incorrect synthetic passphrase");
      await button("Unlock").press("Enter");
      await panel.getByRole("alert").waitFor();
      assert(await field.evaluate(el => document.activeElement === el), "Restore focus for a failed unlock");
      assert(await field.evaluate(el => document.getElementById(el.getAttribute("aria-describedby"))?.getAttribute("role") === "alert"),
        "Keep the failed unlock explanation available from the retry field");
    }
  } finally {
    await context.close();
  }
}
