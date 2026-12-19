// Run via browser-extension/package.json after a clean production Vite build.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const json = file => JSON.parse(readFileSync(file, "utf8"));
const manifest = json("dist/manifest.json");
const expected = json("manifests/manifest.chrome.json");
assert(!manifest.oauth2 && !manifest.permissions.includes("identity"));
assert.deepEqual(manifest, expected, "Expected the Chrome release manifest");
assert.equal(manifest.version, json("package.json").version);
assert.deepEqual(manifest.optional_host_permissions, ["https://*/*"]);
assert.deepEqual(manifest.optional_permissions, ["idle", "favicon"]);
assert.deepEqual(manifest.host_permissions, ["https://api.github.com/*"]);
assert(!manifest.externally_connectable);
for (const script of manifest.content_scripts) {
  assert.deepEqual(script.matches, ["https://*/*"]);
  assert(!script.all_frames);
}
// The unlocked dashboard and secondary screens load on demand. Check every
// packaged module, including code unreachable from the locked panel.
const panel = readdirSync("dist/assets").filter(name => name.endsWith(".js"))
  .map(name => readFileSync("dist/assets/" + name, "utf8")).join("\n");
assert(!/http:\/\/localhost:5173|http:\/\/127\.0\.0\.1:8787|Sign in with a GitHub device code/.test(panel));
assert(panel.includes("https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md"));
assert(!/bun run keyvault|Create with the GitHub CLI|Browser transfer/.test(panel), "Deferred CLI instructions in Chrome package");
assert(!/www\.googleapis\.com|drive\.appdata|Drive access token|Add Google Drive/.test(panel));
assert(manifest.icons["128"]);
for (const icons of [manifest.icons, manifest.action.default_icon]) {
  for (const [size, file] of Object.entries(icons)) {
    assert.equal(file, manifest.icons[size], "Toolbar icon missing from package list");
    const png = readFileSync("dist/" + file);
    assert(png.equals(readFileSync("public/" + file)), "Stale icon " + file);
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), Number(size), file + " width");
    assert.equal(png.readUInt32BE(20), Number(size), file + " height");
  }
}

// Build a new archive from runtime files only. Never update an existing ZIP
// in place, which could retain deleted assets, local keys or test files.
// Vite keeps dots in lazy entry names such as BrowserImport.solid-<hash>.js.
// Reject unexpected runtime names instead of silently omitting a feature.
const assets = readdirSync("dist/assets").filter(name => /\.(js|css)$/.test(name));
for (const name of assets) {
  assert(/^[\w-]+(?:\.[\w-]+)*\.(js|css)$/.test(name), "Unexpected runtime asset: " + name);
}
const files = [
  "manifest.json", manifest.background.service_worker, manifest.side_panel.default_path,
  ...manifest.content_scripts.flatMap(script => script.js), ...Object.values(manifest.icons),
  ...assets.map(name => "assets/" + name),
];
// Preserve historical record codecs, but never ship the deferred tools.
assert(!files.some(file => /ContactBook|pageDecrypt|openpgp/i.test(file)), "Deferred messaging asset");
assert(!/Encrypt \/ decrypt|Set up a message key|Sign and encrypt|Page messages/.test(panel), "Messaging UI");
assert(!/inspectPageMessages|readPageMessage|BEGIN PGP MESSAGE|sharePublicKey/.test(
  readFileSync("dist/contentScript.js", "utf8")), "Messaging content script");
for (const file of files) {
  assert(/^[\w./-]+$/.test(file) && !file.includes("..") && !file.startsWith("/"));
  assert(lstatSync("dist/" + file).isFile());
}
// ZIP stores local timestamps and Unix permissions even with -X. Normalize
// only staged copies so the digest can be compared across checkout times.
const stage = mkdtempSync(join(tmpdir(), "keyvault-package-"));
const epoch = new Date("2000-01-01T00:00:00Z");
let bytes;
try {
  for (const file of files) {
    const path = join(stage, file);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(join("dist", file), path);
    chmodSync(path, 0o644);
    utimesSync(path, epoch, epoch);
  }
  bytes = execFileSync("zip", ["-Xq", "-", ...files.sort()], {
    cwd: stage, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, TZ: "UTC", ZIPOPT: "", ZIP: "" },
  });
} finally {
  rmSync(stage, { recursive: true });
}
mkdirSync("packages", { recursive: true });
const target = "packages/keyvault-chrome-" + manifest.version + ".zip";
writeFileSync(target, bytes);
console.log("Chrome release package written to", target);
