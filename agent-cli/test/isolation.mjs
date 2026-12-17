// Optional Linux integration test. Keep the broker outside the sandbox and
// expose only one session directory and the standalone agent executable.
import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { Broker } from "../src/broker.ts";
import { parseGrant } from "../src/policy.ts";
import { providers } from "../src/providers.ts";
import { listen } from "../src/service.ts";

test("network-isolated client can request only the mounted grant", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kv-isolation-"));
  const canary = join(root, "owner-only.txt");
  const token = "synthetic-host-only-token";
  writeFileSync(canary, token);
  const { policy } = parseGrant([
    "serve",
    "agent",
    "--github",
    "example/project",
    "--ref",
    "main",
    "--allow",
  ]);
  let count = 0;
  const execute = providers(policy, { github: token }, async (_url, init) => {
    count++;
    assert.equal(init.headers.Authorization, "Bearer " + token);
    return Response.json({
      total_count: 1,
      check_runs: [{ status: "completed", conclusion: "success", name: token }],
    });
  });
  const one = await listen(root, new Broker(policy, execute, () => {}));
  const two = await listen(root, new Broker(policy, execute, () => {}));
  t.after(async () => {
    await Promise.all([one.close(), two.close()]);
    rmSync(root, { recursive: true, force: true });
  });
  const sandbox = (...args) =>
    promisify(execFile)(
      "bwrap",
      [
        "--die-with-parent",
        "--new-session",
        "--unshare-all",
        "--clearenv",
        "--ro-bind",
        "/lib",
        "/lib",
        "--ro-bind",
        "/lib64",
        "/lib64",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--ro-bind",
        process.execPath,
        "/bin/node",
        "--ro-bind",
        resolve("dist/keyvault.cjs"),
        "/keyvault.cjs",
        "--ro-bind",
        dirname(one.path),
        "/run/grant",
        "--setenv",
        "KEYVAULT_SOCKET",
        "/run/grant/agent.sock",
        "/bin/node",
        ...args,
      ],
      { timeout: 5000 },
    );
  await sandbox(
    "-e",
    `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    assert.deepEqual(Object.keys(process.env).filter(k => k !== 'PWD'), ['KEYVAULT_SOCKET']);
    assert.equal(fs.existsSync(${JSON.stringify(canary)}), false);
    assert.equal(fs.existsSync(${JSON.stringify(two.path)}), false);
    assert.deepEqual(fs.readdirSync('/run/grant'), ['agent.sock']);
    assert.throws(() => fs.writeFileSync('/run/grant/extra', 'text'));
  `,
  );
  const { stdout, stderr } = await sandbox("/keyvault.cjs", "github", "checks");
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(stdout), {
    ok: true,
    result: { counts: { success: 1 }, total: 1, truncated: false },
  });
  await assert.rejects(
    sandbox("/keyvault.cjs", "vercel", "deployments"),
    (e) => JSON.parse(e.stdout).error === "not_granted",
  );
  assert.equal(count, 1);
});
