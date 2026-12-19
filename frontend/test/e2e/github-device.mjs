// Build the optional OAuth variant away from the extension loaded by developers.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = mkdtempSync(join(tmpdir(), "kv-device-"));
const extension = join(root, "browser-extension");
try {
  for (const name of ["src", "manifests", "public", "side_panel", "vite.config.ts", "solid-plugin.ts",
    "tsconfig.json", "tsconfig.node.json", "postcss.config.js", "tailwind.config.js", "package.json"]) {
    cpSync(join("browser-extension", name), join(extension, name), { recursive: true });
  }
  cpSync("shared", join(root, "shared"), { recursive: true });
  cpSync("frontend/src/lib/wire.ts", join(root, "frontend/src/lib/wire.ts"));
  symlinkSync(resolve("node_modules"), join(root, "node_modules"));
  symlinkSync(resolve("browser-extension/node_modules"), join(extension, "node_modules"));
  execFileSync("bun", ["run", "vite", "build", "--mode", "chrome-local", "--logLevel", "error"], {
    cwd: extension, stdio: "inherit", env: { ...process.env, VITE_GITHUB_CLIENT_ID: "synthetic-client" },
  });
  execFileSync(process.execPath, ["frontend/test/e2e/github-vault.mjs"], {
    stdio: "inherit", env: { ...process.env, KEYVAULT_DIST: join(extension, "dist"), GITHUB_TEST_DEVICE: "1" },
  });
} finally {
  rmSync(root, { recursive: true, force: true });
}
