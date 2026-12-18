import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { promisify } from "node:util";
import { awsRegion, awsUrl, setupEndpoint, setupId, setupSender, validateOffer, type S3Offer } from "../../shared/s3Setup.ts";
import { listenFrames, send } from "./nativeFrames.ts";

export const setupHelp = `  keyvault-browser s3 setup [--region us-east-1] [--profile NAME] [--to SETUP_ID]
  keyvault-browser s3 setup --apply --account ACCOUNT_ID --to SETUP_ID [--region REGION] [--profile NAME]

The default is a read-only plan. Install the current native host first. In a
new S3 vault or backup form choose Set up with AWS CLI and copy its command.
Use your own trusted AWS CLI and profile. Never paste AWS keys here.`;

type Run = (args: string[]) => Promise<unknown>;
type Options = { region: string; profile?: string; account?: string; to?: string; apply: boolean };

export const profileName = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/;

export async function profiles() {
  const { stdout } = await promisify(execFile)("aws", ["configure", "list-profiles"], {
    timeout: 10000, maxBuffer: 65536, encoding: "utf8",
    env: { ...process.env, AWS_PAGER: "", AWS_CLI_AUTO_PROMPT: "off" },
  });
  return stdout.split(/\r?\n/).filter(name => profileName.test(name));
}

export function options(args: string[]): Options {
  const flags = new Map<string, string>();
  while (args.length) {
    const name = args.shift()!;
    const value = name === "--apply" ? "yes" : args.shift();
    if (!["--apply", "--account", "--to", "--region", "--profile"].includes(name) || !value || flags.has(name))
      throw Error("Usage");
    flags.set(name, value);
  }
  const region = flags.get("--region") ?? "us-east-1";
  const profile = flags.get("--profile"), account = flags.get("--account"), to = flags.get("--to");
  const apply = flags.has("--apply");
  if (!awsRegion.test(region) || (profile && !profileName.test(profile)) ||
      (account && !/^\d{12}$/.test(account)) || (to && !setupId.test(to)) || (apply && (!account || !to))) throw Error("Usage");
  return { region, profile, account, to, apply };
}

export function vaultPolicy(bucket: string) {
  const arn = "arn:aws:s3:::" + bucket;
  const path = arn + "/keyvault-v1/";
  return { Version: "2012-10-17", Statement: [
    // A missing manifest returns 403 without ListBucket. Never share this bucket.
    { Effect: "Allow", Action: "s3:ListBucket", Resource: arn },
    // AWS requires both actions for If-Match, even for a deliberately failing probe.
    { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"],
      Resource: [path + "manifest.enc", path + "objects/*", path + "checks/*"] },
  ] };
}

const policyName = "KeyvaultSync";
const hex = (bytes: number) => randomBytes(bytes).toString("hex");

export async function provision(run: Run, region: string, account: string, live: () => boolean,
  deliver: (offer: S3Offer) => Promise<void>, log: (message: string) => void) {
  const bucket = "keyvault-" + hex(12);
  const user = ["--user-name", bucket];
  const destination = ["--bucket", bucket, "--expected-bucket-owner", account];
  let created = false, policy = false, key: string | undefined;
  async function step(...args: string[]) {
    if (!live()) throw Error("Setup closed");
    return run(args);
  }
  log("New S3 bucket and IAM user: " + bucket);
  try {
    await step("s3api", "create-bucket", "--bucket", bucket, "--object-ownership", "BucketOwnerEnforced",
      ...(region === "us-east-1" ? [] : ["--create-bucket-configuration", "LocationConstraint=" + region]));
    await step("s3api", "put-public-access-block", ...destination, "--public-access-block-configuration",
      "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true");
    await step("s3api", "put-bucket-versioning", ...destination, "--versioning-configuration", "Status=Enabled");
    await step("iam", "create-user", ...user);
    created = true;
    await step("iam", "put-user-policy", ...user, "--policy-name", policyName,
      "--policy-document", JSON.stringify(vaultPolicy(bucket)));
    policy = true;
    const result = await step("iam", "create-access-key", ...user) as {
      AccessKey: { AccessKeyId: string; SecretAccessKey: string; UserName: string };
    };
    const access = result.AccessKey;
    if (access.UserName !== bucket || !/^AKIA[A-Z0-9]{16}$/.test(access.AccessKeyId)) throw Error("Invalid AWS reply");
    key = access.AccessKeyId;
    const item = validateOffer({ account, region, bucket, id: key, secret: access.SecretAccessKey, proof: hex(16) });
    if (!live()) throw Error("Setup closed");
    await deliver(item);
    log("Keyvault confirmed S3 setup. Check Sync in the extension. Keep your vault backup and checkpoint separate from the bucket.");
  } catch {
    let incomplete = false;
    const cleanup = async (...args: string[]) => {
      try { await run(args); } catch { incomplete = true; }
    };
    if (key) await cleanup("iam", "delete-access-key", ...user, "--access-key-id", key);
    if (policy) await cleanup("iam", "delete-user-policy", ...user, "--policy-name", policyName);
    if (created) await cleanup("iam", "delete-user", ...user);
    log("Setup did not finish. Check S3 for " + bucket + ". The CLI never removes buckets or vault data.");
    if (incomplete) log("IAM cleanup incomplete. Revoke any remaining access keys and inspect IAM user " + bucket + ".");
    else if (created) log("Removed the new IAM user and its access.");
    throw Error("Setup incomplete");
  }
}

