// Run via browser-extension/package.json after a clean production Vite build.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const json = file => JSON.parse(readFileSync(file, "utf8"));
const manifest = json("dist/manifest.json");
assert.deepEqual(manifest, json("manifests/manifest.chrome.json"), "Expected the Chrome release manifest");
assert.equal(manifest.version, json("package.json").version);
assert.deepEqual(manifest.permissions, ["storage", "sidePanel"]);
assert.deepEqual(manifest.optional_permissions, ["idle"]);
assert.deepEqual(manifest.host_permissions, ["https://api.github.com/*"]);
assert(!manifest.externally_connectable);
for (const script of manifest.content_scripts) {
  assert.deepEqual(script.matches, ["https://*/*"]);
  assert(!script.all_frames);
}
const panel = readFileSync("dist/assets/side_panel.js", "utf8");
assert(!/http:\/\/localhost:5173|http:\/\/127\.0\.0\.1:8787|Sign in with a GitHub device code/.test(panel));
assert(panel.includes("https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md"));
assert(manifest.icons["128"]);

// Build a new archive from runtime files only. Never update an existing ZIP
// in place, which could retain deleted assets, local keys or test files.
const files = [
  "manifest.json", manifest.background.service_worker, manifest.side_panel.default_path,
  ...manifest.content_scripts.flatMap(script => script.js), ...Object.values(manifest.icons),
  ...readdirSync("dist/assets").filter(name => /^[\w-]+\.(js|css)$/.test(name)).map(name => "assets/" + name),
];
for (const file of files) {
  assert(/^[\w./-]+$/.test(file) && !file.includes("..") && !file.startsWith("/"));
  assert(lstatSync("dist/" + file).isFile());
}
const bytes = execFileSync("zip", ["-Xq", "-", ...files.sort()], { cwd: "dist", maxBuffer: 32 * 1024 * 1024 });
mkdirSync("packages", { recursive: true });
const target = "packages/keyvault-chrome-" + manifest.version + ".zip";
writeFileSync(target, bytes);
console.log("Chrome release package written to", target);
