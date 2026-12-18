import assert from "node:assert/strict";
import test from "node:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { runMenu } from "./menu.mjs";

const linux = { skip: process.platform !== "linux" };
const top = "What would you like to do?";
const exit = [top, "q"];
function fixture(t) {
  const home = mkdtempSync("/tmp/kv-menu-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

test("redirected input retains help and cannot approve interactive actions", linux, () => {
  const run = (...args) => spawnSync(process.execPath, ["dist/keyvault-browser.cjs", ...args],
    { encoding: "utf8", input: "1\ny\n", timeout: 3000 });
  assert.match(run().stdout, /--interactive/);
  assert.match(run("--help").stdout, /--interactive/);
  for (const flag of ["-i", "--interactive"]) {
    const result = run(flag);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /needs a terminal/);
  }
});

test("arrow navigation, validation, default cancel, install and remove", linux, async t => {
  const home = fixture(t), id = "a".repeat(32);
  const brave = [[top, "\r"], ["Browser connection", "\x1b[B\r"]];
  const install = [...brave, ["Keyvault extension ID", "bad\r"], ["Use the 32 letters", id + "\r"]];
  const host = join(home, ".keyvault-browser", "brave-host");
  const canceled = await runMenu(home, [...install, ["Install the helper for brave?", "\r"], exit]);
  assert.match(canceled.stdout, /Canceled/);
  assert(!existsSync(host));
  const installed = await runMenu(home, [...install, ["Install the helper for brave?", "y\r"], exit], "-i");
  assert.doesNotMatch(installed.stdout, /Open Settings → Browser transfer/);
  assert(existsSync(host));
  await runMenu(home, [...brave, ["Update helper", "3\r"], ["Remove the local helper", "y\r"], exit]);
  assert(!existsSync(host));
});

test("the GitHub wizard previews, checks the owner again and creates only on confirmation", linux, async t => {
  const home = fixture(t);
  const calls = join(home, "calls");
  writeFileSync(join(home, "gh"), '#!' + process.execPath + '\n' + `
    const fs = require("node:fs");
    fs.appendFileSync(process.env.HOME + "/calls", process.argv.slice(2).join(" ") + "\\n");
    const login = fs.existsSync(process.env.HOME + "/switch") &&
      fs.readFileSync(process.env.HOME + "/calls","utf8").trim().includes("\\n") ? "other" : "owner";
    console.log(JSON.stringify({ login, owner: { login }, private: true, full_name: "owner/test-repo" }));
  `, { mode: 0o700 });
  const plan = [[top, "3\r"], ["Repository name", "bad/name\r"], ["Dots alone", "test-repo\r"]];
  const run = answer => runMenu(home, [...plan, ["Create this repository?", answer + "\r"], exit], "--interactive");
  assert.match((await run("")).stdout, /github.com\/owner\/test-repo/);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /POST/);
  assert.match((await run("yes")).stdout, /Contents read and write/);
  assert.match(readFileSync(calls, "utf8"), /POST user\/repos .*private=true/);
  writeFileSync(calls, "");
  writeFileSync(join(home, "switch"), "");
  assert.match((await run("y")).stdout, /gh auth status/);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /POST/);
});

test("plain terminal shows only safe profiles, supports another region and waits without writes", linux, async t => {
  const home = fixture(t);
  writeFileSync(join(home, "aws"), '#!' + process.execPath + '\n' + `
    require("node:fs").appendFileSync(process.env.HOME + "/calls", process.argv.slice(2).join(" ") + "\\n");
    if (process.argv[2] === "configure") console.log("invalid name\\nwork");
    else console.log(JSON.stringify({ Account: "123456789012", Arn: "arn:aws:iam::123456789012:user/test" }));
  `, { mode: 0o700 });
  const { stdout } = await runMenu(home, [[top, "2\r"], ["How will you use Amazon S3?", "1\r"], ["2. work", "2\r"], ["Enter another region", "9\r"],
    ["AWS region", "eu-west-2\r"], ["No S3 connection yet", "1\r"], ["No S3 connection yet", "4\r"], [top, "q\r"]], "", "dumb");
  assert.match(stdout, /AWS account 123456789012 · eu-west-2/);
  assert.match(stdout, /Sync → Additional backups → Add S3 backup/);
  assert.doesNotMatch(stdout, /Change primary storage/);
  assert.equal(stdout.match(/Set up with AWS CLI → Start connection/g)?.length, 2);
  assert.match(stdout, /panel showing the setup ID open, then choose Refresh connections/);
  assert.doesNotMatch(stdout, /invalid name/);
  assert.deepEqual(readFileSync(join(home, "calls"), "utf8").trim().split("\n"),
    ["configure list-profiles", "sts get-caller-identity --region eu-west-2 --output json --profile work"]);
});

