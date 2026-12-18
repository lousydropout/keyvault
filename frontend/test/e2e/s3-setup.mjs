// Real native host and browser, private temp HOME, fake aws executable and S3.
// The owner process has no real PATH, AWS config, credentials or network setup.
import { runMenu } from "../../../agent-cli/test/menu.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright-core";

const home = mkdtempSync("/tmp/kv-s3-");
const env = { HOME: home, XDG_CONFIG_HOME: join(home, ".config"), PATH: home };
const dist = join(home, "dist");
const cli = (...args) => promisify(execFile)(process.execPath,
  [resolve("agent-cli/dist/keyvault-browser.cjs"), ...args], { env, timeout: 25000 });
const secret = "Q".repeat(40);
const key = "AKIA" + "T".repeat(16);
const account = "123456789012";
const log = join(home, "aws.log");
const calls = () => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
let ctx;
try {
  writeFileSync(join(home, "aws"), `#!${process.execPath}
const args = process.argv.slice(2);
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (args[0] === "sts") console.log(JSON.stringify({ Account: "${account}", Arn: "arn:aws:iam::${account}:user/test" }));
else if (args[1] === "create-access-key") console.log(JSON.stringify({
  AccessKey: {UserName: args[args.indexOf("--user-name")+1], AccessKeyId: "${key}", SecretAccessKey: "${secret}"}
}));`, { mode: 0o700 });
  cpSync(resolve(process.env.KEYVAULT_DIST || "browser-extension/dist"), dist, { recursive: true });
  const manifestPath = join(dist, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath));
  manifest.optional_permissions = manifest.optional_permissions.filter(p => p !== "nativeMessaging");
  manifest.permissions.push("nativeMessaging");
  manifest.host_permissions.push("https://*.amazonaws.com/*");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  ctx = await chromium.launchPersistentContext(join(home, "profile"), {
    channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME },
    args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  ctx.setDefaultTimeout(10000);
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const errors = [];
  const objects = new Map();
  let denyProbe = false;
  ctx.on("weberror", e => errors.push(e.error().message));
  await ctx.route(/^https?:/, async route => {
    const req = route.request(), url = new URL(req.url());
    try {
      assert.match(url.hostname, /^keyvault-[a-f0-9]{24}\.s3\.us-west-2\.amazonaws\.com$/);
      assert.match(url.pathname, /^\/keyvault-v1\//);
      assert(req.headers().authorization.includes("Credential=" + key + "/"));
      // Check the generated IAM policy against the calls the browser actually makes.
      const policy = calls().find(row => row[1] === "put-user-policy" && row.includes(url.hostname.split(".")[0]));
      const arn = "arn:aws:s3:::" + url.hostname.split(".")[0] + url.pathname;
      const allowed = JSON.parse(policy[policy.indexOf("--policy-document") + 1]).Statement
        .filter(rule => rule.Effect === "Allow" && [rule.Resource].flat().some(pattern =>
          pattern.endsWith("*") ? arn.startsWith(pattern.slice(0, -1)) : arn === pattern))
        .flatMap(rule => rule.Action);
      if (req.method() === "GET" || req.headers()["if-match"]) assert(allowed.includes("s3:GetObject"));
      const object = url.href;
      if (req.method() === "PUT") {
        assert(allowed.includes("s3:PutObject"));
        if (denyProbe && url.pathname.includes("/checks/") && req.headers()["if-match"])
          return route.fulfill({ status: 403 });
        if (objects.has(object)) return route.fulfill({ status: 412 });
        objects.set(object, req.postData());
      }
      const body = objects.get(object);
      await route.fulfill({ status: body ? 200 : 404, headers: { etag: '"example"' }, body: body || "" });
    } catch (error) { errors.push(error.message); await route.abort(); }
  });
  const page = ctx.pages()[0];
  const click = name => page.getByRole("button", { name, exact: true }).click();
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("chrome-extension://" + id + "/side_panel/index.html");
  await click("No passphrase");
  await page.getByRole("checkbox").check();
  await click("Continue without passphrase");
  await click("Use S3 or Google Drive");
  await click("Download vault backup");
  await click("Set up with AWS CLI");
  await click("Start connection");
  await page.getByText(/Browser helper not found/).waitFor();
  await click("Cancel CLI setup");
  await cli("install", "chromium", id);
  cpSync(join(env.XDG_CONFIG_HOME, "chromium", "NativeMessagingHosts"),
    join(home, "profile", "NativeMessagingHosts"), { recursive: true });
  const run = async (goal = 0) => {
    const before = objects.size;
    await click("Set up with AWS CLI");
    await click("Start connection");
    await page.getByText(/Setup ID expires at/).waitFor();
    const plan = await page.locator("code").filter({ hasText: "--to" }).innerText();
    const args = plan.replace("us-east-1", "us-west-2").split(" ").slice(2);
    const preview = await cli(...args);
    assert.match(preview.stdout, /Plan only/);
    assert.equal(calls().at(-1)[0], "sts");
    const apply = preview.stdout.trim().split("\n").at(-1).split(" ").slice(2);
    const setupId = args.at(-1);
    await page.getByText(setupId, { exact: true }).waitFor();
    const result = (goal ? runMenu(home, [
      ["What would you like to do?", "2\r"], ["How will you use Amazon S3?", goal + "\r"],
      ["AWS credentials", "1\r"], ["Bucket region", "3\r"],
      [setupId, "1\r"], ["IDs match?", "y\r"], ["What would you like to do?", "q"],
    ]) : cli(...apply)).catch(error => error);
    await page.getByText(/Compare the AWS account/).waitFor();
    assert.equal(objects.size, before);
    assert(!((await page.textContent("body")).includes(secret)));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    return { result };
  };
  const draft = await run();
  const delivered = await draft.result;
  assert.ifError(delivered instanceof Error ? delivered : null);
  assert.match(delivered.stdout, /Delivery confirmed/);
  const local = await worker.evaluate(() => chrome.storage.local.get("pendingS3V1"));
  assert.equal(local.pendingS3V1.sealed, 1);
  assert(!JSON.stringify(local).includes(secret));
  assert.equal(objects.size, 0);
  await click("Finish later");
  await click("Set up with AWS CLI");
  await click("Discard pending setup");
  await click("Discard local draft");
  assert(!calls().some(args => args[1] === "delete-access-key"));
  console.log("PASS encrypted draft is acknowledged before any upload and can be discarded locally");
  const approved = await run(2);
  const code = await page.locator("strong.font-mono").innerText();
  const result = await approved.result;
  assert.equal(objects.size, 0);
  await click("Create S3 vault");
  assert.deepEqual(errors, []);
  assert.ifError(result instanceof Error ? result : null);
  assert.match(result.stdout, /Delivery confirmed/);
  assert.match(result.stdout, /click “Create S3 vault”/);
  assert(result.stdout.includes(code));
  await click("Sync");
  await page.getByText("Verified on S3", { exact: false }).first().waitFor();
  const manifests = () => [...objects.keys()].filter(url => url.endsWith("/keyvault-v1/manifest.enc"));
  assert.equal(manifests().length, 1);
  const original = objects.get(manifests()[0]);
  await click("Additional backups");
  await click("Add S3 backup");
  const backup = await run(1);
  const completed = await backup.result;
  assert.ifError(completed instanceof Error ? completed : null);
  await click("Finish later");
  await page.reload();
  await click("Sync");
  await click("Additional backups");
  await click("Add S3 backup");
  await click("Set up with AWS CLI");
  await page.getByText(/Compare the AWS account/).waitFor();
  assert(completed.stdout.includes(await page.locator("strong.font-mono").innerText()));
  denyProbe = true;
  const before = new Set(objects.keys());
  await click("Save and back up");
  await page.getByText(/GetObject and PutObject on keyvault-v1/).waitFor();
  const writes = [...objects.keys()].filter(key => !before.has(key));
  assert.equal(writes.length, 1);
  assert(writes[0].includes("/checks/"));
  denyProbe = false;
  await click("Save and back up");
  assert.match(completed.stdout, /click “Save and back up”/);
  assert.match(completed.stdout, /Delivery confirmed/);
  await page.getByRole("article", { name: "S3 backup" }).getByText("Up to date").waitFor();
  assert.equal(manifests().length, 2);
  await click("Add S3 backup");
  await click("Set up with AWS CLI");
  await page.getByRole("button", { name: "Start connection" }).waitFor();
  assert.equal(objects.get(manifests()[0]), original);
  assert.deepEqual(errors, []);
  console.log("PASS adding a separate S3 destination preserves the original primary");
  const saved = await worker.evaluate(() => chrome.storage.local.get(null));
  for (const data of [JSON.stringify(saved), JSON.stringify([...objects]), result.stdout, result.stderr]) {
    assert(!data.includes(secret) && !data.includes(key));
  }
  assert(!JSON.stringify(calls()).includes(secret));
  console.log("PASS owner CLI plan, encrypted native handoff, explicit approval and signed S3 setup");
} finally {
  await ctx?.close();
  rmSync(home, { recursive: true, force: true });
}
