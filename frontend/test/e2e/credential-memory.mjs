// Regression check for retained JS strings, not a secure-erasure test.
// Only use a disposable profile and synthetic data. Never write the snapshot.
import assert from "node:assert/strict";
import { extensionProfile } from "./extension-profile.mjs";

const { ctx, extensionId } = await extensionProfile();
try {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1, type: 0, timestamp: 1000 + i, url: "https://studio.example", username: "account-" + i + "@studio.example",
    password: "synthetic-password-" + crypto.randomUUID(), description: "synthetic-note-" + crypto.randomUUID(),
    formFields: [{ role: "hidden", label: "Tenant", value: "synthetic-field-" + crypto.randomUUID(),
      target: { id: "tenant" }, fill: true }],
    version: 1, isDeleted: false,
  }));
  const pass = "synthetic passphrase " + crypto.randomUUID();
  const imported = "synthetic-import-" + crypto.randomUUID();
  const secrets = rows.flatMap(row => [row.password, row.description, row.formFields[0].value]);
  const markers = [...secrets, imported, pass, ...rows.map(row => row.username)];
  const containsMarker = text => markers.some(marker => text.includes(marker));
  let logged = false;
  ctx.on("console", message => { logged ||= containsMarker(message.text()); });
  ctx.on("weberror", event => { logged ||= containsMarker(event.error().message); });
  const panel = ctx.pages()[0];
  const base = "chrome-extension://" + extensionId;
  await panel.goto(base + "/manifest.json");
  await panel.evaluate(pendingCreds => chrome.storage.local.set({ step: "3", pendingCreds }), JSON.stringify(rows));
  await panel.goto(base + "/side_panel/index.html");
  const button = name => panel.getByRole("button", { name, exact: true });
  const protectedStorage = async () => {
    const stores = await panel.evaluate(async () => Promise.all([
      chrome.storage.local.get(null), chrome.storage.session.get(null),
    ]));
    assert(stores[0].pendingCreds.sealed === 1 && !containsMarker(JSON.stringify(stores)), "Plaintext storage marker");
  };
  for (const name of ["password", "confirm"]) await panel.locator("[name=" + name + "]").fill(pass);
  await panel.getByRole("checkbox").check();
  await button("Encrypt local vault").click();
  await button("All sites (40)").click();
  const group = panel.getByRole("button", { name: /studio\.example.*40 logins/ });
  await group.waitFor();
  assert.equal(await panel.locator("article").count(), 0);
  await group.click();
  const accounts = panel.locator("article h3 button");
  await accounts.last().waitFor();
  assert.equal(await button("Copy password").count(), 0);
  await protectedStorage();
  const session = await ctx.newCDPSession(panel);
  await session.send("HeapProfiler.enable");
  async function retained() {
    await session.send("HeapProfiler.collectGarbage");
    const chunks = [];
    const collect = ({ chunk }) => chunks.push(chunk);
    session.on("HeapProfiler.addHeapSnapshotChunk", collect);
    await session.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
    session.off("HeapProfiler.addHeapSnapshotChunk", collect);
    const strings = JSON.parse(chunks.join("")).strings;
    const count = values => values.filter(value => strings.some(text => text.includes(value))).length;
    return { usernames: count(rows.map(row => row.username)), secrets: count(secrets), imported: count([imported]) };
  }
  assert.deepEqual(await retained(), { usernames: rows.length, secrets: 0, imported: 0 });
  console.log("PASS idle list retained usernames and no password, note or masked field markers after GC");
  await button("Settings").click();
  await button("Import and export").click();
  await button("Import from Chrome or Brave").click();
  await button("Choose CSV").waitFor();
  assert.equal((await retained()).secrets, 0, "CSV chooser retained saved secrets before file selection");
  await panel.getByLabel("Browser password CSV").setInputFiles({
    name: "one.csv", mimeType: "text/csv",
    buffer: Buffer.from("url,username,password\nhttps://studio.example,account-0@studio.example," + imported),
  });
  await button("Show saved details").waitFor();
  const preview = await retained();
  assert(preview.secrets <= 3, "CSV conflict retained unrelated vault records");
  assert.equal(preview.imported, 1);
  await button("Show saved details").click();
  await button("Show from file details").click();
  await button("Hide from file details").waitFor();
  await button("Cancel import").click();
  // The wizard restores focus on the next animation frame. Wait for that
  // transition before measuring references held by the previous document tree.
  await panel.waitForFunction(() => document.activeElement?.id === "import-passwords");
  const cancelled = await retained();
  assert.equal(cancelled.secrets, 0, "Cancelled preview retained saved secrets");
  assert.equal(cancelled.imported, 0, "Cancelled preview retained an imported password");
  console.log("PASS CSV chooser and cancellation released saved secrets, preview retained at most one matching record");
  await button("Vault").click();
  await button("All sites (40)").click();
  await group.click();
  await accounts.first().click();
  await button("Copy Tenant").waitFor();
  const text = await panel.textContent("body");
  assert(!secrets.some(value => text.includes(value)), "Expanded account exposed a masked field");
  await button("Edit login").click();
  await panel.locator("#password-input").waitFor();
  await protectedStorage();
  await button("Lock vault").click();
  await panel.getByText("Unlock Keyvault", { exact: true }).waitFor();
  assert.equal(await panel.locator("#password-input").count(), 0);
  assert(!containsMarker(await panel.content()), "Locked document retained a credential");
  assert.deepEqual(await retained(), { usernames: 0, secrets: 0, imported: 0 });
  assert(!logged, "A console message or uncaught error contained a credential marker");
  console.log("PASS lock during editing cleared sampled heap and DOM markers, storage and console checks passed");
} finally {
  await ctx.close();
}
