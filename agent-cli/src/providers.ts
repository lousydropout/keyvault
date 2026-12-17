import type { Operation, Policy } from "./policy.ts";

export type Tokens = { github?: string; vercel?: string };
export type Execute = (operation: Operation, signal: AbortSignal) => Promise<object>;

async function get(url: URL, token: string, signal: AbortSignal, request: typeof fetch) {
  const response = await request(url, {
    method: "GET",
    headers: { Authorization: "Bearer " + token, Accept: "application/json", "User-Agent": "Keyvault-Agent" },
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (response.status !== 200 || !response.body || response.redirected) {
    await response.body?.cancel();
    throw Error("Provider error");
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > 2 * 1024 * 1024) throw Error("Response too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Never forward provider-supplied text, URLs, raw errors or headers.
const conclusions = new Set([
  "action_required",
  "cancelled",
  "failure",
  "neutral",
  "success",
  "skipped",
  "stale",
  "timed_out",
  "startup_failure",
]);
const statuses = new Set(["queued", "in_progress", "waiting", "pending", "requested", "completed"]);
const states = new Set(["BUILDING", "ERROR", "INITIALIZING", "QUEUED", "READY", "CANCELED", "DELETED"]);

export function providers(policy: Policy, tokens: Tokens, request = fetch): Execute {
  return async (operation, signal) => {
    if (operation === "github_get_checks" && policy.github && tokens.github) {
      const { repo, ref } = policy.github;
      const url = new URL(`https://api.github.com/repos/${repo}/commits/${ref}/check-runs?per_page=100`);
      const { check_runs: runs, total_count: total } = await get(url, tokens.github, signal, request);
      if (!Array.isArray(runs) || runs.length > 100 || !Number.isSafeInteger(total) || total < runs.length)
        throw Error("Invalid checks");
      const counts: Record<string, number> = {};
      for (const run of runs) {
        if (!statuses.has(run.status)) throw Error("Unknown status");
        const state = run.status === "completed" ? run.conclusion : run.status;
        if (run.status === "completed" && !conclusions.has(state)) throw Error("Unknown conclusion");
        counts[state] = (counts[state] ?? 0) + 1;
      }
      return { counts, total, truncated: total > runs.length };
    }
    if (operation === "vercel_get_deployments" && policy.vercel && tokens.vercel) {
      const { project, team } = policy.vercel;
      const url = new URL("https://api.vercel.com/v7/deployments");
      url.searchParams.set("projectId", project);
      if (team) url.searchParams.set("teamId", team);
      url.searchParams.set("limit", "5");
      const { deployments } = await get(url, tokens.vercel, signal, request);
      if (!Array.isArray(deployments) || deployments.length > 5) throw Error("Invalid deployments");
      return {
        states: deployments.map((row) => {
          const state = row.readyState ?? row.state;
          if (!states.has(state) || row.projectId !== project || (team && row.ownerId !== team))
            throw Error("Unknown deployment");
          return state;
        }),
      };
    }
    throw Error("No credential");
  };
}

export const demoProvider: Execute = async (operation) =>
  operation === "github_get_checks"
    ? { demo: true, counts: { success: 5, failure: 1 }, total: 6, truncated: false }
    : { demo: true, states: ["READY", "BUILDING"] };
