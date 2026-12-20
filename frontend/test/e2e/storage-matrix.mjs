// Run through github-vault.mjs --storage-matrix [--s3-primary] so GitHub
// migration, backup and restore share the same intercepted provider fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { unwrapKey } from "../../../shared/vaultCrypto.ts";
import { cloudFixture } from "./cloud-fixture.mjs";
import { createItems, checkItems, markers } from "./cloud-items.mjs";
import { expandLogin } from "./login-card.mjs";

export const records = () => JSON.parse(execFileSync("bun", [
  "--tsconfig-override", "./tsconfig.json", "../frontend/test/e2e/storage-records.ts",
], { cwd: "browser-extension", encoding: "utf8" }));

const github = "https://api.github.com";
const bucket = "https://primary.example.test";
const copies = ["https://objects.example.test", "https://secondary.example.test"];
const name = host => host === github ? "GitHub" : "S3";
const target = host => host === bucket ? "Primary S3" : host === copies[0] ? "S3" : "Second S3";
const saved = p => p.panel.evaluate(() => chrome.storage.local.get(["jwk", "pendingCreds", "githubPrimaryV1", "keypairs"]));
const equal = (actual, expected, label) => assert(isDeepStrictEqual(actual, expected), label);

// Open only the test profile's boxes, using its known synthetic passphrase.
// Compare every revision, including tombstones, without printing record data.
export async function openTestFields(p, passphrase, data) {
  data ??= await saved(p);
  const header = await p.panel.evaluate(async () => (await chrome.storage.local.get("localVaultV1")).localVaultV1);
  const key = await unwrapKey(header.password, passphrase);
  async function read(field) {
    const box = data[field];
    assert.equal(box.sealed, 1);
    const bytes = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: Buffer.from(box.iv, "base64"), additionalData: Buffer.from("keyvault/local/v1/" + field),
    }, key, Buffer.from(box.data, "base64"));
    return JSON.parse(JSON.parse(new TextDecoder().decode(bytes)));
  }
  return read;
}

async function inspect(p, passphrase, fixture, credentials, hosts, expected) {
  const read = await openTestFields(p, passphrase);
  equal(await read("jwk"), fixture.backup, "Original vault key changed");
  const rows = await read("pendingCreds");
  const primary = await read("githubPrimaryV1");
  equal(rows.slice(0, 4), [0, 3, 4, 6].map(i => fixture.rows[i]), "Migration changed current records");
  assert.equal(primary.compact.count, rows.length);
  assert.equal(primary.point.count, 12);
  assert.equal(rows.length, 7);
  assert(!JSON.stringify(rows).includes("5281 draft"));
  if (expected) equal(rows, expected, "Restored history differs from the source");
  equal(await read("keypairs"), fixture.rows.filter(row => row.type === 1), "Legacy keypair index changed");
  const locations = [primary, ...primary.backups ?? []];
  assert.deepEqual(locations.map(({ repo }) => repo.destination?.url ?? repo.owner + "/" + repo.name),
    hosts.map(host => host === github ? "demo-user/keyvault" : host + "/bucket/vault"));
  for (const copy of locations) {
    const access = copy === primary ? copy.token : copy.access;
    if (copy.repo.destination) {
      const { id, secret, session } = credentials(copy.repo.destination.url);
      assert(access.kind === "s3" && access.id === id && access.secret === secret && (access.session ?? "") === (session ?? ""),
        "S3 access settings changed");
    } else assert(access === "synthetic-repo-token", "GitHub access settings changed");
    assert.equal(copy.point.count, primary.point.count);
    assert.equal(copy.point.digest, primary.point.digest);
    assert(!copy.error && copy.point.verified);
  }
  const algorithm = { name: "ECDSA", namedCurve: "P-256" };
  const signing = await crypto.subtle.importKey("pkcs8", Buffer.from(rows[0].passkeys[0].privateKey, "base64url"),
    algorithm, false, ["sign"]);
  const publicKey = await crypto.subtle.importKey("spki", Buffer.from(fixture.publicKey, "base64url"),
    algorithm, false, ["verify"]);
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const spec = { name: "ECDSA", hash: "SHA-256" };
  assert(await crypto.subtle.verify(spec, publicKey, await crypto.subtle.sign(spec, signing, challenge), challenge));
  return rows;
}

