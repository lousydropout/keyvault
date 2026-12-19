// Two independent extension stores, one wallet and vault key. The test wallet
// signs on a fresh loopback Hardhat chain. No sync cache participates.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { toFunctionSelector } from "viem";
import { expandLogin } from "./login-card.mjs";

const button = (panel, name) => panel.getByRole("button", { name, exact: true });
const click = (panel, name) => button(panel, name).click();

async function openPanel(profile, username = "demo") {
  await profile.call("dashboard");
  const panel = await profile.context.newPage();
  await panel.goto(new URL("/side_panel/index.html", profile.page.url()).href);
  await panel.locator("input[name=password]").fill("synthetic profile passphrase");
  await click(panel, "Unlock");
  await click(panel, "Vault");
  await expandLogin(panel, "example.test");
  await panel.getByText(username, { exact: true }).waitFor();
  return panel;
}

async function waitForHistory(panel, count) {
  for (let retry = 0; retry < 100; retry++) {
    const length = await panel.evaluate(async () => {
      const { encrypteds } = await chrome.storage.local.get("encrypteds");
      return JSON.parse(encrypteds ?? "[]").length;
    });
    if (length === count) return;
    await panel.waitForTimeout(100);
  }
  throw Error("Timed out waiting for " + count + " confirmed wallet entries");
}

async function checkBoth(panel) {
  await waitForHistory(panel, 3);
  await expandLogin(panel, "example.test");
  await panel.getByText("profile-one", { exact: true }).waitFor();
  await expandLogin(panel, "second.test");
  await panel.getByText("profile-two", { exact: true }).waitFor();
  assert.equal(await panel.locator("article h2 button").count(), 2);
  await click(panel, "Sync");
  await panel.getByText("No pending local changes", { exact: true }).waitFor();
}

export async function walletRace(a, b, webA, webB, restore) {
  const [first, second] = await Promise.all([openPanel(a), openPanel(b)]);
  await click(first, "Edit login");
  await first.locator("#username").fill("profile-one");
  await click(first, "Update credential");
  await expandLogin(first, "example.test");
  await first.getByText("profile-one", { exact: true }).waitFor();
  assert.equal(await a.call("pendingCount"), 1);
  await webA.bringToFront();
  await a.call("publishQueue");

  // Hold just the getEntries response, after the block has been mined.
  const selector = toFunctionSelector("getEntries(address,uint256,uint256)");
  const reading = Promise.withResolvers();
  const release = Promise.withResolvers();
  async function gate(route) {
    const calls = [route.request().postDataJSON()].flat();
    if (!calls.some(call => call.method === "eth_call" && call.params[0].data.startsWith(selector)))
      return route.continue();
    const response = await route.fetch();
    reading.resolve();
    await release.promise;
    await route.fulfill({ response });
  }
  await second.route("http://localhost:8545/**", gate);
  try {
    await click(second, "Refresh from chain");
    await Promise.race([reading.promise, second.waitForTimeout(8000).then(() => { throw Error("No chain read"); })]);
    await click(second, "New login");
    await second.locator("#URL").fill("https://second.test");
    await second.locator("#username").fill("profile-two");
    await click(second, "Add credential");
    await expandLogin(second, "second.test");
    await second.getByText("profile-two", { exact: true }).waitFor();
    assert.equal(await b.call("pendingCount"), 1);
  } finally {
    release.resolve();
    await second.unrouteAll({ behavior: "wait" });
  }
  await waitForHistory(second, 2);
  await expandLogin(second, "example.test");
  await second.getByText("profile-one", { exact: true }).waitFor();
  assert.equal(await b.call("pendingCount"), 1, "Remote history must preserve the local edit");
  console.log("PASS Hardhat read preserved the other profile's in-flight edit");

  await webB.bringToFront();
  await b.call("publishQueue");
  await Promise.all([first, second].map(panel => click(panel, "Refresh from chain")));
  await Promise.all([first, second].map(checkBoth));
  assert.equal(await a.call("pendingCount"), 0);
  assert.equal(await b.call("pendingCount"), 0);
  console.log("PASS Two Chromium profiles converged on both logins with no pending edits or duplicate uploads");
  await sameLoginRace(a, b, webA, webB, first, second, restore);
}

