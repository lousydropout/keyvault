#!/usr/bin/env node
import { createConnection } from "node:net";
import { isAbsolute } from "node:path";
import type { Action, Reply } from "./policy.ts";
import type { Broker } from "./broker.ts";

const unavailable: Reply = { ok: false, error: "session_unavailable" };
const commands = new Map<string, Action>([
  ["agent capabilities", "list_capabilities"],
  ["github checks", "github_get_checks"],
  ["vercel deployments", "vercel_get_deployments"],
]);

async function call(action: Action, signal?: AbortSignal): Promise<Reply> {
  const path = process.env.KEYVAULT_SOCKET;
  if (!path || !isAbsolute(path) || Buffer.byteLength(path) > 103) return unavailable;
  return new Promise<Reply>((resolve) => {
    const socket = createConnection({ path, signal });
    let data = "";
    socket.setTimeout(45_000, () => socket.destroy());
    socket.on("error", () => resolve(unavailable));
    socket.on("close", () => resolve(unavailable));
    socket.on("connect", () => socket.write(action + "\n"));
    socket.on("data", (chunk) => {
      data += chunk.toString();
      if (data.length > 4096) socket.destroy();
    });
    socket.once("end", () => {
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve(unavailable);
      }
    });
  });
}

async function mcp() {
  const { Server } = await import("@modelcontextprotocol/sdk/server/index.js");
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { CallToolRequestSchema, ListToolsRequestSchema } =
    await import("@modelcontextprotocol/sdk/types.js");
  const server = new Server({ name: "keyvault", version: "0.1.0" }, { capabilities: { tools: {} } });
  const descriptions = {
    list_capabilities: "List this session's permissions and expiration.",
    github_get_checks: "Count check results for the owner's configured GitHub repository and ref.",
    vercel_get_deployments: "Read up to five deployment states for the configured Vercel project.",
  };
  server.setRequestHandler(ListToolsRequestSchema, async (_, { signal }) => {
    const caps = await call("list_capabilities", signal);
    const available = caps.ok ? (caps.result as Broker["capabilities"]).tools : [];
    return {
      tools: (["list_capabilities", ...available.map((t) => t.name)] as Action[]).map((name) => ({
        name,
        description: descriptions[name],
        inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      })),
    };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const action = [...commands.values()].find((a) => a === params.name);
    const reply =
      action && !Object.keys(params.arguments ?? {}).length
        ? await call(action, signal)
        : { ok: false, error: "invalid_operation" };
    return { isError: !reply.ok, content: [{ type: "text", text: JSON.stringify(reply) }] };
  });
  await server.connect(new StdioServerTransport());
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === "mcp") return mcp();
  if (!args.length || args[0] === "--help") {
    console.log(
      "Set KEYVAULT_SOCKET to your session socket. Commands: agent capabilities | github checks | vercel deployments | mcp",
    );
    return;
  }
  if (args.at(-1) === "--json") args.pop();
  const action = args.length === 2 && commands.get(args.join(" "));
  const reply = action ? await call(action) : { ok: false, error: "invalid_operation" };
  console.log(JSON.stringify(reply));
  if (!reply.ok) process.exitCode = 1;
}

main(process.argv.slice(2)).catch(() => {
  console.error("Keyvault client unavailable");
  process.exitCode = 1;
});
