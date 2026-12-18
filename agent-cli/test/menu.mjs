// Exercise the actual bundle on a Linux pseudoterminal. Keep provider CLIs,
// config and native hosts confined to the fixture directory.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { once } from "node:events";

const cli = fileURLToPath(new URL("../dist/keyvault-browser.cjs", import.meta.url));

export async function runMenu(home, steps, flag = "", term = "xterm") {
  const child = spawn("/usr/bin/script", ["-qefc",
    '/usr/bin/stty rows 30 cols 100 && exec "$NODE" "$CLI" ${FLAG:+"$FLAG"}', "/dev/null"], {
    env: { HOME: home, PATH: home, SHELL: "/bin/sh", NODE: process.execPath, CLI: cli, FLAG: flag, TERM: term },
    timeout: 20000,
  });
  let stdout = "", stderr = "", cursor = 0, index = 0;
  child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
  child.stdout.setEncoding("utf8").on("data", chunk => {
    stdout += chunk;
    if (index === steps.length) return;
    const [prompt, keys] = steps[index];
    const found = stdout.indexOf(prompt, cursor);
    if (found < 0) return;
    cursor = found + prompt.length;
    index++;
    child.stdin.write(typeof keys === "function" ? keys() : keys);
  });
  const [code] = await once(child, "close");
  if (code !== 0 || index !== steps.length) throw Error("Terminal stopped at step " + index + " with code " + code);
  return { stdout: stripVTControlCharacters(stdout), stderr };
}
