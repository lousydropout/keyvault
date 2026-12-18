import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:net";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newSetup } from "../../shared/s3Setup.ts";
import { runMenu } from "./menu.mjs";
import { send } from "../src/nativeFrames.ts";
import { spawnSync } from "node:child_process";
import { vaultPolicy } from "../src/s3Setup.ts";
import { checkUnused, receipts, recordSetup } from "../src/s3Receipts.ts";

const linux = { skip: process.platform !== "linux" };
const item = { account: "123456789012", bucket: "keyvault-" + "a".repeat(24), region: "us-east-1",
  id: "AKIA" + "X".repeat(16), secret: "Y".repeat(40), proof: "abcd".repeat(8) };
const probe = { Key: "keyvault-v1/checks/" + crypto.randomUUID(), VersionId: "version", Size: 2, ETag: '"6654c734ccab8f440ff0825eb443dc7f"' };
const top = "What would you like to do?";
const start = [[top, "2\r"], ["How will you use Amazon S3?", "1\r"], ["AWS credentials", "1\r"], ["Bucket region", "1\r"]];
const exit = [top, "q"];
function fixture(t) {
  const home = mkdtempSync("/tmp/kv-delivery-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, ".keyvault-browser");
  mkdirSync(root, { mode: 0o700 });
  writeFileSync(join(home, "aws"), '#!' + process.execPath + '\n' + `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    const name = args[args.indexOf("--user-name")+1];
    fs.appendFileSync(process.env.HOME + "/calls", args[1]+"\\n");
    if (args[0] === "sts") console.log(JSON.stringify({ Account: "${item.account}", Arn: "arn:aws:iam::${item.account}:user/demo" }));
    if (args[1] === "create-access-key") console.log(JSON.stringify({AccessKey: { UserName: name, AccessKeyId: "${item.id}", SecretAccessKey: "${item.secret}" }}));
    if (args[1] === "list-access-keys") console.log(JSON.stringify({AccessKeyMetadata: [{UserName:name, AccessKeyId:"${item.id}"}]}));
    if (args[1] === "get-user-policy") console.log(JSON.stringify({PolicyDocument: ${JSON.stringify(vaultPolicy(item.bucket))}}));
    if (args[1] === "list-object-versions" || args[1] === "list-multipart-uploads") console.log(JSON.stringify({ IsTruncated: false }));
  `, { mode: 0o700 });
  return {home, root, calls: () => readFileSync(join(home,"calls"), "utf8")};
}

test("pipes cannot trigger a reveal or cleanup", linux, t => {
  const { home, calls } = fixture(t);
  for (const args of [["--interactive"], ["s3", "cleanup"]]) {
    const result = spawnSync(process.execPath, ["dist/keyvault-browser.cjs", ...args], {
      env: { HOME: home, PATH: home }, input: "SHOW\ny\n", encoding: "utf8", timeout: 3000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /needs a terminal/);
    assert.equal(result.stdout, "");
  }
  assert.throws(calls);
});

test("manual creation needs typed consent before provisioning and never stores the displayed key", linux, async t => {
  const { home, root, calls } = fixture(t);
  const manual = [...start, ["No S3 connection yet", "3\r"]];
  const declined = await runMenu(home, [...manual, ["Type SHOW", "y\r"], exit]);
  assert(!declined.stdout.includes(item.secret));
  assert(!calls().includes("create-bucket"));
  const { stdout } = await runMenu(home, [...manual, ["Type SHOW", "SHOW\r"], ["Press Enter when copied", "\r"], exit]);
  assert(stdout.includes(item.secret) && stdout.includes(item.id) && stdout.includes("Save and back up"));
  assert(!calls().includes("delete-"));
  const [receipt] = receipts(root);
  const saved = readFileSync(join(root, receipt.bucket + ".setup.json"), "utf8");
  assert(!saved.includes(item.secret) && !saved.includes(item.id));
});

test("a disconnect during bucket creation still offers a single manual handoff", linux, async t => {
  const { home, root, calls } = fixture(t);
  const { self } = await newSetup();
  const path = join(root, "s3-" + self.id + ".sock");
  const host = createServer(socket => {
    const watcher = watch(join(home, "calls"), () => {
      if (calls().includes("create-bucket")) socket.destroy();
    });
    socket.once("close", () => watcher.close());
    send(socket, self);
  });
  host.listen(path);
  t.after(() => host.close());
  await once(host, "listening");
  chmodSync(path, 0o600);
  const { stdout } = await runMenu(home, [...start, [self.id,"1\r"], ["IDs match?", "y\r"],
    ["Show this same key", "SHOW\r"], ["Press Enter when copied", "\r"], exit]);
  assert(stdout.includes(item.secret));
  assert.equal(calls().match(/create-bucket/g)?.length, 1);
  assert.equal(calls().match(/create-access-key/g)?.length, 1);
  assert(!calls().includes("delete-"));
});

for (const accept of [false, true]) test("lost receipt offers the same key and revokes on decline · " + accept, linux, async t => {
  const { home, root, calls } = fixture(t);
  const { self } = await newSetup();
  const path = join(root, "s3-" + self.id + ".sock");
  const host = createServer(socket => {
    send(socket, self);
    socket.once("data", () => socket.destroy());
  });
  host.listen(path);
  t.after(() => host.close());
  await once(host, "listening");
  chmodSync(path, 0o600);
  const { stdout } = await runMenu(home, [...start, [self.id,"1\r"], ["IDs match?", "y\r"],
    ["Show this same key", accept ? "SHOW\r" : "\r"], ...(accept ? [["Press Enter when copied", "\r"]] : []), exit]);
  assert.equal(stdout.includes(item.secret), accept);
  assert.equal(stdout.includes(item.id), accept);
  assert.equal(calls().includes("delete-access-key"), !accept);
  assert.equal(calls().match(/create-access-key/g)?.length, 1);
});

test("review is offline and cleanup rechecks the account and unused resources before removing them", linux, async t => {
  const { home, root, calls } = fixture(t);
  recordSetup(root, item);
  const review = [[top, "5\r"], [item.bucket, "1\r"]];
  const { stdout } = await runMenu(home, [...review, ["What next?", "1\r"], exit]);
  assert(stdout.includes(item.proof.slice(0, 8)) && !stdout.includes(item.proof));
  assert.throws(calls);
  const cleanup = [...review, ["What next?", "2\r"], ["AWS credentials", "1\r"]];
  await runMenu(home, [...cleanup, ["Remove " + item.bucket, "\r"], exit]);
  assert(!calls().includes("delete-"));
  await runMenu(home, [...cleanup, ["Remove " + item.bucket, "y\r"], exit]);
  assert.equal(calls().match(/get-caller-identity/g)?.length, 3);
  assert.match(calls(), /delete-access-key\ndelete-user-policy\ndelete-user\ndelete-bucket/);
  assert.deepEqual(receipts(root), []);
});

test("cleanup refuses changed IAM, incomplete scans, vault versions, unknown data and markers", linux, async t => {
  const { root } = fixture(t);
  recordSetup(root, item);
  const [receipt] = receipts(root);
  const policy = vaultPolicy(item.bucket);
  const answers = {
    "list-access-keys": { AccessKeyMetadata: [{ AccessKeyId: item.id, UserName:item.bucket }] },
    "get-user-policy": { PolicyDocument: policy },
    "list-multipart-uploads": { IsTruncated:false },
    "list-object-versions": { IsTruncated:false, Versions:[probe] },
  };
  const calls = [];
  const run = async args => { calls.push(args); return answers[args[1]]; };
  for (const [name, change] of [
    ["list-access-keys", { AccessKeyMetadata: [{ AccessKeyId: "AKIA"+"Z".repeat(16), UserName:item.bucket }] }],
    ["get-user-policy", { PolicyDocument: {} }],
    ["list-multipart-uploads", { Uploads:[{}] }],
    ["list-object-versions", { IsTruncated:true }],
    ["list-object-versions", { DeleteMarkers:[{}] }],
    ...["manifest.enc", "objects/key", "unrecognized"].map(path =>
      ["list-object-versions", { Versions:[probe, {...probe, Key:"keyvault-v1/"+path}] }]),
  ]) {
    const prior = answers[name];
    answers[name] = { ...prior, ...change };
    await assert.rejects(checkUnused(run, receipt, policy));
    answers[name] = prior;
  }
  const plan = await checkUnused(run, receipt, policy);
  assert(!calls.some(args => args[1].startsWith("delete")));
  await plan.remove();
  const deletion = calls.find(args => args[1] === "delete-object");
  assert(deletion.includes(probe.VersionId) && deletion.includes(probe.Key) && deletion.includes(item.account));
});
