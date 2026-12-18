// Exercise the same workspace discovery and commands as the Vercel wallet project.
import { execFileSync, execSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const temp = mkdtempSync(join(tmpdir(), "keyvault-wallet-build-"));
const cwd = join(temp, "frontend");

try {
  const { workspaces } = JSON.parse(readFileSync("package.json", "utf8"));
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--",
      "frontend",
      "package.json",
      "bun.lock",
      ...workspaces.map((name) => name + "/package.json"),
    ],
    { encoding: "utf8" },
  );
  for (const file of files.split("\0").filter(Boolean)) {
    cpSync(file, join(temp, file));
  }

  const { installCommand, buildCommand } = JSON.parse(
    readFileSync(join(cwd, "vercel.json"), "utf8"),
  );
  function build() {
    execSync(installCommand, { cwd, stdio: "inherit" });
    execSync(buildCommand, { cwd, stdio: "inherit" });
  }

  console.log("Wallet build with a clean install");
  build();

  // Simulate an old hoisted install restored without viem's nested dependencies.
  // A normal frozen install can leave this real directory ahead of the locked copy.
  const localViem = join(cwd, "node_modules/viem");
  const require = createRequire(join(cwd, "package.json"));
  const viem = dirname(require.resolve("viem/package.json"));
  const cached = join(temp, "cached-viem");
  cpSync(viem, cached, {
    recursive: true,
    filter: (path) => basename(path) !== "node_modules",
  });
  rmSync(localViem, { recursive: true, force: true });
  mkdirSync(dirname(localViem), { recursive: true });
  renameSync(cached, localViem);
  console.log("Wallet build with a restored copy of viem");
  build();
} finally {
  rmSync(temp, { recursive: true, force: true });
}
