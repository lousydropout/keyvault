import { checks, type Check, type HealthEndpoint } from "../../shared/backupHealth.ts";
import { shortId, type Endpoint } from "../../shared/browserTransfer.ts";
import { awsRegion, awsUrl } from "../../shared/s3Setup.ts";
import { githubPlan, githubSetup, validRepo } from "./githubSetup.ts";
import { manualSetup, profileName, profiles, s3Plan, s3Setup, vaultPolicy } from "./s3Setup.ts";
import { checkUnused, forgetReceipt, receipts } from "./s3Receipts.ts";
import { back, choose, confirm, field, quit } from "./terminal.ts";

type Host = {
  root: () => string;
  browsers: string[];
  extensionId: RegExp;
  installed: (browser: string) => string | undefined;
  needsUpdate: (browser: string) => boolean;
  install: (browser: string, id?: string) => void;
  checks: () => HealthEndpoint[];
  verify: (session: HealthEndpoint, mode: Check) => void;
  setups: () => string[];
  setupPath: (id: string) => string;
  sessions: () => Endpoint[];
  relay: (from: Endpoint, to: Endpoint) => void;
};

async function browserHost(host: Host) {
  const names = host.browsers;
  const ids = names.map(host.installed);
  const i = await choose("Browser connection · Linux", names.map((name, i) =>
    name + (ids[i] ? " · " + ids[i] + (host.needsUpdate(name) ? " · update available" : "") : " · not linked")));
  const browser = names[i], id = ids[i];
  if (id) {
    const action = await choose(browser + " · " + id, ["Update helper", "Link a different extension ID", "Remove helper"]);
    if (action === 2) {
      await confirm("Remove the local helper for " + browser + "?");
      return host.install(browser);
    }
    if (action === 0) {
      await confirm("Update the helper for " + browser + "?");
      return host.install(browser, id);
    }
  }
  console.log("Open " + (browser === "brave" ? "brave" : "chrome") +
    "://extensions and turn on Developer mode. Copy the ID under Keyvault.");
  const next = await field("Keyvault extension ID", s => host.extensionId.test(s), "Use the 32 letters a–p from the extension card.");
  console.log("This grants local helper access to " + next + (id ? " and replaces " + id : "") + ".");
  await confirm("Install the helper for " + browser + "?");
  host.install(browser, next);
}

async function github() {
  console.log("Use the same name as in the extension. GitHub CLI (gh) must be signed in.");
  const name = await field("Repository name", validRepo, "Use 1–100 letters, digits, dots, hyphens or underscores. Dots alone are invalid.");
  console.log("Checking your GitHub account…");
  const { login, description } = await githubPlan(name);
  console.log(description);
  await confirm("Create this repository?");
  await githubSetup(["--repo", name, "--apply", "--owner", login]);
}

const regions = [
  "us-east-1 · N. Virginia", "us-east-2 · Ohio", "us-west-2 · Oregon", "us-west-1 · N. California",
  "eu-west-1 · Ireland", "eu-central-1 · Frankfurt", "ap-southeast-1 · Singapore", "ap-northeast-1 · Tokyo",
];

const destinations = [
  {
    title: "Add an S3 backup · keep GitHub or your current primary",
    route: "Sync → Additional backups → Add S3 backup",
    hint: "If Add S3 backup is disabled, finish syncing your primary vault first.",
    button: "Save and back up",
  },
  {
    title: "Create a new vault with S3 as primary",
    route: "Use S3 or Google Drive → S3 compatible → Create",
    hint: "Choose Download vault backup and keep the key file separate from S3.",
    button: "Create S3 vault",
  },
  {
    title: "Move an existing vault to S3 · change primary storage",
    route: "Sync → Change primary storage → Move to S3 or Google Drive",
    hint: "Select S3 compatible and save your vault backup first. This changes primary storage in this browser.",
    button: "Move to S3",
  },
];

async function awsProfile() {
  console.log("Checking local AWS profiles…");
  const names = await profiles().catch(error => {
    if (error.code === "ENOENT") {
      console.error("Install the AWS CLI and sign in before setting up S3.");
      throw back;
    }
    console.log("Could not list AWS profiles. Choose the default or enter a profile name.");
    return [];
  });
  const p = await choose("AWS credentials", ["Use AWS CLI defaults", ...names, "Enter another profile name"]);
  return p === 0 ? undefined : names[p - 1] ?? await field("Profile name", s => profileName.test(s),
    "Use a profile name such as personal or work-admin.");
}

