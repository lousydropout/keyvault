// Run via github-vault.mjs --provider-rehearsal [--s3-primary].
// Only the packaged panel, disposable profiles and in-memory provider routes.
import assert from "node:assert/strict";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { cloudFixture } from "./cloud-fixture.mjs";
import { expandLogin } from "./login-card.mjs";

const git = "https://api.github.com";
const repo = git + "/repos/demo-user/keyvault";
const primaryS3 = "https://objects.example.test/bucket/vault";
const sessionCopy = "https://primary.example.test/bucket/vault";
const root = location => location + "/keyvault-v1/";
const manifest = location => root(location) + "manifest.enc";
const indexPath = location => location === git ? repo + "/contents/keyvault.json" : manifest(location);
const batchesPath = location => location === git ? repo + "/contents/keyvault-entries/" : root(location) + "objects/";
const note = "saved after retry";
const saved = p => p.panel.evaluate(() => chrome.storage.local.get(["jwk", "githubPrimaryV1", "pendingCreds", "keypairs"]));
const empty = async p => assert.deepEqual(Object.keys(await saved(p)), []);

// Enforce the rehearsal's scope before any fixture can accept a request.
// Record method and synthetic path only. Never log headers or file contents.
async function scope(p, locations, errors, readOnly = false) {
  const requests = [];
  const permitted = req => {
    const url = new URL(req.url()), path = url.origin + url.pathname;
    const method = req.method();
    if (readOnly && method !== "GET") return false;
    return locations.some(location => {
      if (location !== git) return ["GET", "PUT"].includes(method) && path.startsWith(root(location));
      if (method === "GET") return path === git + "/user" || path === repo || path.startsWith(repo + "/");
      if (method === "POST") return path === repo + "/git/trees" || path === repo + "/git/commits";
      return method === "PATCH" && path === repo + "/git/refs/heads/main";
    });
  };
  // The context observes even the failed reads intercepted by a page route.
  p.panel.context().on("request", req => {
    if (!/^https?:/.test(req.url())) return;
    if (!permitted(req)) errors.push("Unexpected provider or method in rehearsal");
    const url = new URL(req.url());
    requests.push({ method: req.method(), path: url.origin + url.pathname });
  });
  await p.panel.route(/^https?:/, route => permitted(route.request()) ? route.fallback() : route.abort());
  return requests;
}

async function fault(p, matches, status, operation, message) {
  let intercepted = 0;
  const handler = route => {
    if (!matches(route.request())) return route.fallback();
    intercepted++;
    return route.fulfill({ status });
  };
  await p.panel.route(/^https?:/, handler);
  try {
    await operation();
    await p.panel.getByText(message).first().waitFor();
    assert(intercepted > 0);
  } finally {
    await p.panel.unroute(/^https?:/, handler);
  }
}

async function create(p, github, access, key, stores, publications, requests) {
  const { panel, click } = p;
  if (github) {
    await click("Use GitHub");
    await panel.getByLabel("Repository name", { exact: true }).fill("keyvault");
    await click("My private repo is ready");
    await p.connect();
    await click("Check repository");
    await p.download(key);
    const createVault = () => click("Create GitHub vault");
    await fault(p, r => r.method() === "POST" && r.url() === repo + "/git/trees",
      403, createVault, /GitHub denied access/);
    await empty(p);
    assert.equal(publications(), 0);
    assert(requests.some(r => r.path === git + "/user"));
    assert(requests.some(r => r.path === repo));
    await createVault();
  } else {
    await click("Use S3");
    await p.download(key);
    const createVault = async () => { await access("S3"); await click("Create S3 vault"); };
    await panel.evaluate(() => {
      const original = chrome.permissions.request;
      chrome.permissions.request = async () => { chrome.permissions.request = original; return false; };
    });
    await createVault();
    await panel.getByText(/Allow access to this storage host/).waitFor();
    await empty(p);
    assert.equal(requests.length, 0);
    await fault(p, r => r.url() === manifest(primaryS3), 403, createVault, /S3 request failed \(403\)/);
    await empty(p);
    assert.equal(stores.get(primaryS3).size, 0);
    await fault(p, r => r.url().startsWith(root(primaryS3) + "checks/") && !!r.headers()["if-match"],
      403, createVault, /S3 denied the conditional write test/);
    await empty(p);
    const files = stores.get(primaryS3);
    assert.equal(files.size, 1);
    assert([...files.keys()].every(path => path.includes("/checks/")));
    await createVault();
  }
  await p.visible("Credentials");
  if (github) assert.equal(publications(), 1);
  console.log("PASS", github ? "Direct repository token, denied Contents write" : "Host denial, manifest 403 and denied conditional probe",
    "left no installed vault before retry");
}

async function download(p, file, action) {
  const wait = p.panel.waitForEvent("download");
  await action();
  await (await wait).saveAs(file);
}

