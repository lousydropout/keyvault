// Via github-vault.mjs --wallet-compat [--s3-primary]. Only disposable profiles,
// synthetic records and in-memory providers participate in this test.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { cloudFixture } from "./cloud-fixture.mjs";
import { checkItems, createItems, testFavicons } from "./cloud-items.mjs";
import { expandLogin } from "./login-card.mjs";
import { records, openTestFields } from "./storage-matrix.mjs";

function files(input) {
  return JSON.parse(execFileSync("bun", ["--tsconfig-override", "./tsconfig.json", "../frontend/test/e2e/wallet-files.ts"],
    { cwd: "browser-extension", input: JSON.stringify(input), encoding: "utf8" }));
}
const same = (a, b, label) => assert(isDeepStrictEqual(a, b), label);
const local = (p, fields) => p.panel.evaluate(keys => chrome.storage.local.get(keys), fields);
const download = async (p, name, path) => {
  const wait = p.panel.waitForEvent("download");
  await p.click(name);
  await (await wait).saveAs(path);
};

async function walletOnly(p) {
  await p.click("Tools");
  await p.panel.getByRole("menuitem", { name: "New login" }).waitFor();
  assert.equal(await p.panel.getByRole("menuitem", { name: "Secure notes" }).count(), 0);
  await p.panel.keyboard.press("Escape");
  await p.click("Settings");
  await p.button("Wallet and storage").waitFor();
  assert.equal(await p.button("Site icons").count(), 0);
  await p.click("Vault");
  await expandLogin(p.panel, "demo.test");
  await p.click("Edit login");
  await p.panel.locator("#password-input").waitFor();
  for (const name of ["Site icon", "Cache favicon", "Refresh favicon"]) assert.equal(await p.button(name).count(), 0);
  await p.click("Cancel");
  await p.click("New login");
  await p.panel.locator("#URL").fill("https://new.example.test");
  assert.equal(await p.button("Site icon").count(), 0);
  assert.equal(await p.panel.getByLabel("Save this site’s favicon if available").count(), 0);
  await p.click("Cancel");
  console.log("PASS D13–D15 wallet omitted note, icon and favicon controls");
}

async function transfer(p, fixture, temp, passphrase) {
  await p.click("Settings");
  await p.click("Import and export");
  const path = join(temp, "login-export.json");
  await download(p, "Export encrypted JSON", path);
  const file = await readFile(path, "utf8");
  await p.panel.getByText("Export unencrypted CSV", { exact: true }).click();
  const wait = p.panel.waitForEvent("download");
  await p.click("Download CSV");
  await p.panel.getByLabel("Local vault passphrase", { exact: true }).fill(passphrase);
  await p.click("Confirm download");
  const csv = await readFile(await (await wait).path(), "utf8");
  assert.equal(csv.split(/\r?\n/).length, 3, "CSV must contain the header and two password logins only");
  return files({ file, csv, backup: fixture.backup, logins: fixture.logins });
}

async function receive(p, fixture, passphrase, mobile) {
  await p.click("Settings");
  await p.click("Import and export");
  const input = p.panel.getByLabel("Select encrypted JSON");
  const load = value => input.setInputFiles({ name: "transfer.json", mimeType: "application/json", buffer: Buffer.from(value) });
  const before = await local(p, ["pendingCreds"]);
  for (const [file, error] of [
    [JSON.stringify(fixture.backup), /Choose an encrypted Keyvault JSON/],
    [mobile.wrong, /Decryption failed/],
    [JSON.stringify(mobile.unknown), /Invalid login backup/],
    [JSON.stringify(mobile.badCounter), /Invalid login backup/],
  ]) {
    await load(file);
    await p.panel.getByText(error).waitFor();
    await p.button("Import encrypted JSON").waitFor();
    same(await local(p, ["pendingCreds"]), before, "Invalid file changed the wallet");
  }
  await load(mobile.returned);
  await p.visible("Imported 3. Skipped 0 duplicates.");
  await load(mobile.returned);
  await p.visible("Imported 0. Skipped 3 duplicates.");
  const read = await openTestFields(p, passphrase);
  const rows = await read("pendingCreds");
  assert.equal(rows.length, 3);
  for (const expected of fixture.logins) {
    const actual = rows.find(item => item.username === expected.username);
    assert(actual);
    const result = structuredClone(expected);
    if (result.otp.type === "hotp") result.otp.counter = "9007199254740994";
    same(actual, { ...result, id: actual.id, timestamp: actual.timestamp }, "Mobile round trip changed a supported field");
  }
  await load(JSON.stringify(mobile.old));
  await p.visible("Imported 1. Skipped 0 duplicates.");
  const after = await (await openTestFields(p, passphrase))("pendingCreds");
  assert(after.length === 4 && after[3].username === "previous" && after[3].password === "older-format");
  console.log("PASS F05 mobile → wallet, counter retained, wrong type, key, unknown or damaged structured data and duplicates blocked");
  console.log("PASS F05 legacy encrypted CSV-only file still accepted by both readers");
}