test("missing aws gives a setup hint and returns to the menu", linux, async t => {
  const { stdout } = await runMenu(fixture(t), [[top, "2\r"], ["How will you use Amazon S3?", "1\r"], exit]);
  assert.match(stdout, /Install the AWS CLI/);
});

test("missing browser sessions can be refreshed or canceled and Ctrl+C exits a field", linux, async t => {
  const { stdout } = await runMenu(fixture(t), [[top, "4\r"], ["Waiting for Send", "1\r"], ["Waiting for Send", "\x1b"],
    [top, "3\r"], ["Repository name", "\x03"]]);
  assert.match(stdout, /Click Receive in the destination browser/);
  assert.match(stdout, /Installation alone does not start a transfer/);
});

test("a newly listening receiver refreshes the waiting menu without approving a pair", linux, async t => {
  const home = fixture(t);
  const root = join(home, ".keyvault-browser");
  mkdirSync(root, { mode: 0o700 });
  let connected = false;
  async function listen(role, id, mode) {
    const path = join(root, role + "-" + id.repeat(32) + "-" + (Date.now() + 120000) + ".sock");
    const server = createServer(socket => { connected = true; socket.destroy(); });
    server.listen(path);
    t.after(() => server.close());
    await once(server, "listening");
    chmodSync(path, mode);
    return path;
  }
  await listen("send", "a", 0o600);
  const path = await listen("receive", "b", 0o660);
  const { stdout } = await runMenu(home, [[top, "4\r"], ["Waiting for Receive", () => {
    chmodSync(path, 0o600);
    return "";
  }], ["Send from", "\r"], ["Receive in", "\r"], ["Pair aaaaaaaaaaaa → bbbbbbbbbbbb", "\r"], exit]);
  assert.match(stdout, /Send ready · aaaaaaaaaaaa/);
  assert.match(stdout, /Click Receive in the destination browser/);
  assert(!connected);
});

test("verification explains where to connect, how to select the ID and where to open recovery files", linux, async t => {
  const home = fixture(t);
  const run = await runMenu(home, [[top, "6\r"], ["Verify backups · read only", "3\r"],
    ["Waiting for the extension", "3\r"], exit]);
  assert.match(run.stdout, /Settings → Verify backups → Connect to CLI/);
  assert.match(run.stdout, /Select both files in the extension only/);
});

test("a stale verification ID cannot trigger cloud access", linux, t => {
  const home = fixture(t);
  const run = spawnSync(process.execPath, ["dist/keyvault-browser.cjs", "verify", "deep", "a".repeat(12)], {
    env: { HOME: home }, encoding: "utf8", timeout: 3000 });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Connect to CLI/);
});

test("verification identifies a stale browser helper and clears the warning after updating it", linux, async t => {
  const home = fixture(t), id = "g".repeat(32);
  const install = [[top, "1\r"], ["Browser connection", "1\r"], ["Keyvault extension ID", id + "\r"]];
  await runMenu(home, [...install, ["Install the helper for chrome?", "y\r"], exit]);
  const file = join(home, ".keyvault-browser", "chrome.cjs");
  const bundle = readFileSync(file);
  writeFileSync(file, Buffer.alloc(bundle.length));
  const { stdout } = await runMenu(home, [[top, "6\r"], ["Verify backups · read only", "2\r"],
    ["Waiting for the extension", "2\r"], ["Browser connection", "1\r"], ["Update helper", "1\r"],
    ["Update the helper for chrome?", "y\r"], ["Waiting for the extension", "3\r"], exit]);
  assert.equal(stdout.match(/Helper update available for chrome/g)?.length, 1);
  assert.match(stdout, /chrome · g{32} · update available/);
  assert.deepEqual(readFileSync(file), bundle);
});