export async function providerRehearsal({ fresh, key, temp, errors, github, publications, confirm, reader }) {
  const primary = github ? git : primaryS3, name = github ? "GitHub" : "S3";
  const both = [primary, sessionCopy];
  const p = await fresh();
  const { panel, click, visible } = p;
  const { access, stores, mount, state } = await cloudFixture(panel.context(), panel, errors);
  const requests = await scope(p, both, errors);
  await create(p, github, access, key, stores, publications, requests);
  await click("New login");
  await panel.locator("#URL").fill("https://demo.test");
  await panel.locator("#username").fill("demo-login");
  await panel.locator("#password-input").fill("synthetic-password");
  await click("Add credential");
  await click("Sync");
  await visible("Verified on " + name);
  await click("Additional backups");
  await click("Add S3 backup");
  await access("Primary S3");
  await click("Save and back up");
  const copy = panel.getByRole("article", { name: "S3 backup" });
  await copy.getByText("Up to date").waitFor();
  await copy.getByText(/Revision 1 ·/).waitFor();
  const remote = stores.get(sessionCopy);
  const first = structuredClone(remote);
  const commits = () => state.manifests + publications();
  assert.equal(commits(), 3);
  await click("Vault");
  await expandLogin(panel, "demo.test");
  await click("Edit login");
  await panel.getByPlaceholder("Optional notes").fill(note);
  const write = async () => { await click("Update credential"); await click("Sync"); };
  if (github) {
    await fault(p, r => r.url() === repo + "/git/trees", 429, write, /request limit was reached/);
  } else {
    await fault(p, r => r.method() === "PUT" && r.url().startsWith(root(primary) + "objects/"),
      503, write, /S3 request failed \(503\)/);
  }
  await visible("1 local change waiting");
  assert.equal(commits(), 3);
  assert(isDeepStrictEqual(remote, first));
  await click("Additional backups");
  await fault(p, r => r.method() === "PUT" && r.url() === manifest(sessionCopy),
    403, () => click("Sync now"), /Needs attention/);
  await visible("Verified on " + name);
  const index = new URL(manifest(sessionCopy)).pathname;
  await copy.getByText("Needs attention").waitFor();
  await copy.getByText(/Revision 1 ·/).waitFor();
  assert.equal(commits(), 4);
  assert(remote.get(index) === first.get(index));
  assert.equal(remote.size, first.size + 1); // Unpublished object after denied manifest.
  await copy.getByText("Manage backup", { exact: true }).click();
  await click("Update access");
  state.sessionRenewed = true;
  await access("Primary S3", true);
  await click("Verify and save");
  await copy.getByText("Up to date").waitFor();
  await copy.getByText(/Revision 2 ·/).waitFor();
  assert.equal(commits(), 5);
  assert(remote.get(index) !== first.get(index));
  assert.equal(publications(), github ? 3 : 0);
  assert.equal(requests.filter(r => r.method === "PATCH").length, github ? 3 : 0);
  for (const location of both.filter(location => location !== git)) {
    const attempts = requests.filter(r => r.method === "PUT" && r.path === manifest(location));
    // Three primary publications, or two backup publications plus one rejected PUT.
    assert.equal(attempts.length, 3);
  }
  console.log("PASS", name, "pending edit after", github ? 429 : 503,
    "then temporary S3 backup commit denied, session replaced and revision 2 published once");

  const receipts = [join(temp, "primary.json"), join(temp, "backup-receipt.json")];
  const group = join(temp, "group.json");
  await click("Restore on another device");
  await download(p, receipts[0], () => click("Download checkpoint"));
  if (!await p.button("Download backup checkpoint").isVisible())
    await copy.getByText("Manage backup", { exact: true }).click();
  await download(p, receipts[1], () => click("Download backup checkpoint"));
  await click("Settings");
  await click("Import and export");
  await download(p, group, async () => { await click("Export sync connections"); await confirm(panel); });
  await panel.context().close();
  const before = structuredClone(stores);
  for (const locations of [[primary], [sessionCopy], both]) {
    // Use distinct synthetic readers for receipts. The group carries the
    // original credentials, with the same GET-only ceiling on every route.
    state.reader = locations !== both;
    reader(state.reader);
    const target = await fresh();
    await mount(target.panel.context(), target.panel);
    const reads = await scope(target, locations, errors, true);
    await empty(target);
    if (locations === both) await restoreGroup(target, key, group, reads, primary);
    else await restoreOne(target, key, locations[0], receipts[both.indexOf(locations[0])], access, stores);
    await target.visible("Credentials");
    await expandLogin(target.panel, "demo.test");
    await target.click("Edit login");
    assert.equal(await target.panel.locator("#username").inputValue(), "demo-login");
    assert.equal(await target.panel.locator("#password-input").inputValue(), "synthetic-password");
    assert.equal(await target.panel.getByPlaceholder("Optional notes").inputValue(), note);
    await target.click("Cancel");
    await target.click("Sync");
    await target.visible("Verified on " + (locations[0] === git ? "GitHub" : "S3"));
    await target.click("Verify backups");
    await target.panel.getByLabel("Check type").selectOption("deep");
    const start = reads.length;
    await target.click("Run deep verification");
    const report = target.panel.getByRole("region", { name: "Verification results" });
    await report.getByText(/Deep verification ·/).waitFor();
    const success = report.getByText(locations === both ? "All backups match" : "Primary verified", { exact: true });
    await success.waitFor();
    for (const location of locations) {
      const batches = reads.slice(start).filter(r => r.path.startsWith(batchesPath(location)));
      assert.equal(new Set(batches.map(r => r.path)).size, 2);
    }
    await target.panel.getByLabel("Check type").selectOption("quick");
    const quick = reads.length;
    await target.click("Run quick check");
    await report.getByText(/Quick check ·/).waitFor();
    await success.waitFor();
    for (const location of locations)
      assert(reads.slice(quick).some(r => r.path === indexPath(location)));
    if (locations === both) await rehearse(target, key, group, report);
    await target.panel.context().close();
    assert.equal(commits(), 5);
    assert(isDeepStrictEqual(stores, before));
    assert.deepEqual(errors, []);
    console.log("PASS", name, locations === both ? "connections" : locations[0] === primary ? "primary" : "backup",
      "failed read, clean retry, deep and quick checks,", reads.length, "GET attempts and zero writes");
  }
}

