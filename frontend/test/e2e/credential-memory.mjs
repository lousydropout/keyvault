// Regression check for retained JS strings, not a secure-erasure test.
// Only use a disposable profile and synthetic data. Never write the snapshot.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const directory = await mkdtemp(join(tmpdir(), "keyvault-memory-"));
let context;
try {
  context = await chromium.launchPersistentContext(directory, {
    headless: true, channel: "chromium",
    args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  context.setDefaultTimeout(12000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const rows = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1, type: 0, timestamp: 1000 + i, url: "https://studio.example", username: "account-" + i + "@studio.example",
    password: "synthetic-password-" + crypto.randomUUID(), description: "synthetic-note-" + crypto.randomUUID(),
    version: 1, isDeleted: false,
  }));
  await worker.evaluate(pendingCreds => chrome.storage.local.set({ step: "3", pendingCreds }), JSON.stringify(rows));
  const panel = context.pages()[0];
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const button = name => panel.getByRole("button", { name, exact: true });
  await button("No passphrase").click();
  await panel.getByRole("checkbox").check();
  await button("Continue without passphrase").click();
  await button("All sites (40)").click();
  const group = panel.getByRole("button", { name: /studio\.example.*40 logins/ });
  await group.waitFor();
  assert.equal(await panel.locator("article").count(), 0);
  await group.click();
  await panel.locator("article h3 button").nth(rows.length - 1).waitFor();
  assert.equal(await button("Copy password").count(), 0);
  const session = await context.newCDPSession(panel);
  await session.send("HeapProfiler.enable");
  await session.send("HeapProfiler.collectGarbage");
  const chunks = [];
  session.on("HeapProfiler.addHeapSnapshotChunk", ({ chunk }) => chunks.push(chunk));
  await session.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  const strings = JSON.parse(chunks.join("")).strings;
  const count = key => rows.filter(row => strings.some(value => value.includes(row[key]))).length;
  const result = { usernames: count("username"), passwords: count("password"), notes: count("description") };
  assert.deepEqual(result, { usernames: rows.length, passwords: 0, notes: 0 });
  console.log("PASS idle list retained usernames and cleared synthetic password and note markers after GC");
} finally {
  await context?.close();
  await rm(directory, { recursive: true, force: true });
}