async function inspect(p, fixture, passphrase, source, revisions, expected) {
  const data = await local(p, ["jwk", "encrypteds", "pendingCreds", "githubPrimaryV1", "keypairs", "secretShares", "localContactsV1"]);
  const read = await openTestFields(p, passphrase, data);
  same(await read("jwk"), fixture.backup, "Original wallet key changed");
  const rows = await read("pendingCreds");
  const original = [3, 4, 6, 7, 8, 9].map(i => fixture.rows[i]);
  same(rows.filter(row => row.id !== fixture.rows[1].id && row.type < 4), original, "Current wallet rows changed");
  if (expected) same(rows, expected, "Unexpected cloud revisions");
  const primary = await read("githubPrimaryV1");
  assert.equal(primary.compact.count, rows.length);
  assert.equal(primary.point.count, revisions);
  for (const [index, type] of [["keypairs", 1], ["secretShares", 2]])
    same(await read(index), fixture.rows.filter(row => row.type === type), "Legacy index changed");
  if (source) {
    same(await read("localContactsV1"), JSON.parse(fixture.state.localContactsV1), "Wallet-only contact lost locally");
    assert(data.encrypteds === fixture.state.encrypteds, "Wallet ciphertext was rewritten");
  } else {
    assert(!data.localContactsV1 && !data.encrypteds, "Wallet-only state appeared in a clean profile");
  }
  return rows;
}