// Characterize manual wallet history, including undesirable outcomes. The
// legacy rows carry timestamps but no causal link to the edited revision.
// Each row below races two changes to ONE login. Each column is published
// together with every other change from that browser as a single transaction.
const races = [
  // site                   first upload    second upload    expected after both
  ["edit-newer-first",     ["one", 2],     ["two", 1],      "one"],
  ["edit-newer-last",      ["one", 1],     ["two", 2],      "two"],
  ["edit-tied",            ["one", 1],     ["two", 1],      "two"],
  ["different-fields",     ["one", 1],     ["note", 2],     "original+note"],
  ["delete-first-newer",   ["delete", 2],  ["two", 1],      "deleted"],
  ["delete-first-older",   ["delete", 1],  ["two", 2],      "two"],
  ["delete-first-tied",    ["delete", 1],  ["two", 1],      "two"],
  ["delete-last-newer",    ["one", 1],     ["delete", 2],   "deleted"],
  ["delete-last-older",    ["one", 2],     ["delete", 1],   "one"],
  ["delete-last-tied",     ["one", 1],     ["delete", 1],   "deleted"],
  ["same-deletion",        ["delete", 1],  ["delete", 1],   "deleted"],
  ["same-edit",            ["same", 1],    ["same", 1],     "same"],
];

async function refresh(panel, count) {
  await click(panel, "Refresh from chain");
  await waitForHistory(panel, count);
}

async function publish(profile, web) {
  await web.bringToFront();
  await profile.call("publishQueue");
}

async function sameLoginRace(a, b, webA, webB, first, second, restore) {
  const panels = [first, second];
  await Promise.all(panels.map(panel => click(panel, "Vault")));
  await a.call("changeLogins", races.map(([site]) => ({ site, operation: "add" })));
  await publish(a, webA);
  await Promise.all(panels.map(panel => refresh(panel, 4)));
  const devices = [a, b];
  await Promise.all(panels.map(panel => expandLogin(panel, "edit-newer-first.test")));
  const counts = () => Promise.all(devices.map(device => device.call("pendingCount")));
  assert.deepEqual(await counts(), [0, 0]);
  await Promise.all(devices.map((device, i) => device.call("changeLogins", [
    ...races.map(row => ({ site: row[0], operation: row[i + 1][0], offset: row[i + 1][1] })),
    { site: "unrelated-" + i, operation: "add" },
  ])));
  assert.deepEqual(await counts(), [races.length + 1, races.length + 1]);

  await publish(a, webA);
  await Promise.all(panels.map(panel => refresh(panel, 5)));
  // Only the two identical changes in B have been confirmed on the chain.
  assert.deepEqual(await counts(), [0, races.length - 1]);
  assert.equal((await b.call("currentLogins"))["unrelated-0"], "original");
  await publish(b, webB);
  await Promise.all(panels.map(panel => refresh(panel, 6)));
  assert.deepEqual(await counts(), [0, 0]);

  const clean = await restore();
  const freshPanel = await openPanel(clean, "profile-one");
  await waitForHistory(freshPanel, 6);
  const expected = {
    example: "profile-one", second: "profile-two",
    "unrelated-0": "original", "unrelated-1": "original",
    ...Object.fromEntries(races.map(([site, , , result]) => [site, result])),
  };
  for (const profile of [...devices, clean]) assert.deepEqual(await profile.call("currentLogins"), expected);
  for (const panel of [...panels, freshPanel]) {
    await expandLogin(panel, "unrelated-0.test");
    await expandLogin(panel, "unrelated-1.test");
    await expandLogin(panel, "delete-first-older.test");
    await panel.getByText("two", { exact: true }).first().waitFor();
    assert.equal(await panel.locator("article h2").filter({ hasText: "delete-first-newer.test" }).count(), 0);
  }
  console.table(races.map(([site, , , result]) => ({ site, result })));
  console.log("PASS Same-login races, exact acknowledgements, unrelated changes and fresh restore");
}