async function download(p, file, action) {
  const pending = p.panel.waitForEvent("download");
  await action();
  await (await pending).saveAs(file);
}

async function move(p, access, stores, temp, fixture, confirm) {
  const { panel, click, visible } = p;
  const before = await saved(p);
  await click("Change primary storage");
  await click("Move to S3");
  await click("Back");
  await click("Sync");
  await visible("Verified on GitHub");
  equal(await saved(p), before, "Cancelling a move changed the source");
  await click("Change primary storage");
  await click("Move to S3");
  const key = join(temp, "move.json");
  await download(p, key, async () => { await click("Download vault backup"); await confirm(); });
  equal(JSON.parse(await readFile(key)), fixture.backup, "Move offered a different key");
  await access("Primary S3");
  const region = panel.getByLabel("Signing region");
  await region.fill("us-west-2");
  await click("Move to S3");
  await panel.getByText(/S3 request failed \(403\)/).waitFor();
  assert.equal(stores.get(bucket + "/bucket/vault").size, 0);
  equal(await saved(p), before, "Wrong region changed the source");
  await region.fill("us-east-1");
  await panel.context().route(bucket + "/**/manifest.enc", route =>
    route.request().method() === "PUT" ? route.abort("connectionreset") : route.fallback());
  await click("Move to S3");
  await panel.getByText(/Could not reach storage/).waitFor();
  equal(await saved(p), before, "Interrupted move changed the source");
  assert(![...stores.get(bucket + "/bucket/vault").keys()].some(path => path.endsWith("manifest.enc")));
  await panel.context().unroute(bucket + "/**/manifest.enc");
  await click("Move to S3");
  await visible("Verified on S3");
  console.log("PASS B05 B13 cancelled, wrong region, interrupted manifest and retried move using a temporary session");
}

async function applyGroup(p, file) {
  await p.click("Settings");
  await p.click("Import and export");
  const input = p.panel.getByLabel("Import sync connections");
  const before = await saved(p);
  await input.setInputFiles(file);
  await p.click("Discard connections");
  await p.visible("Pending connections discarded.");
  equal(await saved(p), before, "Discard changed a working profile");
  await input.setInputFiles(file);
  const approve = p.panel.getByLabel("Change primary storage in this browser");
  await approve.waitFor();
  assert(await p.button("Verify and apply").isDisabled());
  await approve.check();
  await p.panel.evaluate(() => {
    const request = chrome.permissions.request;
    chrome.permissions.request = async () => { chrome.permissions.request = request; return false; };
  });
  await p.click("Verify and apply");
  await p.panel.getByText(/No connections were applied/).waitFor();
  equal(await saved(p), before, "Denied permission changed a working profile");
  await p.click("Verify and apply");
  // A changed primary remounts the dashboard, including the Settings page.
  // Verify the resulting role and history instead of a transient status.
  await approve.waitFor({ state: "detached" });
}