async function restoreOne(p, key, location, receipt, access, stores) {
  const { panel, click } = p;
  const github = location === git;
  const provider = github ? "GitHub" : "S3";
  await click("Use " + provider);
  await click("Restore");
  if (github) {
    await p.connect();
    await panel.getByLabel("Repository name", { exact: true }).fill("keyvault");
    await click("Check repository");
  }
  await panel.getByLabel("Vault backup", { exact: true }).setInputFiles(key);
  await panel.getByLabel(github ? "Checkpoint receipt (optional)" : "Signed checkpoint (optional)").setInputFiles(receipt);
  const attempt = async () => {
    if (!github) await access(location === primaryS3 ? "S3" : "Primary S3", false, panel);
    await click("Restore from " + provider);
  };
  if (!github) {
    const path = manifest(location);
    const body = stores.get(location).get(new URL(path).pathname);
    assert(body);
    await panel.route(path, route => route.fulfill({ status: 200, body, headers: { etag: 'W/"weak"' } }));
    await attempt();
    await panel.getByText(/did not return a strong ETag/).waitFor();
    await empty(p);
    await panel.unroute(path);
  }
  const batch = batchesPath(location);
  await fault(p, r => r.url().startsWith(batch), 403, attempt, github ? /GitHub denied access/ : /S3 request failed \(403\)/);
  await empty(p);
  await attempt();
}

async function restoreGroup(p, key, group, reads, primary) {
  await p.click("Restore from connections file");
  await p.panel.getByLabel("Vault key file").setInputFiles(key);
  await p.panel.getByLabel("Encrypted connections file").setInputFiles(group);
  await p.click("Review connections");
  await p.button("Verify and restore").waitFor();
  assert.equal(reads.length, 0);
  const attempt = async () => {
    if (!await p.button("Verify and restore").count()) await p.click("Review connections");
    await p.click("Verify and restore");
  };
  const index = indexPath(primary);
  await fault(p, r => r.url().split("?")[0] === index, 503, attempt,
    primary === git ? /GitHub is unavailable/ : /S3 request failed \(503\)/);
  await empty(p);
  const start = reads.length;
  await fault(p, r => r.url().startsWith(root(sessionCopy) + "objects/"), 503, attempt, /S3 request failed \(503\)/);
  assert(reads.slice(start).some(r => r.path.startsWith(batchesPath(primary))));
  await empty(p);
  await attempt();
}

async function rehearse(p, key, group, report) {
  const { panel } = p;
  const original = await saved(p);
  await panel.getByLabel("Check type").selectOption("recovery");
  const vaultKey = panel.getByLabel("Vault key file");
  const connections = panel.getByLabel("Encrypted sync connections", { exact: true });
  async function run() {
    await vaultKey.setInputFiles(key);
    await connections.setInputFiles(group);
    await p.click("Run recovery rehearsal");
  }
  async function unchanged() {
    assert.equal(await vaultKey.inputValue(), "");
    assert.equal(await connections.inputValue(), "");
    assert(isDeepStrictEqual(await saved(p), original), "Rehearsal changed the working vault");
  }
  await fault(p, r => r.url() === manifest(sessionCopy), 403, run, /Check access and connectivity/);
  await report.getByText("Needs attention", { exact: true }).waitFor();
  await unchanged();
  await run();
  await report.getByText(/Recovery rehearsal ·/).waitFor();
  await report.getByText("All backups match", { exact: true }).waitFor();
  await unchanged();
  console.log("PASS C08 denied backup read and successful rehearsal retry, inputs cleared and active vault unchanged");
}