// Wallet primary + manual numbered GitHub backups. Exercise the real Push
// controls while replacing only the private repository's HTTP responses.
export async function githubBackups(a, b, web, writes, connectSecond) {
  const repo = "synthetic/periodic";
  const root = "https://api.github.com/repos/" + repo;
  const files = [];
  let full = false;

  await a.context.route("https://api.github.com/**", route => {
    const request = route.request();
    const url = request.url();
    if (request.method() === "GET" && url === root)
      return route.fulfill({ json: { id: 12, private: true, visibility: "private", full_name: repo, default_branch: "main" } });
    if (request.method() === "GET" && url === root + "/contents/entries")
      return route.fulfill({ json: (full ? Array(999).fill(files[0]) : files).map((file, i) => ({ name: i + ".enc", type: "file",
        sha: createHash("sha1").update("blob " + Buffer.byteLength(file) + "\0" + file).digest("hex") })) });
    if (request.method() === "PUT" && url === root + "/contents/entries/" + files.length + ".enc") {
      files.push(Buffer.from(request.postDataJSON().content, "base64").toString());
      return route.fulfill({ status: 201, json: {} });
    }
    return route.abort();
  });

  const [first, second] = await Promise.all([openPanel(a), openPanel(b)]);
  await click(first, "Settings");
  await click(first, "Wallet and storage");
  await click(first, "Add repository");
  await first.getByLabel("Repository URL").fill("https://github.com/" + repo);
  await first.getByLabel("Personal access token", { exact: true }).fill("github_pat_synthetic");
  await click(first, "Save repository");
  await first.locator("[data-repo-url]").waitFor();
  await click(first, "Vault");
  const initial = writes();
  const active = ["example.test"];
  // Two additions and a deletion. Save three snapshots while the blockchain
  // remains at its original single entry. Each file repeats the pending prefix.
  for (const [i, site] of ["alpha", "beta", "alpha"].entries()) {
    const operation = i === 2 ? "delete" : "add";
    await a.call("changeLogins", [{ site, operation }]);
    if (operation === "add") active.push(site + ".test");
    else active.splice(active.indexOf(site + ".test"), 1);
    await click(first, "Sync");
    await first.getByText(new RegExp("^" + (i + 1) + " changes? awaiting blockchain confirmation")).waitFor();
    await click(first, "GitHub backups");
    const row = first.locator("[data-repo-url]");
    await click(first, "Refresh status");
    await row.getByText(new RegExp("^" + files.length + " files? on GitHub")).waitFor();
    assert.equal(files.length, i === 0 ? 0 : i + 1);
    await row.getByRole("button", { name: "Push to GitHub backup synthetic/periodic", exact: true }).click();
    await row.getByText("Push complete").waitFor();
    assert.equal(files.length, i + 2);
    assert.equal(await a.call("pendingCount"), i + 1);
    assert.equal(writes(), initial, "A backup must never submit a wallet transaction");
    assert.deepEqual(await b.call("summarizeBackup", files), {
      rows: 1 + (i + 1) * (i + 2) / 2, active: [...active].sort(),
    });
    await click(first, "Vault");
  }
  assert.deepEqual(await b.call("currentLogins"), { example: "demo" });
  console.log("PASS Three manual GitHub backups kept the full pending queue and made no wallet writes");

  await click(first, "Sync");
  await web.bringToFront();
  const chain = first.locator('[data-chain-id="31337"]');
  await chain.getByRole("button", { name: "Push to Localhost", exact: true }).click();
  for (let i = 0; i < 100 && await b.call("chainCount") === 1; i++) await first.waitForTimeout(100);
  assert.equal(await b.call("chainCount"), 2, "Wallet must mine exactly one additional entry");
  await chain.getByRole("button", { name: "Pushing to Localhost" }).waitFor({ state: "hidden" });
  await click(first, "Vault");
  await Promise.all([first, second].map(panel => refresh(panel, 2)));
  assert.equal(writes(), initial + 1);
  assert.equal(files.length, 4);
  assert.equal(await a.call("pendingCount"), 0);
  for (const device of [a, b]) {
    assert.deepEqual(await device.call("currentLogins"), { example: "demo", alpha: "deleted", beta: "original" });
  }
  console.log("PASS One explicit blockchain push confirmed all three revisions on both profiles");

  // Four files do not cover a third chain entry when three were pending snapshots.
  await b.call("changeLogins", [{ site: "other-device", operation: "add" }]);
  await publish(b, await connectSecond());
  await refresh(first, 3);
  assert.equal(await a.call("pendingCount"), 0);
  await click(first, "Sync");
  await click(first, "GitHub backups");
  const row = first.locator("[data-repo-url]");
  await row.getByText("4 files on GitHub").waitFor();
  const push = row.getByRole("button", { name: "Push to GitHub backup synthetic/periodic", exact: true });
  assert(await push.isEnabled(), "A backup with extra snapshots must still offer to copy missing chain history");
  await push.click();
  await row.getByText("Push complete").waitFor();
  assert.deepEqual(await b.call("summarizeBackup", files), {
    rows: 11, active: ["beta.test", "example.test", "other-device.test"],
  });
  const complete = [...files];
  await click(first, "Refresh status");
  await row.getByText("6 files on GitHub").waitFor();
  assert(await push.isDisabled());

  // The repository filled up on another device. Push must re-read the
  // directory before the first PUT, even with a smaller count on screen.
  await a.call("changeLogins", [{ site: "over-limit", operation: "add" }]);
  await first.getByText(/1 change awaiting blockchain confirmation/).waitFor();
  await row.getByText("6 files on GitHub").waitFor();
  full = true;
  await push.click();
  await first.getByText(/would exceed the 999-file restore limit/).waitFor();
  assert.equal(await a.call("pendingCount"), 1);
  assert.deepEqual(files, complete);
  console.log("PASS the 999-file limit stopped a stale push and preserved the pending login");
  await click(first, "Settings");
  await click(first, "Wallet and storage");
  first.once("dialog", dialog => dialog.accept());
  await first.getByRole("button", { name: /Remove repository/ }).click();
  await first.locator("[data-repo-url]").waitFor({ state: "detached" });
  assert.deepEqual(files, complete);
  assert.equal(writes(), initial + 2);
  assert.equal(await a.call("chainCount"), 3);
  console.log("PASS copied later chain edits despite extra snapshots and disconnected without deleting files");
}

