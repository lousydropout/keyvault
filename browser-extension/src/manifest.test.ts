import { expect, test } from "bun:test";
import chromeManifest from "../manifests/manifest.chrome.json";
import firefoxManifest from "../manifests/manifest.firefox.json";

test("browser builds cannot open a native messaging host", () => {
  for (const manifest of [chromeManifest, firefoxManifest]) {
    expect(manifest.permissions).not.toContain("nativeMessaging");
    if ("optional_permissions" in manifest) {
      expect(manifest.optional_permissions).not.toContain("nativeMessaging");
    }
  }
});

test("the Chrome defaults keep optional permissions and HTTPS content access explicit", () => {
  expect(chromeManifest.permissions.slice().sort()).toEqual(["activeTab", "scripting", "sidePanel", "storage"]);
  expect(chromeManifest.optional_permissions.slice().sort()).toEqual(["favicon", "idle"]);
  expect(chromeManifest.host_permissions).toEqual(["https://api.github.com/*"]);
  expect(chromeManifest.optional_host_permissions).toEqual(["https://*/*"]);
  expect(chromeManifest).not.toHaveProperty("externally_connectable");
  for (const script of chromeManifest.content_scripts) {
    expect(script.matches).toEqual(["https://*/*"]);
    expect(script).not.toHaveProperty("all_frames", true);
  }
});