export async function walletCompatibility({ fresh, temp, passphrase, githubWrites, errors, s3 }) {
  const primary = s3 ? "S3" : "GitHub";
  const fixture = files({ ...records(), legacy: s3 });
  const p = await fresh(fixture.state);
  const { panel, click, visible } = p;
  // The settings section normally checks account counts. Model an empty
  // network, allowing only read calls. The source here is the local wallet.
  await panel.context().route(/^https:\/\/(evm\.astar\.network|mainnet\.base\.org)\//, route => {
    const body = route.request().postDataJSON();
    const reply = ({ method, id }) => {
      assert.equal(method, "eth_call");
      return { jsonrpc: "2.0", id, result: "0x" + "0".repeat(64) };
    };
    return route.fulfill({ json: Array.isArray(body) ? body.map(reply) : reply(body) });
  });
  await walletOnly(p);
  await transfer(p, fixture, temp, passphrase);
  console.log("PASS F05 wallet → mobile, active logins only, structured methods and mappings retained");
  await click("Wallet and storage");
  await click(s3 ? "Move to S3" : "Move vault to GitHub");
  const { access, stores, mount } = await cloudFixture(panel.context(), panel, errors);
  if (!s3) {
    await panel.getByLabel("Repository name", { exact: true }).fill("keyvault");
    await click("My private repo is ready");
    await p.connect();
    await click("Check repository");
  }
  const keyFile = join(temp, "wallet-key.json");
  await p.download(keyFile);
  same(JSON.parse(await readFile(keyFile)), fixture.backup, "Key changed during move");
  if (s3) await access("Primary S3");
  const submit = s3 ? "Move to S3" : "Switch to GitHub";
  // Corrupt one encrypted bundle after downloading the original key. The
  // valid prefix, visible login index and pending edits cannot authorize a partial move.
  const snapshot = () => local(p, ["pendingCreds", "step", "jwk", "githubPrimaryV1", "localContactsV1"]);
  const initial = await snapshot();
  const damaged = JSON.parse(fixture.state.encrypteds);
  const ciphertext = damaged[1].ciphertext;
  damaged[1].ciphertext = (ciphertext[0] === "A" ? "B" : "A") + ciphertext.slice(1);
  const setHistory = encrypteds => panel.evaluate(encrypteds => chrome.storage.local.set({ encrypteds }), encrypteds);
  await setHistory(JSON.stringify(damaged));
  await click(submit);
  await panel.getByText(/Cannot read all local records/).waitFor();
  same(await snapshot(), initial, "Unreadable history caused a partial move");
  assert.equal(githubWrites(), 0);
  assert([...stores.values()].every(store => store.size === 0));
  await setHistory(fixture.state.encrypteds);
  console.log("PASS unreadable wallet bundle stopped", primary, "move with no writes");
  await click(submit);
  await click("Sync");
  await visible("Verified on " + primary);
  await inspect(p, fixture, passphrase, true, 10, [1, 3, 4, 6, 7, 8, 9].map(i => fixture.rows[i]));
  assert.equal(await p.button("Blockchain").count(), 0);
  console.log("PASS wallet →", primary, "10 remote revisions, 7 current records, indexes and ciphertext retained, local contact stayed local");

  await click("Vault");
  await createItems(p);
  await click("Sync");
  await visible("Verified on " + primary);
  await click("Additional backups");
  await click("Add S3 backup");
  await access("S3");
  await click("Save and back up");
  const copy = panel.getByRole("article", { name: "S3 backup" });
  await copy.getByText("Up to date").waitFor();
  const expected = await inspect(p, fixture, passphrase, true, 14);
  // Saving an icon also saves a fresh version of its login.
  const additions = expected.slice(6);
  assert.deepEqual(additions.map(row => row.type), [4, 0, 5]);
  same(additions[1], { ...fixture.rows[1], timestamp: additions[1].timestamp }, "Icon changed its login");
  await click("Restore on another device");
  const primaryProof = join(temp, "primary-checkpoint.json");
  await download(p, "Download checkpoint", primaryProof);
  const proof = join(temp, "copy-checkpoint.json");
  await copy.getByText("Manage backup").click();
  const wait = panel.waitForEvent("download");
  await copy.getByRole("button", { name: "Download backup checkpoint" }).click();
  await (await wait).saveAs(proof);
  await panel.context().close();

  const before = structuredClone(stores), commits = githubWrites();
  const primaryProfile = await fresh();
  await mount(primaryProfile.panel.context(), primaryProfile.panel);
  await primaryProfile.click("Use " + primary);
  await primaryProfile.click("Restore");
  if (s3) await access("Primary S3", false, primaryProfile.panel);
  else {
    await primaryProfile.connect();
    await primaryProfile.panel.getByLabel("Repository name", { exact: true }).fill("keyvault");
    await primaryProfile.click("Check repository");
  }
  await primaryProfile.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(keyFile);
  await primaryProfile.panel.getByLabel(s3 ? "Signed checkpoint (optional)" : "Checkpoint receipt (optional)")
    .setInputFiles(primaryProof);
  await primaryProfile.click("Restore from " + primary);
  await primaryProfile.visible("Credentials");
  await primaryProfile.click("Sync");
  await primaryProfile.visible("Verified on " + primary);
  await inspect(primaryProfile, fixture, passphrase, false, 14, expected);
  console.log("PASS", primary, "primary recovered every revision without local wallet state");
  const b = await fresh();
  await mount(b.panel.context(), b.panel);
  const requests = [];
  await b.panel.context().route(/^https?:/, route => {
    const req = route.request();
    requests.push([req.method(), new URL(req.url()).hostname]);
    return req.method() === "GET" && new URL(req.url()).hostname === "objects.example.test"
      ? route.fallback() : route.abort();
  });
  await b.click("Use S3");
  await b.click("Restore");
  await access("S3", false, b.panel);
  await b.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(keyFile);
  await b.panel.getByLabel("Signed checkpoint (optional)").setInputFiles(proof);
  await b.click("Restore from S3");
  await b.visible("Credentials");
  await b.click("Sync");
  await b.visible("Verified on S3");
  await inspect(b, fixture, passphrase, false, 14, expected);
  await checkItems(b);
  const mobile = await transfer(b, fixture, temp, passphrase);
  await b.panel.context().close();
  assert(requests.length && requests.every(([method, host]) => method === "GET" && host === "objects.example.test"));
  same(stores, before, "Restore mutated S3");
  assert.equal(githubWrites(), commits);
  console.log("PASS", primary, "→ isolated S3 backup restore, exact history, no writes, no primary or local contacts");
  const c = await fresh({ step: "3", jwk: JSON.stringify(fixture.backup) });
  await receive(c, fixture, passphrase, mobile);
  await c.panel.context().close();

  // Edits are deliberate and separate from the read-only recovery checks.
  await checkItems(primaryProfile, true);
  await primaryProfile.click("Sync");
  await primaryProfile.visible("Verified on " + primary);
  const deleted = await inspect(primaryProfile, fixture, passphrase, false, 17);
  same(deleted.slice(0, 6), expected.slice(0, 6), "Deletion changed unrelated records");
  assert.equal(deleted.length, expected.length);
  assert(!JSON.stringify(deleted).includes("data:image/png"));
  assert.deepEqual(deleted.slice(6).map(row => [row.type, row.isDeleted]),
    [[0, false], [5, true], [4, true]]);
  await testFavicons(primaryProfile);
  assert.deepEqual(errors, []);
}
