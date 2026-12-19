// Smoke-test an extracted Chromium build in two independent temporary profiles.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const manifest = JSON.parse(await readFile(resolve(dist, "manifest.json"), "utf8"));
const profiles = [];
try {
  for (let i = 0; i < 2; i++) {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
      args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
    });
    context.setDefaultTimeout(12000);
    profiles.push(context);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    assert.equal(id, new URL(profiles[0].serviceWorkers()[0].url()).host);
    const info = await worker.evaluate(async () => ({
      id: chrome.runtime.id, version: chrome.runtime.getManifest().version,
      panel: await chrome.sidePanel.getOptions({}),
      behavior: await chrome.sidePanel.getPanelBehavior(),
      marker: await chrome.storage.local.get("testProfile"),
      permissions: (await chrome.permissions.getAll()).permissions,
      nativeAccess: typeof chrome.runtime.connectNative,
      // getAll also lists HTTPS content-script matches. Ask about the
      // optional storage origins directly before connecting a provider.
      bucket: await chrome.permissions.contains({ origins: ["https://bucket.example/*"] }),
      drive: await chrome.permissions.contains({ origins: ["https://www.googleapis.com/*"] }),
      github: await chrome.permissions.contains({ origins: ["https://api.github.com/*"] }),
    }));
    assert.equal(info.id, id);
    assert.equal(info.version, manifest.version);
    assert.equal(info.panel.path, manifest.side_panel.default_path);
    assert.equal(info.panel.enabled, true);
    assert.equal(info.behavior.openPanelOnActionClick, true);
    assert.deepEqual(info.marker, {});
    assert.equal(info.nativeAccess, "undefined");
    for (const permission of ["nativeMessaging", "idle", "favicon"])
      assert(!info.permissions.includes(permission), "Unexpected initial permission: " + permission);
    assert.equal(info.bucket, false);
    assert.equal(info.drive, false);
    assert.equal(info.github, true);
    await worker.evaluate(() => chrome.storage.local.set({ testProfile: true }));
    const page = context.pages()[0];
    await page.goto("chrome-extension://" + id + "/" + info.panel.path);
    await page.getByRole("heading", { name: "Protect this browser" }).waitFor();
    await page.getByText("v" + manifest.version, { exact: true }).waitFor();
    const logo = page.locator("header img");
    await logo.evaluate(image => image.decode());
    assert.equal(await logo.evaluate(image => image.naturalWidth), 128);
    assert.equal(await page.locator('link[rel="icon"]').evaluate(link => new URL(link.href).pathname), "/" + manifest.icons["32"]);
    // A normal tab alone cannot prove that the browser can host the panel.
    // Trigger the native API from a test-only user gesture on the extension page.
    await page.evaluate(async () => {
      const { id: windowId } = await chrome.windows.getCurrent();
      const trigger = document.createElement("button");
      trigger.id = "open-test-panel";
      trigger.textContent = "Open test panel";
      trigger.onclick = () => { window.opened = chrome.sidePanel.open({ windowId }); };
      document.body.prepend(trigger);
    });
    await page.locator("#open-test-panel").click();
    await page.evaluate(() => window.opened);
    await page.waitForFunction(async () => {
      const panels = await chrome.runtime.getContexts({ contextTypes: ["SIDE_PANEL"] });
      return panels.some(panel => panel.documentUrl === location.href && !panel.incognito);
    });
  }
  console.log("PASS A01 version, toolbar configuration, setup page and independent profile storage");
} finally {
  for (const context of profiles) await context.close();
}
