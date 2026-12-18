import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { options, provision, vaultPolicy } from "../src/s3Setup.ts";
import { newSetup, setupSender, setupEndpoint, validateOffer } from "../../shared/s3Setup.ts";

const account = "123456789012";
const region = "us-west-2";
const secret = "x".repeat(40);
const id = "AKIA" + "A".repeat(16);
const offer = { account, region, secret, id, bucket: "keyvault-" + "a".repeat(24), proof: "c".repeat(32) };

test("S3 plans are read-only by default and apply pins account and full recipient ID", () => {
  assert.equal(options([]).apply, false);
  assert.equal(options(["--region", region, "--profile", "home"]).profile, "home");
  for (const args of [["--apply"], ["--apply", "--account", account], ["--apply", "--to", offer.proof],
    ["--to", "../foo"], ["--region", "eu-west-2.evil"], ["--profile", "--debug"],
    ["--profile", "x;bad"], ["--profile", "a", "--profile", "b"], ["--bucket", "existing"]]) {
    assert.throws(() => options(args));
  }
});

test("policy has only bucket listing, manifest and object read/write, and write-only probes", () => {
  const arn = "arn:aws:s3:::" + offer.bucket;
  assert.deepEqual(vaultPolicy(offer.bucket).Statement, [
    { Effect: "Allow", Action: "s3:ListBucket", Resource: arn },
    { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"], Resource: [
      arn + "/keyvault-v1/manifest.enc", arn + "/keyvault-v1/objects/*",
    ] },
    { Effect: "Allow", Action: "s3:PutObject", Resource: arn + "/keyvault-v1/checks/*" },
  ]);
});

test("browser-bound setup resists key substitution, cross-session delivery, tampering and expiry", async () => {
  const a = await newSetup(), b = await newSetup();
  const seal = await setupSender(a.self.id, a.self);
  const cipher = await seal(offer);
  assert(!cipher.includes(secret));
  assert.deepEqual(await a.open(cipher), offer);
  await assert.rejects(b.open(cipher));
  await assert.rejects(a.open((cipher[0] === "A" ? "B" : "A") + cipher.slice(1)));
  await assert.rejects(setupSender(a.self.id, { ...a.self, publicKey: b.self.publicKey }));
  await assert.rejects(setupSender(b.self.id, a.self));
  assert.throws(() => setupEndpoint({ ...a.self, until: 0 }));
  const changed = await setupSender(a.self.id, { ...a.self, until: a.self.until - 100 });
  await assert.rejects(a.open(await changed(offer)));
});

test("the browser accepts only dedicated bucket names and standard AWS destinations", () => {
  for (const change of [{ account: "x" }, { region: "us-east-1.invalid" }, { bucket: "existing" },
    { id: "ASIA" + "A".repeat(16) }, { secret: "" }, { proof: "123" }]) {
    assert.throws(() => validateOffer({ ...offer, ...change }));
  }
});

function fixture(fail = "") {
  const calls = [], output = [];
  const run = async args => {
    calls.push(args);
    if (args[1] === fail) throw Error(secret);
    if (args[1] === "create-access-key") return { AccessKey: {
      UserName: args[3], AccessKeyId: id, SecretAccessKey: secret,
    } };
  };
  return { calls, output, start: (deliver, location = region) =>
    provision(run, location, account, () => true, deliver, text => output.push(text)) };
}

for (const location of ["us-east-1", region]) {
  test("creates private versioned resources for " + location + " without leaking the secret", async () => {
    const { calls, output, start } = fixture();
    let received;
    await start(async data => { received = data; }, location);
    assert.equal(received.secret, secret);
    assert.equal(calls[0][3], received.bucket);
    assert.equal(calls[0].includes("LocationConstraint=" + location), location !== "us-east-1");
    assert.deepEqual(calls.map(args => args[1]), ["create-bucket", "put-public-access-block",
      "put-bucket-versioning", "create-user", "put-user-policy", "create-access-key"]);
    assert(calls[1].at(-1).includes("BlockPublicPolicy=true"));
    assert(calls[2].includes("Status=Enabled"));
    assert(calls[3].includes(received.bucket));
    assert(!JSON.stringify([calls, output]).includes(secret));
  });
}

