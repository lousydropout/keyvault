import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const defaultDist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");

export async function extensionProfile(directory = "", timeout = 12000, cameraFile, dist = defaultDist) {
  const loadByProtocol = process.env.KEYVAULT_LOAD_CDP === "1";
  const ctx = await chromium.launchPersistentContext(directory, {
    channel: "chromium",
    executablePath: process.env.KEYVAULT_BROWSER,
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      ...(loadByProtocol ? ["--enable-unsafe-extension-debugging"] :
        ["--disable-extensions-except=" + dist, "--load-extension=" + dist]),
      ...(cameraFile ? ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        "--use-file-for-fake-video-capture=" + cameraFile] : []),
      "--host-resolver-rules=MAP * ~NOTFOUND",
    ],
  });
  try {
    let extensionId;
    if (loadByProtocol) {
      const protocol = await ctx.browser().newBrowserCDPSession();
      ({ id: extensionId } = await protocol.send("Extensions.loadUnpacked", { path: resolve(dist) }));
    }
    ctx.setDefaultTimeout(timeout);
    // Worker startup is transient. Discover the installed extension independently
    // and use the trusted extension page for the storage assertions below.
    if (!extensionId) {
      const manager = ctx.pages()[0];
      await manager.goto("chrome://extensions/");
      extensionId = await manager.locator("extensions-item").filter({ hasText: "Keyvault Password Manager" }).getAttribute("id");
      assert.match(extensionId, /^[a-p]{32}$/);
    }
    return { ctx, extensionId };
  } catch (error) {
    await ctx.close();
    throw error;
  }
}
