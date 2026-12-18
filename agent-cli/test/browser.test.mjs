import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { PassThrough } from "node:stream";
import { frame, listenFrames } from "../src/nativeFrames.ts";
import { checkPair, hostName, lifetime } from "../../shared/browserTransfer.ts";

const extension = "a".repeat(32);
const cli = resolve("dist/keyvault-browser.cjs");
function setup(t) {
  const home = mkdtempSync("/tmp/keyvault-test-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = join(home, "config");
  const run = (...args) => spawnSync(process.execPath, [cli, ...args],
    { env: { HOME: home, XDG_CONFIG_HOME: config }, timeout: 3000, encoding: "utf8" });
  return { run, home, config };
}

test("framing handles both split and coalesced messages with UTF-8", () => {
  const input = new PassThrough(), replies = [];
  listenFrames(input, m => replies.push(m), () => {});
  const frames = Buffer.concat([frame("🔒"), frame({ type: "ready" }), frame({ type: "receipt" })]);
  input.write(frames.subarray(0, 2));
  input.write(frames.subarray(2, 6));
  assert.deepEqual(replies, []);
  input.write(frames.subarray(6));
  assert.deepEqual(replies, ["🔒", { type: "ready" }, { type: "receipt" }]);
});

test("invalid lengths and malformed JSON close the stream before any later frame", () => {
  for (const data of [Buffer.alloc(4), Buffer.alloc(4, 255), Buffer.concat([frame(1).subarray(0, 4), Buffer.from("!")])]) {
    let stopped = 0;
    const input = new PassThrough();
    listenFrames(input, () => assert.fail(), () => stopped++);
    input.write(data);
    input.write(frame("unexpected"));
    assert.equal(stopped, 1);
  }
  assert.throws(() => frame("x".repeat(70000)));
});

test("routes bind exact endpoint IDs, roles and expiry", () => {
  const from = { id: "0".repeat(32), until: Date.now() + lifetime, role: "send" };
  const to = { ...from, role: "receive", id: "1".repeat(32) };
  assert.deepEqual(checkPair({ from, to }, from), { from, to });
  for (const invalid of [{ ...to, until: Date.now() - 1 }, { ...to, id: "invalid" },
    { ...to, role: "send" }, { ...to, id: from.id }, { ...to, until: Infinity }]) {
    assert.throws(() => checkPair({ from, to: invalid }, from));
  }
  assert.throws(() => checkPair({ from, to }, { ...from, id: "2".repeat(32) }));
});

test("per-browser installation pins one extension and uses private copies", { skip: process.platform !== "linux" }, t => {
  const { run, home, config } = setup(t);
  for (const [browser, dir] of [["brave", "BraveSoftware/Brave-Browser"], ["chrome", "google-chrome"], ["chromium", "chromium"]]) {
    assert.equal(run("install", browser, extension).status, 0);
    const file = join(config, dir, "NativeMessagingHosts", hostName + ".json");
    const manifest = JSON.parse(readFileSync(file));
    assert.deepEqual(manifest.allowed_origins, ["chrome-extension://" + extension + "/"]);
    assert.equal(manifest.name, hostName);
    assert.equal(statSync(manifest.path).mode & 0o777, 0o700);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(statSync(join(home, ".keyvault-browser")).mode & 0o777, 0o700);
    assert.equal(run("uninstall", browser).status, 0);
    assert.deepEqual(readdirSync(join(home, ".keyvault-browser")), []);
    assert.throws(() => statSync(file));
  }
});

test("CLI refuses unexpected origins, unsupported IDs and missing sessions", { skip: process.platform !== "linux" }, t => {
  const { run } = setup(t);
  assert.equal(run("native", extension, "chrome-extension://" + "b".repeat(32) + "/").status, 1);
  assert.equal(run("install", "chrome", "*").status, 1);
  assert.equal(run("install", "../other", extension).status, 1);
  assert.match(run("browsers").stdout, /No sessions/);
  const result = run("send", "--from", "../file", "--to", "unknown");
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /file|unknown/);
});
