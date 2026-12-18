// Only the owner constructs this policy. Nothing is read from the workspace.
export type Policy = {
  agent: string;
  github?: { repo: string; ref: string };
  vercel?: { project: string; team?: string };
  duration: number;
  review: boolean;
  demo: boolean;
};
export const operations = ["github_get_checks", "vercel_get_deployments"] as const;
export type Operation = (typeof operations)[number];
export type Action = Operation | "list_capabilities";
export type Reply = { ok: true; result: object } | { ok: false; error: string };

export function scope(policy: Policy, name: Operation) {
  return name === "github_get_checks" ? policy.github : policy.vercel;
}

export function parseGrant(args: string[]): { policy: Policy; desktop: boolean } {
  const [command, agent, ...flags] = args;
  const demo = command === "demo";
  if ((!demo && command !== "serve") || !/^[a-zA-Z0-9][\w-]{0,31}$/.test(agent ?? ""))
    throw Error("Invalid command or agent");
  const options = new Map<string, string>();
  while (flags.length) {
    const key = flags.shift()!;
    if (options.has(key)) throw Error("Duplicate option");
    if (key === "--allow" || key === "--desktop") options.set(key, "yes");
    else {
      const value = flags.shift();
      if (
        !["--github", "--ref", "--vercel", "--team", "--ttl"].includes(key) ||
        !value ||
        value.startsWith("-")
      )
        throw Error("Invalid option");
      options.set(key, value);
    }
  }

  const ttl = options.get("--ttl") ?? "15m";
  if (!/^(?:[1-9]|[1-5]\d|60)m$/.test(ttl)) throw Error("Expected 1m to 60m");
  const policy: Policy = {
    agent,
    duration: Number.parseInt(ttl) * 60_000,
    review: !options.has("--allow"),
    demo,
  };
  const repo = options.get("--github");
  const ref = options.get("--ref");
  const project = options.get("--vercel");
  const team = options.get("--team");
  if (repo) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_][\w.-]{0,99}$/.test(repo) ||
      !ref ||
      !/^[a-zA-Z0-9_][\w.-]{0,127}$/.test(ref)
    )
      throw Error("Invalid repo or ref");
    policy.github = { repo, ref };
  } else if (ref) throw Error("Missing repo");
  if (project) {
    if (!/^prj_[a-zA-Z0-9]{1,64}$/.test(project) || (team && !/^team_[a-zA-Z0-9]{1,64}$/.test(team)))
      throw Error("Invalid project or team");
    policy.vercel = { project, ...(team && { team }) };
  } else if (team) throw Error("Missing project");
  if (!repo && !project) {
    if (!demo) throw Error("No permissions");
    policy.github = { repo: "example/keyvault", ref: "main" };
    policy.vercel = { project: "prj_example" };
  }
  return { policy, desktop: options.has("--desktop") };
}