export async function storageMatrix({ source, keyFile, fixture, temp, passphrase, confirmExport,
  fresh, githubWrites, errors, s3Primary }) {
  const { panel, click, visible } = source;
  const { stores, mount, access, credentials } = await cloudFixture(panel.context(), panel, errors);
  const primary = s3Primary ? bucket : github;
  const hosts = [primary, ...copies];
  const proof = host => join(temp, new URL(host).hostname + ".json");
  const group = count => join(temp, "connections-" + count + ".json");
  const confirm = () => confirmExport(panel, passphrase);
  const copy = host => panel.getByRole("article", { name: "S3 backup" }).filter({ hasText: host });
  const action = (host, name) => copy(host).getByRole("button", { name, exact: true }).click();
  async function add(host) {
    await click("Add S3 backup");
    await access(target(host));
    await click("Save and back up");
    await copy(host).getByText("Up to date").waitFor();
  }
  await click("Sync");
  await visible("Verified on GitHub");
  assert.equal(githubWrites(), 1, "Expected one signed snapshot migration");
  const original = await saved(source);
  await click("Settings");
  await click("Import and export");
  await panel.getByLabel("Select encrypted JSON").setInputFiles({
    name: "future.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(fixture.unknownTransfer)),
  });
  await panel.getByRole("alert").or(panel.getByText(/Imported 1\./)).first().waitFor();
  equal(await saved(source), original, "Unknown structured export changed the local vault");
  await visible("Invalid login backup");
  console.log("PASS F05 unknown structured transfer rejected without importing its password CSV");
  await click("Vault");
  await createItems(source);
  await click("Sync");
  await visible("Verified on GitHub");
  await click("Additional backups");
  await add(copies[0]);
  const prior = githubWrites();
  if (s3Primary) await move(source, access, stores, temp, fixture, confirm);
  await click("Vault");
  await expandLogin(panel, "demo.test");
  await click("Edit login");
  await panel.getByPlaceholder("Optional notes").fill("after first backup");
  await click("Update credential");
  await click("Sync");
  await visible("Verified on " + name(primary));
  await click("Additional backups");
  await copy(copies[0]).getByText("Up to date").waitFor();
  assert.equal(githubWrites(), prior + (s3Primary ? 0 : 1));
  await add(copies[1]);
  await click("Restore on another device");
  await download(source, proof(primary), () => click("Download checkpoint"));
  for (const host of copies) {
    await copy(host).getByText("Manage backup").click();
    await download(source, proof(host), () => action(host, "Download backup checkpoint"));
  }
  const expected = await inspect(source, passphrase, fixture, credentials, hosts);

  assert.equal(expected.filter(row => row.type === 4).length, 1);
  assert.equal(expected.filter(row => row.type === 5).length, 1);
  const edited = expected.at(-1);
  equal(edited, { ...fixture.rows[1], timestamp: edited.timestamp, description: "after first backup" },
    "The note edit changed another login field");
  const before = structuredClone(stores), commits = githubWrites();
  const requests = [];
  const observe = ctx => ctx.on("request", req => {
    if (req.url().startsWith("https:")) requests.push([req.method(), new URL(req.url()).origin]);
  });
  observe(panel.context());
  // Export the list with two, one and zero backups. Disconnecting a
  // backup must not remove its objects or invalidate its existing receipt.
  for (let n = copies.length; n >= 0; n--) {
    await click("Settings");
    await click("Import and export");
    await download(source, group(n), async () => { await click("Export sync connections"); await confirm(); });
    const envelope = JSON.parse(await readFile(group(n)));
    assert.deepEqual(Object.keys(envelope).sort(), ["ciphertext", "format", "iv"]);
    await click("Sync");
    if (n) {
      await click("Additional backups");
      const host = copies[n - 1];
      await copy(host).getByText("Manage backup").click();
      await action(host, "Remove backup");
      await action(host, "Stop backing up");
      await copy(host).waitFor({ state: "detached" });
    }
  }
  await panel.context().close();
  const serialized = JSON.stringify([...stores.values()].map(store => [...store]));
  for (const marker of [...markers, "synthetic-private-marker", "Previous contact", "tenant-742",
    "synthetic-session", fixture.rows[0].otp.secret, fixture.rows[0].passkeys[0].privateKey, fixture.backup.secret])
    assert(!serialized.includes(marker), "Plaintext marker in S3 fixture");
  assert(requests.every(([method]) => method === "GET"));

  async function empty() {
    const p = await fresh();
    const ctx = p.panel.context();
    await mount(ctx, p.panel);
    assert.deepEqual(await saved(p), {});
    requests.length = 0;
    observe(ctx);
    return p;
  }
  async function finish(p, locations) {
    await p.click("Sync");
    await p.visible("Verified on " + name(locations[0]));
    await inspect(p, passphrase, fixture, credentials, locations, expected);
    await checkItems(p);
    await p.panel.context().close();
    assert(requests.every(([method]) => method === "GET"), "Unexpected recovery write");
    assert.deepEqual(new Set(requests.map(([, host]) => host)), new Set(locations));
    equal(stores, before, "Recovery changed S3");
    assert.equal(githubWrites(), commits);
  }
  for (const host of hosts) {
    const p = await empty();
    const ctx = p.panel.context();
    // The selected destination is the only available remote, including when
    // recovering from the second copy with both the primary and first offline.
    await ctx.route("https://**/*", route =>
      new URL(route.request().url()).origin === host ? route.fallback() : route.abort());
    await p.click("Use " + name(host));
    await p.click("Restore");
    if (host === github) {
      await p.connect();
      await p.panel.getByLabel("Repository name", { exact: true }).fill("keyvault");
      await p.click("Check repository");
    } else await access(target(host), false, p.panel);
    await p.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(keyFile);
    await p.panel.getByLabel(host === github ? "Checkpoint receipt (optional)" : "Signed checkpoint (optional)")
      .setInputFiles(proof(host));
    await p.click("Restore from " + name(host));
    await p.visible("Credentials");
    await finish(p, [host]);
    console.log("PASS", name(primary), "source, independent checkpoint restore from", new URL(host).hostname);
  }
  for (let n = 0; n <= copies.length; n++) {
    const p = await empty();
    const locations = hosts.slice(0, n + 1);
    await p.click("Restore from connections file");
    await p.panel.getByLabel("Vault key file").setInputFiles(keyFile);
    await p.panel.getByLabel("Encrypted connections file").setInputFiles(group(n));
    await p.click("Review connections");
    await p.button("Verify and restore").waitFor();
    assert.deepEqual(requests, []);
    if (n === 2) {
      const unavailable = primary + "/**";
      await p.panel.context().route(unavailable, route => route.abort());
      await p.click("Verify and restore");
      await p.panel.getByRole("alert").waitFor();
      assert.deepEqual(await saved(p), {});
      await p.panel.context().unroute(unavailable);
      if (!await p.button("Verify and restore").count()) await p.click("Review connections");
    }
    await p.click("Verify and restore");
    await p.visible("Credentials");
    await p.click("Sync");
    await p.visible("Verified on " + name(primary));
    await p.click("Verify backups");
    await p.panel.getByLabel("Check type").selectOption("deep");
    await p.click("Run deep verification");
    const report = p.panel.getByRole("region", { name: "Verification results" });
    await report.getByText(/Deep verification ·/).waitFor();
    await report.getByText(n ? "All backups match" : "Primary verified", { exact: true }).waitFor();
    const counts = [12, 2, 1, 2, 1, 1, 1];
    assert.deepEqual(await report.locator("td").allTextContents(), counts.flatMap(count => locations.map(() => String(count))));
    const active = await saved(p);
    await p.panel.getByLabel("Check type").selectOption("recovery");
    await p.panel.getByLabel("Vault key file").setInputFiles(keyFile);
    await p.panel.getByLabel("Encrypted sync connections", { exact: true }).setInputFiles(group(n));
    await p.click("Run recovery rehearsal");
    await report.getByText(/Recovery rehearsal ·/).waitFor();
    await report.getByText(n ? "All backups match" : "Primary verified", { exact: true }).waitFor();
    assert.equal(await p.panel.getByLabel("Vault key file").inputValue(), "");
    assert.equal(await p.panel.getByLabel("Encrypted sync connections", { exact: true }).inputValue(), "");
    equal(await saved(p), active, "Rehearsal changed the active vault");
    await finish(p, locations);
    console.log("PASS", name(primary), "connections, deep verification and rehearsal with", n, "backups, 12 revisions and 7 local records");
  }
  const p = await empty();
  await p.click("Use S3");
  await p.click("Restore");
  await access("S3", false, p.panel);
  await p.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(keyFile);
  await p.panel.getByLabel("Signed checkpoint (optional)").setInputFiles(proof(copies[0]));
  await p.click("Restore from S3");
  await p.visible("Credentials");
  await applyGroup(p, group(2));
  await finish(p, hosts);
  console.log("PASS C10 discard, switch approval, denied permission and retry from recovered S3 to", name(primary));
}