export async function reviewSetups(root: string) {
  const items = receipts(root);
  if (!items.length) return console.log("No S3 setup receipts from this CLI on this computer.");
  const receipt = items[await choose("Review or clean up S3 setups", items.map(r => r.bucket + " · " + r.region))];
  const { account, region, bucket } = receipt;
  console.log("AWS " + account + " · " + region + "\n" + awsUrl(receipt) + "\nCode  " + receipt.code);
  console.log("This local receipt records delivery details. Check Sync in Keyvault for the actual backup status.");
  const action = await choose("What next?", ["Return without changes", "Clean up an unused setup", "Forget this receipt only"]);
  if (action === 0) return;
  if (action === 2) {
    await confirm("Forget the code and cleanup reference? The AWS key and bucket will stay active.");
  } else {
    const profile = await awsProfile();
    const inspect = async () => {
      const { run } = await s3Plan({ region, profile, account, apply: false });
      return checkUnused(run, receipt, vaultPolicy(bucket));
    };
    console.log("Checking the AWS account, IAM key, policy and bucket contents…");
    const preview = await inspect();
    console.log("Stop any pending upload and discard this draft in Keyvault. This permanently removes the key, IAM user, " +
      preview.count + " test object version(s) and the unused bucket.");
    await confirm("Remove " + bucket + " from AWS account " + account + "?");
    const checked = await inspect();
    if (checked.count !== preview.count) throw Error("Bucket changed");
    await checked.remove();
    console.log("Removed the unused AWS setup. Discard the matching local draft if still present.");
  }
  forgetReceipt(root, receipt);
}

async function s3(host: Host) {
  const goal = destinations[await choose("1/4 · How will you use Amazon S3?", destinations.map(d => d.title))];
  console.log("\n2/4 · Choose an AWS account and region. This step only previews the setup.");
  const profile = await awsProfile();
  const r = await choose("Bucket region", [...regions, "Enter another region"]);
  const region = regions[r]?.split(" ")[0] ?? await field("AWS region", s => awsRegion.test(s), "Use a region code such as eu-west-2.");
  const args = ["--region", region, ...(profile ? ["--profile", profile] : [])];
  console.log("Checking your AWS account…");
  const plan = await s3Plan({ region, profile, apply: false });
  console.log("Profile · " + (profile ?? "AWS CLI defaults") + "\n" + plan.description);
  console.log("\n3/4 · Open the Keyvault extension in the browser you linked.");
  for (;;) {
    const ids = host.setups();
    if (!ids.length) {
      const linked = host.browsers.filter(browser => host.installed(browser));
      console.log(linked.length ? "Helper installed for " + linked.join(", ") + ". No need to reinstall for the same extension ID." :
        "First choose Install or update the browser helper below. Then return to your browser.");
      console.log(`
In the unlocked extension
  1. Open ${goal.route}.
     ${goal.hint}
  2. Choose Set up with AWS CLI → Start connection. Allow the browser prompt.
  3. Wait for a 32-character setup ID. The five-minute window starts when it appears.
     Keep the panel showing the setup ID open, then choose Refresh connections here.
If an error appears before the ID, follow the steps in the panel. Refresh alone cannot start a session.`);
    } else {
      console.log("Match the entire setup ID shown in the extension. IDs expire after five minutes.");
    }
    const i = await choose(ids.length ? "Choose the matching setup ID" : "No S3 connection yet",
      [...ids, "Refresh connections", "Install or update the browser helper", "Manual setup · show a new key in this terminal", "Return to main menu"]);
    if (i === ids.length) continue;
    if (i === ids.length + 1) {
      await browserHost(host);
      continue;
    }
    if (i === ids.length + 2) {
      console.log("Open " + goal.route + ". Use the manual fields below Set up with AWS CLI.");
      return manualSetup(host.root(), region, profile, plan.account, goal.button);
    }
    if (!ids[i]) return;
    console.log(goal.title + "\nAWS " + plan.account + " · " + region + " · setup " + ids[i]);
    console.log("Confirm only if the full ID matches. The next step creates AWS resources and may incur charges.");
    await confirm("IDs match? Create the bucket and IAM key and send it to this extension?");
    // Use the scripted path to re-check the account, history and recipient before writing.
    await s3Setup([...args, "--apply", "--account", plan.account, "--to", ids[i]], host.setupPath, goal.button);
    return;
  }
}