// No AWS output or user-supplied provider errors reach the terminal.
// The CLI history database can retain API responses. Treat missing settings
// (exit 1 without diagnostics) as the AWS default and fail closed on errors.
async function checkHistory(profile?: string) {
  const { stdout } = await promisify(execFile)("aws", ["configure", "get", "cli_history",
    ...(profile ? ["--profile", profile] : [])], {
    timeout: 10000, encoding: "utf8", env: { ...process.env, AWS_PAGER: "", AWS_CLI_AUTO_PROMPT: "off" },
  }).catch(error => {
    if (error.code === 1 && !error.stdout && !error.stderr) return { stdout: "" };
    throw Error("Cannot check AWS history");
  });
  if (stdout.trim() && stdout.trim() !== "disabled") {
    console.error("Use a profile with AWS CLI history disabled before creating an access key.");
    throw Error("AWS history");
  }
}

function aws({ region, profile }: Options): Run {
  return async args => {
    const { stdout } = await promisify(execFile)("aws", [...args, "--region", region, "--output", "json",
      ...(profile ? ["--profile", profile] : [])], {
      timeout: 45_000, maxBuffer: 64 * 1024, encoding: "utf8",
      env: { ...process.env, AWS_PAGER: "", AWS_CLI_AUTO_PROMPT: "off", AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "true",
        ...(args[1] === "create-access-key" ? { AWS_MAX_ATTEMPTS: "1" } : {}) },
    }).catch(() => { throw Error("AWS CLI failed"); });
    return stdout.trim() ? JSON.parse(stdout) : undefined;
  };
}

async function connect(path: string, id: string, run: Run, region: string, account: string, button?: string) {
  const socket = createConnection(path);
  let closed = false;
  let timer = setTimeout(cancel, 5000);
  let rejectPending: () => void;
  function cancel() {
    closed = true;
    socket.destroy();
    rejectPending?.();
  }
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    let receive: ((value: unknown) => void) | undefined;
    function next() {
      return new Promise<unknown>((resolve, reject) => {
        if (closed) return reject(Error("Closed"));
        receive = resolve;
        rejectPending = () => reject(Error("Disconnected"));
      });
    }
    const first = next();
    listenFrames(socket, value => {
      const handler = receive;
      receive = undefined;
      if (!handler) return cancel();
      handler(value);
    }, cancel);
    const hello = setupEndpoint(await first);
    const seal = await setupSender(id, hello);
    clearTimeout(timer);
    timer = setTimeout(cancel, hello.until - Date.now());
    await provision(run, region, account, () => !closed && Date.now() < hello.until, async item => {
      const cipher = await seal(item);
      if (closed) throw Error("Disconnected");
      const reply = next();
      send(socket, { cipher });
      console.log("\n" + (button ? "4/4 · " : "") + "Return to the Keyvault panel. Leave this terminal open.\n" +
        "Compare these details in the extension. You do not need to type the code.\n" +
        "  AWS account  " + account + " · " + region + "\n  Bucket       " + awsUrl(item) +
        "\n  Code         " + item.proof.slice(0, 8) + "\n" +
        (button ? "If everything matches, click “" + button + "” in the extension. Cancel if you see a different action." :
          "If everything matches, click Save and back up, Create S3 vault or Move to S3 for your chosen action.") +
        "\nAllow access to the bucket when prompted. Wait for confirmation here." +
        "\nSession expires at " + new Date(hello.until).toLocaleTimeString() + ".");
      const receipt = await reply as { proof: string };
      if (receipt?.proof !== item.proof) throw Error("Missing receipt");
    }, console.log);
  } finally {
    clearTimeout(timer);
    socket.destroy();
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

export async function s3Plan(opts: Options) {
  const run = aws(opts);
  const caller = await run(["sts", "get-caller-identity"]) as { Account: string; Arn: string };
  if (typeof caller.Account !== "string" || !/^\d{12}$/.test(caller.Account) || !caller.Arn?.startsWith("arn:aws:") || caller.Arn.endsWith(":root") ||
      (opts.account && caller.Account !== opts.account)) {
    console.error("Check your AWS account and profile. Use a non-root identity in a standard AWS region.");
    throw Error("Wrong account");
  }
  return { run, account: caller.Account, description: `AWS account ${caller.Account} · ${opts.region}
Create a new private, versioned bucket and dedicated IAM user with one long-lived access key.
Allow listing this bucket and reading and writing the vault manifest, objects and conditional checks.
No delete or administrative grants. S3 requests, storage and retained versions can incur charges.` };
}

export async function s3Setup(args: string[], socket: (id: string) => string, button?: string) {
  let opts: Options;
  try { opts = options(args); }
  catch { console.error(setupHelp); process.exitCode = 1; return; }
  const { run, account, description } = await s3Plan(opts);
  if (!button) console.log(description);
  if (!opts.apply) {
    console.log("Plan only. No changes made. To proceed, run:\nnode agent-cli/dist/keyvault-browser.cjs s3 setup --region " +
      opts.region + (opts.profile ? " --profile " + opts.profile : "") + " --apply --account " + account +
      " --to " + (opts.to ?? "SETUP_ID"));
    return;
  }
  await checkHistory(opts.profile);
  await connect(socket(opts.to!), opts.to!, run, opts.region, account, button);
}