test("an existing bucket or user is never reused, modified after a conflict or removed", async () => {
  for (const fail of ["create-bucket", "put-public-access-block", "put-bucket-versioning", "create-user"]) {
    const { calls, output, start } = fixture(fail);
    await assert.rejects(start(assert.fail), /incomplete/);
    assert.equal(calls.at(-1)[1], fail);
    assert(!JSON.stringify(output).includes(secret));
  }
});

test("cleanup is restricted to this run's IAM resources, including on a lost receipt", async () => {
  for (const [fail, removed] of [["put-user-policy", ["delete-user"]], ["create-access-key", ["delete-user-policy", "delete-user"]],
    ["", ["delete-access-key", "delete-user-policy", "delete-user"]]]) {
    const { calls, output, start } = fixture(fail);
    await assert.rejects(start(async () => { throw Error(secret); }), /incomplete/);
    assert.deepEqual(calls.filter(args => args[1].startsWith("delete")).map(args => args[1]), removed);
    assert(!JSON.stringify(output).includes(secret));
  }
});

test("failed revocation warns the owner and still removes the policy", async () => {
  const { calls, output, start } = fixture("delete-access-key");
  await assert.rejects(start(async () => { throw Error(secret); }));
  assert.equal(calls.at(-2)[1], "delete-user-policy");
  assert.match(output.join(" "), /cleanup incomplete/);
});

function fakeTools(t) {
  const home = mkdtempSync("/tmp/kv-setup-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const log = join(home, "calls");
  const program = `#!${process.execPath}
const args = process.argv.slice(2);
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (args[0] === "configure") console.log("enabled");
else if (args[0] === "sts") console.log(JSON.stringify({Account:"${account}",Arn:"arn:aws:iam::${account}:user/demo"}));
else if (args.at(-1) === "user") console.log(JSON.stringify({login:"test-owner"}));
else console.log(JSON.stringify({owner:{login:"test-owner"},private:true,full_name:"test-owner/my-vault"}));
`;
  for (const name of ["aws", "gh"]) writeFileSync(join(home, name), program, { mode: 0o700 });
  const run = (...args) => spawnSync(process.execPath, [resolve("dist/keyvault-browser.cjs"), ...args],
    { env: { HOME: home, PATH: home }, encoding: "utf8", timeout: 8000 });
  return { run, calls: () => readFileSync(log, "utf8").trim().split("\n").map(s => JSON.parse(s)) };
}

test("wrong AWS account or enabled CLI history stops before any resource creation", { skip: process.platform !== "linux" }, t => {
  const { run, calls } = fakeTools(t);
  const setup = pin => run("s3", "setup", "--apply", "--to", offer.proof, "--account", pin);
  assert.match(setup("000000000000").stderr, /account/);
  assert.match(setup(account).stderr, /history disabled/);
  assert.deepEqual(calls().map(row => row[0]), ["sts", "sts", "configure"]);
});

test("gh previews and checks the owner before creating a private initialized repo without reading a token", { skip: process.platform !== "linux" }, t => {
  const { run, calls } = fakeTools(t);
  const plan = ["github", "setup", "--repo", "my-vault"];
  assert.match(run(...plan).stdout, /Plan only/);
  assert.equal(run(...plan, "--apply", "--owner", "other").status, 1);
  assert.equal(calls().length, 2);
  assert.match(run(...plan, "--apply", "--owner", "test-owner").stdout, /Contents read and write/);
  assert.deepEqual(calls().at(-1), ["api", "--hostname", "github.com", "--method", "POST", "user/repos",
    "-f", "name=my-vault", "-F", "private=true", "-F", "auto_init=true"]);
  assert(calls().every(args => args[0] === "api"));
});