// Reject before broadcast, then lose the response to an approved transaction.
// Only the test wallet sees the hash until the user enters it on the website.
export async function walletRecovery(profile, web, writes, unrelatedHash) {
  const panel = await openPanel(profile);
  const initial = writes();
  await profile.call("changeLogins", [{ site: "frozen", operation: "add" }]);
  await click(panel, "Sync");
  await web.evaluate(() => {
    const send = window.localRpc;
    let attempts = 0;
    window.localRpc = async (method, params) => {
      if (method !== "eth_sendTransaction") return send(method, params);
      if (++attempts === 1) throw Object.assign(Error("User rejected request"), { code: 4001 });
      window.broadcast = await send(method, params);
      throw Error("Simulated lost reply");
    };
  });
  await web.bringToFront();
  await click(panel, "Push to Localhost");
  const retry = button(web, "Retry or check confirmation");
  await retry.waitFor();
  await panel.getByText(/Saved publication/).waitFor();
  assert.equal(writes(), initial);
  assert.equal(await profile.call("pendingCount"), 1);
  assert.equal(await profile.call("chainCount"), 1);
  console.log("PASS wallet rejected before broadcast and the pending edit and frozen batch survived");

  await retry.click();
  const input = web.getByLabel("Transaction hash from your wallet");
  await input.waitFor();
  assert.equal(writes(), initial + 1);
  assert.equal(await profile.call("pendingCount"), 1);
  await input.fill(unrelatedHash);
  await click(web, "Verify transaction");
  await web.getByText(/Transaction does not match/).waitFor();
  assert.equal(await profile.call("pendingCount"), 1);
  await profile.call("changeLogins", [{ site: "later", operation: "add" }]);
  // Give only the extension a mismatched receipt. A successful website
  // confirmation must not override independent verification in the panel.
  const url = "http://localhost:8545/**";
  await panel.route(url, async route => {
    if (route.request().postDataJSON().method !== "eth_getTransactionReceipt") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.result.from = "0x" + "a".repeat(40);
    await route.fulfill({ response, json });
  });
  await input.fill(await web.evaluate(() => window.broadcast));
  await click(web, "Verify transaction");
  await web.getByText(/synced successfully/).waitFor();
  await panel.getByText("Receipt mismatch", { exact: true }).waitFor();
  assert.equal(await profile.call("pendingCount"), 2);
  assert.equal(writes(), initial + 1);
  console.log("PASS unrelated hash and mismatched receipt did not retire either edit");

  await panel.unrouteAll({ behavior: "wait" });
  await web.close();
  await click(panel, "Check confirmation");
  await panel.getByText(/Saved publication/).waitFor({ state: "hidden" });
  await click(panel, "Vault");
  await refresh(panel, 2);
  assert.equal(await profile.call("pendingCount"), 1);
  assert.deepEqual(await profile.call("currentLogins"), { example: "demo", frozen: "original", later: "original" });
  assert.equal(await profile.call("chainCount"), 2);
  assert.equal(writes(), initial + 1);
  console.log("PASS verified saved hash without the website, retained newer edit and sent no duplicate");
}
