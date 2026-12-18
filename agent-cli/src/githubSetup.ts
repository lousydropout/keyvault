import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const githubHelp = "  keyvault-browser github setup --repo NAME [--apply --owner LOGIN]";

async function api(args: string[]) {
  const { stdout } = await promisify(execFile)("gh", ["api", "--hostname", "github.com", ...args], {
    encoding: "utf8", timeout: 30_000, maxBuffer: 128 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_DEBUG: "" },
  });
  return JSON.parse(stdout);
}

export const validRepo = (name: string) => /^[A-Za-z0-9_.-]{1,100}$/.test(name) && !/^\.+$/.test(name);

export async function githubPlan(name: string) {
  if (!validRepo(name)) throw Error("Invalid repository name");
  const { login } = await api(["user"]);
  if (typeof login !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(login)) throw Error("Invalid owner");
  return { login, description: "Create a private repository with a README at github.com/" + login + "/" + name };
}

// gh handles repository creation. Its general-purpose token is never read,
// printed, or forwarded to the extension.
export async function githubSetup(args: string[]) {
  const [flag, name, apply, ownerFlag, owner] = args;
  if (flag !== "--repo" || !name ||
      !(args.length === 2 || (args.length === 5 && apply === "--apply" && ownerFlag === "--owner")))
    throw Error("Usage");
  const { login, description } = await githubPlan(name);
  if (!apply) {
    console.log("Plan only. " + description +
      "\nnode agent-cli/dist/keyvault-browser.cjs github setup --repo " + name + " --apply --owner " + login);
    return;
  }
  if (owner !== login) throw Error("Wrong account");
  const result = await api(["--method", "POST", "user/repos", "-f", "name=" + name, "-F", "private=true", "-F", "auto_init=true"]);
  if (result.private !== true || result.full_name !== login + "/" + name || result.owner?.login !== login)
    throw Error("Review repository");
  console.log(`Created https://github.com/${login}/${name}
In Keyvault enter ${name} and choose My private repo is ready.
Create a fine-grained token for only this repository with Contents read and write.
Keep the default Metadata read-only. Paste the token directly into Keyvault.
https://github.com/settings/personal-access-tokens/new`);
}
