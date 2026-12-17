import assert from "node:assert/strict";
import test from "node:test";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cli = resolve("dist/keyvault.cjs");
const host = resolve("dist/keyvault-host.cjs");
const exec = promisify(execFile);
const limit = { timeout: 10_000 };

async function demo(t, ...args) {
  const home = mkdtempSync(join(tmpdir(), "kv-cli-"));
  const child = spawn(process.execPath, [host, "demo", "tester", ...args], { env: { HOME: home } });
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async () => (await output.next()).value;
  const exited = once(child, "exit");
  t.after(async () => {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
    await exited;
    rmSync(home, { recursive: true, force: true });
  });
  const info = JSON.parse(await line());
  const socket = (await line()).split("=")[1];
  await line();
  const env = { KEYVAULT_SOCKET: socket };
  const run = async (...argv) => {
    try {
      const { stdout } = await exec(process.execPath, [cli, ...argv], { env, timeout: 5000 });
      return JSON.parse(stdout);
    } catch (err) {
      assert.equal(err.code, 1, err.message);
      return JSON.parse(err.stdout);
    }
  };
  return { child, line, info, socket, env, run, exited };
}

test("real host and CLI approve once, deny, and revoke with no reusable socket", limit, async (t) => {
  const { child, line, info, socket, run, exited } = await demo(t);
  assert.equal(info.tools.length, 2);
  assert.equal(statSync(dirname(socket)).mode & 0o777, 0o700);
  assert.equal(statSync(socket).mode & 0o777, 0o600);
  assert.deepEqual((await run("agent", "capabilities")).result, info);
  const first = run("github", "checks");
  const id = (await line()).match(/approve (\w+)/)[1];
  child.stdin.write("approve " + id + "\n");
  assert.deepEqual((await first).result.counts, { success: 5, failure: 1 });
  assert.match(await line(), /approved/);
  assert.match(await line(), /completed/);
  const second = run("vercel", "deployments");
  const next = (await line()).match(/deny (\w+)/)[1];
  child.stdin.write("approve " + id + "\ndeny " + next + "\n");
  assert.equal((await second).error, "denied");
  child.stdin.write("revoke\n");
  assert.deepEqual(await exited, [0, null]);
  assert.equal(existsSync(dirname(socket)), false);
  assert.equal((await run("agent", "capabilities")).error, "session_unavailable");
});

test(
  "bypassing the CLI cannot widen a grant, select another target or inject a second command",
  limit,
  async (t) => {
    const { socket, run } = await demo(t, "--github", "acme/site", "--ref", "main", "--allow");
    assert.equal((await run("vercel", "deployments")).error, "not_granted");
    assert.equal((await run("github", "checks", "--repo", "x/y")).error, "invalid_operation");
    for (const payload of [
      "approve\n",
      "get_password\n",
      "export\n",
      "vercel_get_deployments\n",
      "github_get_checks\napprove\n",
      "github_get_checks foo\n",
      "a".repeat(100) + "\n",
    ]) {
      const client = createConnection(socket);
      let data = "";
      client.on("data", (buffer) => {
        data += buffer;
      });
      client.write(payload);
      await once(client, "close");
      if (data) assert.deepEqual(JSON.parse(data), { ok: false, error: "not_granted" });
    }
    assert.equal((await run("github", "checks")).ok, true);
  },
);

test("a disconnected caller loses its pending approval", limit, async (t) => {
  const { socket, line } = await demo(t);
  const client = createConnection(socket);
  client.write("github_get_checks\n");
  assert.match(await line(), /requested/);
  client.destroy();
  assert.match(await line(), /cancelled/);
});

test(
  "a real MCP client discovers only granted tools and gets the same restricted results",
  limit,
  async (t) => {
    const { env } = await demo(t, "--vercel", "prj_example", "--allow");
    const client = new Client({ name: "test", version: "1.0" });
    const transport = new StdioClientTransport({ command: process.execPath, args: [cli, "mcp"], env });
    await client.connect(transport);
    t.after(() => client.close());
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["list_capabilities", "vercel_get_deployments"],
    );
    const call = async (name, args = {}) => {
      const response = await client.callTool({ name, arguments: args });
      return JSON.parse(response.content[0].text);
    };
    assert.deepEqual((await call("vercel_get_deployments")).result, {
      demo: true,
      states: ["READY", "BUILDING"],
    });
    assert.equal((await call("github_get_checks")).error, "not_granted");
    assert.equal(
      (await call("vercel_get_deployments", { url: "https://example.test" })).error,
      "invalid_operation",
    );
    assert.equal((await call("get_password")).error, "invalid_operation");
  },
);

test("owner exit closes outstanding requests without leaking results", limit, async (t) => {
  const { child, line, socket, run, exited } = await demo(t);
  const request = run("github", "checks");
  assert.match(await line(), /requested/);
  child.stdin.end();
  assert.deepEqual(await exited, [0, null]);
  assert.deepEqual(await request, { ok: false, error: "session_unavailable" });
  assert.equal(existsSync(dirname(socket)), false);
});