async function transfer(host: Host) {
  console.log("\nOpen Settings → Browser transfer in both unlocked profiles using the same vault key.");
  console.log("Choose Send in the source and Receive in the destination. Allow the helper in each browser.");
  console.log("Keep both sections open until delivery. IDs expire after three minutes.");
  for (;;) {
    const available = host.sessions();
    const send = available.filter(e => e.role === "send"), receive = available.filter(e => e.role === "receive");
    if (!send.length || !receive.length) {
      const linked = host.browsers.filter(browser => host.installed(browser));
      console.log("\n" + (linked.length ? "Helpers installed for " + linked.join(", ") + "." :
        "Install the helper for each browser first.") + " Installation alone does not start a transfer.");
      for (const role of ["send", "receive"] as const) {
        const name = role === "send" ? "Send" : "Receive";
        const ids = available.filter(e => e.role === role);
        console.log(ids.length ? name + " ready · " + ids.map(e =>
          shortId(e) + " (" + Math.ceil((e.until - Date.now()) / 1000) + "s left)").join(", ") :
          "Click " + name + " in the " + (role === "send" ? "source" : "destination") +
          " browser. Wait for the " + name + " ID.");
      }
      console.log("If you installed the helper after an error, click the missing button again in Keyvault.");
      console.log("Once both IDs are visible, choose Refresh connections if the list hasn’t updated.");
      const ids = available.map(e => e.id).sort().join();
      const action = await choose("Waiting for " + (!send.length ? "Send" : "Receive") + " · " +
        send.length + " sending, " + receive.length + " receiving",
        ["Refresh connections", "Install or update the browser helper", "Return to main menu"], false,
        () => ids !== host.sessions().map(e => e.id).sort().join());
      if (action === 2) throw back;
      if (action === 1) await browserHost(host);
      continue;
    }
    const from = send[await choose("Send from", send.map(shortId))];
    const to = receive[await choose("Receive in", receive.map(shortId))];
    await confirm("Pair " + shortId(from) + " → " + shortId(to) + "?");
    const current = host.sessions();
    for (const selected of [from, to]) {
      const matches = current.filter(e => shortId(e) === shortId(selected));
      if (matches.length !== 1 || matches[0].id !== selected.id || matches[0].role !== selected.role ||
          matches[0].until !== selected.until) throw Error("Expired or ambiguous session");
    }
    host.relay(from, to);
    return;
  }
}

async function verification(host: Host) {
  const mode = checks[await choose("Verify backups · read only", [
    "Quick check · compare live indexes and reuse verified batches",
    "Deep verification · download and check every original",
    "Recovery rehearsal · test your vault key and sync connections files",
  ])];
  for (;;) {
    const stale = host.browsers.filter(name => host.installed(name) && host.needsUpdate(name));
    if (stale.length) {
      console.log("\nHelper update available for " + stale.join(", ") + ". Older helpers can disconnect immediately.");
      console.log("Choose Install or update the browser helper → your browser → Update helper before connecting.");
    }
    console.log("\nIn the unlocked extension open Settings → Verify backups → Connect to CLI.");
    console.log("Allow the helper, keep the panel open and match the connection ID here.");
    if (mode === "recovery") console.log("Select both files in the extension only. No credentials go to this terminal.");
    const available = host.checks();
    const action = await choose(available.length ? "Choose the matching ID" : "Waiting for the extension", [
      ...available.map(e => e.id.slice(0, 12)), "Refresh connections", "Install or update the browser helper", "Return to main menu",
    ], false, available.length ? undefined : () => host.checks().length > 0);
    if (action < available.length) {
      const selected = available[action];
      const matches = host.checks().filter(e => e.id.slice(0, 12) === selected.id.slice(0, 12));
      if (matches.length === 1 && matches[0].id === selected.id && matches[0].until === selected.until)
        return host.verify(selected, mode);
      console.log("Expired or ambiguous ID. Reconnect in the extension.");
      continue;
    }
    if (action === available.length + 1) await browserHost(host);
    if (action === available.length + 2) throw back;
  }
}

export async function interactive(host: Host, cleanupOnly = false) {
  console.log("Keyvault · Owner CLI\nEnter passwords, tokens and keys only in the extension.");
  for (;;) {
    let failure = "Check the browser, extension ID and private home directory.";
    try {
      const action = cleanupOnly ? 4 : await choose("What would you like to do?", [
        "Connect a browser or manage its helper", "Set up Amazon S3", "Create a private GitHub repository",
        "Transfer secrets or sync connections", "Review or clean up S3 setups", "Verify backups", "Quit",
      ], true);
      if (action === 0) await browserHost(host);
      if (action === 1) {
        failure = "Check AWS CLI sign-in, permissions and the setup ID. Review AWS before retrying.";
        await s3(host);
      }
      if (action === 2) {
        failure = "Check that GitHub CLI is installed and run gh auth status. Check the repository name before retrying.";
        await github();
      }
      if (action === 3) {
        failure = "Check both IDs and open new sessions if they expired.";
        return await transfer(host);
      }
      if (action === 4) {
        failure = "Cleanup stopped. Check AWS permissions and resources. Keyvault refuses cleanup for vault data, unexpected objects or changed IAM access.";
        await reviewSetups(host.root());
      }
      if (action === 5) return await verification(host);
      if (action === 6) return;
    } catch (error) {
      if (error === quit) return;
      if (error !== back) console.error(failure);
      if (cleanupOnly && error !== back) process.exitCode = 1;
    }
    if (cleanupOnly) return;
  }
}
