import { checkAccessibility } from "./accessibility.mjs";
import { expandLogin } from "./login-card.mjs";
// Run against a built extension. All GitHub calls go to the in-memory fixture.
// Never obtain a real token, create a remote repo or contact a wallet.
import { extensionProfile } from "./extension-profile.mjs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { mkdir, mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const { encode } = createRequire(resolve("browser-extension/package.json"))("@msgpack/msgpack");
let legacyFile;
const temp = await mkdtemp(join(tmpdir(), "kv-gh-"));
const profiles = [],
  errors = [],
  writes = [];
const device = process.env.GITHUB_TEST_DEVICE === "1";
let polls = 0, codes = 0;
let heldReply, interruptRef = false;
const setupToken = "synthetic-one-time";
const initialToken = "synthetic-repo-token";
let repoToken = initialToken;
let rejectedTokens = 0;
const otp = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const passphrase = "synthetic passphrase for tests";
const owner = "demo-user";
const repo = {
  id: 143,
  full_name: owner + "/keyvault",
  default_branch: "main",
  private: true,
  visibility: "private",
};
const base = "/repos/" + repo.full_name;
const path = "keyvault.json";
const snapshotPath = "keyvault-v1.json";
const dir = "keyvault-entries";
const versions = [];
const shaOf = (data) => createHash("sha1").update(data).digest("hex");
const tip = () => shaOf("commit" + writes.length);
const root = () => shaOf("tree" + writes.length);
let parts = new Map(), staged, commit;
function blob(path, text) {
  const bytes = Buffer.from(text);
  return { path, sha: shaOf("blob " + bytes.length + "\0" + text), size: bytes.length, content: bytes.toString("base64"), type: "file", encoding: "base64" };
}
const backup = join(temp, "backup.json");
let exists = false,
  file,
  offline = false;

async function routeGitHub(route) {
  const request = route.request(),
    url = new URL(request.url());
  if (url.origin === "https://github.com" && device) {
    const params = new URLSearchParams(request.postData());
    assert.equal(params.get("client_id"), "synthetic-client");
    assert.equal(params.has("client_secret"), false);
    if (url.pathname === "/login/device/code") {
      assert.equal(params.get("scope"), "repo");
      return route.fulfill({
        json: {
          user_code: "DEMO-CODE",
          device_code: "test-device-" + ++codes,
          verification_uri: "https://github.com/login/device",
          interval: 5,
          expires_in: codes === 2 ? 1 : 120,
        },
      });
    }
    assert.equal(url.pathname, "/login/oauth/access_token");
    assert.equal(params.get("device_code"), "test-device-" + codes);
    if (codes === 1) return route.fulfill({ json: { error: "access_denied" } });
    assert.equal(codes, 3, "Expired code must not be polled");
    return route.fulfill({
      json: ++polls === 1 ? { error: "authorization_pending" } : { access_token: repoToken },
    });
  }
  if (url.origin !== "https://api.github.com") {
    errors.push("Unexpected network access to " + url.host);
    return route.abort();
  }
  if (offline) return route.abort();
  const headers = await request.allHeaders();
  const { authorization: token, ...other } = headers;
  assert(!headers.cookie && !headers.referer, "GitHub request included cookies or a referrer");
  const payload = [url.href, request.postData(), ...Object.values(other)].join("\n");
  for (const marker of [initialToken, repoToken, setupToken, "synthetic-test-secret", otp, passphrase,
    "demo-login", "synthetic-password", "demo.test", "replacement-password", "extra-password"]) {
    assert(!payload.includes(marker) && !payload.includes(encodeURIComponent(marker)),
      "Unexpected plaintext outside GitHub authorization");
  }
  if (repoToken !== initialToken && token === "Bearer " + initialToken) {
    rejectedTokens++;
    return route.fulfill({ status: 401, json: { message: "Bad credentials" } });
  }
  assert(token === "Bearer " + setupToken || token === "Bearer " + repoToken, "Missing GitHub authorization");
  const send = (json, status = 200) => route.fulfill({ status, json });
  const action = request.method() + " " + url.pathname;
  if (action === "GET /user") return send({ login: owner });
  if (action === "POST /user/repos") {
    assert(!exists);
    assert.equal(token, "Bearer " + setupToken);
    assert.deepEqual(request.postDataJSON(), { name: "keyvault", private: true, auto_init: true });
    exists = true;
    return send(repo, 201);
  }
  assert.equal(token, "Bearer " + repoToken);
  if (!exists) return send({}, 404);
  if (action === "GET " + base) return send(repo);
  if (action === "GET " + base + "/commits/main") return send({ sha: "a".repeat(40) });
  if (action === "GET " + base + "/contents/entries") {
    assert.equal(url.searchParams.get("ref"), "a".repeat(40));
    return send([{ name: "0.enc", type: "file" }]);
  }
  if (action === "GET " + base + "/contents/entries/0.enc") {
    assert.equal(url.searchParams.get("ref"), "a".repeat(40));
    return send(legacyFile);
  }
  if (action === "GET " + base + "/commits") {
    assert.equal(url.searchParams.get("sha"), "main");
    assert.equal(url.searchParams.get("per_page"), "1");
    if (!file) parts.clear();
    return send([{ sha: tip(), commit: { tree: { sha: root() } } }]);
  }
  const child = shaOf(dir + root());
  if (action === "GET " + base + "/git/trees/" + root()) {
    const tree = file ? [{ path: file.path, type: "blob", mode: "100644", sha: file.sha }] : [];
    if (parts.size) tree.push({ path: dir, type: "tree", mode: "040000", sha: child });
    return send({ sha: root(), truncated: false, tree });
  }
  if (action === "GET " + base + "/git/trees/" + child) {
    const tree = [...parts.values()].map(entry => ({
      path: entry.path.slice(dir.length + 1), type: "blob", mode: "100644", sha: entry.sha,
    }));
    return send({ sha: child, truncated: false, tree });
  }
  if (action.startsWith("GET " + base + "/contents/")) {
    assert.equal(request.headers().accept, "application/vnd.github.object+json");
    assert.equal(url.searchParams.get("ref"), tip());
    const name = url.pathname.slice((base + "/contents/").length);
    const entry = name === file?.path ? file : parts.get(name);
    return entry ? send(entry) : send({}, 404);
  }
  if (action === "POST " + base + "/git/trees") {
    assert(repo.private);
    const body = request.postDataJSON();
    assert.equal(body.base_tree, root());
    staged = { sha: shaOf(JSON.stringify(body)), parts: new Map(parts) };
    const removesSnapshot = body.tree.some(item => item.path === snapshotPath && item.sha === null);
    assert.equal(removesSnapshot, file?.path === snapshotPath);
    for (const item of body.tree) {
      assert.equal(item.mode, "100644");
      assert.equal(item.type, "blob");
      if (item.path === path) {
        assert.deepEqual(Object.keys(JSON.parse(item.content)).sort(), ["ciphertext", "format", "iv", "signature"]);
        staged.file = blob(path, item.content);
      } else if (item.sha === null) {
        if (item.path !== snapshotPath) assert(staged.parts.delete(item.path));
      } else {
        assert(item.path.startsWith(dir + "/"));
        assert(!parts.has(item.path));
        staged.parts.set(item.path, blob(item.path, item.content));
      }
    }
    assert(staged.file);
    return send({ sha: staged.sha }, 201);
  }
  if (action === "POST " + base + "/git/commits") {
    const body = request.postDataJSON();
    assert.deepEqual(body.parents, [tip()]);
    assert.equal(body.tree, staged.sha);
    commit = shaOf("commit" + (writes.length + 1));
    return send({ sha: commit }, 201);
  }
  if (action === "PATCH " + base + "/git/refs/heads/main") {
    assert.deepEqual(request.postDataJSON(), { sha: commit, force: false });
    if (interruptRef) {
      interruptRef = false;
      return route.abort("connectionreset");
    }
    file = staged.file;
    parts = staged.parts;
    staged = undefined;
    writes.push(Buffer.from(file.content, "base64").toString());
    versions.push(new Map(parts));
    if (heldReply && !(await heldReply)) return route.abort();
    return send({ object: { sha: tip() } });
  }
  throw Error("Unexpected route " + action);
}

async function preview(panel, label) {
  for (const width of [320, 480, 360]) {
    await panel.setViewportSize({ width, height: 850 });
    await checkAccessibility(panel, label);
    assert(
      await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      label + " overflow at " + width,
    );
  }
  if (process.env.PANEL_SCREENSHOTS) {
    await mkdir(process.env.PANEL_SCREENSHOTS, { recursive: true });
    await panel.screenshot({ path: join(process.env.PANEL_SCREENSHOTS, label + ".png"), fullPage: true, animations: "disabled" });
  }
}

// Exercise an explicit browser error and the case where the browser reports
// success but the user cannot see a tab. Keep all URLs and clipboard writes local.
async function checkManualLink(panel, name, kind, blocked, repoName = "keyvault") {
  const link = panel.getByRole("link", { name, exact: true });
  const url = await link.getAttribute("href");
  if (kind === "repository") {
    assert.equal(url, "https://github.com/new?owner=@me&visibility=private&name=" + repoName);
  } else {
    const form = new URL(url);
    assert.equal(form.origin + form.pathname, "https://github.com/settings/personal-access-tokens/new");
    assert.deepEqual([...form.searchParams.keys()], ["name", "description"]);
    assert.equal(form.searchParams.get("name"), "Keyvault sync");
    assert.match(form.searchParams.get("description"), /Add permissions.*Contents.*Read and write/);
    const steps = await panel.getByRole("list", { name: "GitHub token setup" }).innerText();
    assert.match(steps, /Only select repositories/);
    assert.match(steps, /Add permissions.*Search for Contents and check it/);
    assert.match(steps, /Close the menu.*Contents.*Access.*Read and write/);
    const permissions = panel.getByRole("group", { name: "Expected GitHub permissions" });
    assert(await permissions.isVisible());
    const summary = (await permissions.innerText()).replace(/\s+/g, " ");
    assert.match(summary, /Repositories 2 Account 0 Contents Read and write Metadata Read-only/);
    assert.match(summary, /GitHub adds Metadata automatically/);
    await panel.getByText(/Leave All repositories and Administration off/).waitFor();
  }
  await panel.evaluate((block) => {
    window.openAttempt = null;
    window.copiedLink = "";
    chrome.tabs.create = async (options) => {
      window.openAttempt = options;
      if (block) throw new Error("Tab blocked");
      return { id: 999 };
    };
    navigator.clipboard.writeText = async (value) => {
      window.copiedLink = value;
    };
  }, blocked);
  await link.click();
  assert.deepEqual(await panel.evaluate(() => window.openAttempt), { url, active: true });
  const guide = panel.locator("details[open]").filter({ hasText: url });
  await guide.locator("code").waitFor();
  assert.equal(await guide.locator("code").textContent(), url);
  if (blocked) await guide.getByText(/couldn’t open a new tab/).waitFor();
  if (kind !== "repository") {
    assert.match(await guide.textContent(), /Developer settings.*Fine-grained tokens/);
    assert(await panel.getByRole("group", { name: "Expected GitHub permissions" }).isVisible());
  }
  await preview(panel, "github-manual-" + kind);
  await panel
    .getByRole("button", { name: kind === "repository" ? "Copy repository link" : "Copy token link" })
    .click();
  assert.equal(await panel.evaluate(() => window.copiedLink), url);
  await guide.locator("summary").click();
}

async function profile(moving = false, fresh = false, directory = "", reopenUrl, walletState) {
  const { ctx, extensionId } = await extensionProfile(directory, 10500);
  profiles.push(ctx);
  await ctx.addCookies([{ name: "test_session", value: "synthetic-cookie", url: "https://api.github.com/" }]);
  let disconnected = Boolean(reopenUrl);
  const panel = ctx.pages()[0];
  panel.on("pageerror", (e) => errors.push(e.message));
  await ctx.route(/^https?:/, async (route) => {
    try {
      if (disconnected) return route.abort();
      await routeGitHub(route);
    } catch (error) {
      errors.push(error.message);
      await route.abort();
    }
  });
  if (walletState) {
    await panel.goto("chrome-extension://" + extensionId + "/manifest.json");
    await panel.evaluate(data => chrome.storage.local.set(data), walletState);
  } else if (moving) {
    await panel.goto("chrome-extension://" + extensionId + "/manifest.json");
    await panel.evaluate(async () => {
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
        "encrypt",
        "decrypt",
      ]);
      const old = {
        id: 101,
        url: "previous.test",
        username: "prior login",
        password: "prior password",
        description: "",
        version: 1,
        type: 0,
        timestamp: 1500,
        isDeleted: false,
      };
      await chrome.storage.local.set({
        step: "3",
        jwk: JSON.stringify(await crypto.subtle.exportKey("jwk", key)),
        credsByUrl: JSON.stringify({ "previous.test": [[{ ...old, linkedSites: ["https://secondary.example.org"] }]] }),
        pendingCreds: JSON.stringify([{ ...old, id: 102, url: "queued.test", username: "pending login" }]),
      });
    });
  }
  await panel.setViewportSize({ width: 360, height: 850 });
  await panel.goto(reopenUrl ?? "chrome-extension://" + extensionId + "/side_panel/index.html");
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const visible = (text) => panel.getByText(text, { exact: true }).first().waitFor();
  if (reopenUrl) {
    await panel.locator("[name=password]").fill(passphrase);
    await click("Unlock");
    await visible("Credentials");
    return { panel, click, visible, button, reconnect() { disconnected = false; } };
  }
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(passphrase);
  await panel.locator("[name=confirm]").fill(passphrase);
  await click("Encrypt local vault");
  if (walletState) await visible("Credentials");
  else if (moving) {
    await click("Settings");
    await click("Wallet and storage");
    await click(moving === "s3" ? "Move to S3" : "Move vault to GitHub");
  } else {
    await button("Use GitHub").waitFor();
    await preview(panel, "storage-choice");
    if (!fresh) await click("Use GitHub");
  }
  async function connect(creating = false) {
    await panel
      .getByLabel(creating ? "One-time setup token" : "Repository token", { exact: true })
      .fill(creating ? setupToken : repoToken);
    await click("Connect GitHub");
    await button(creating ? "Create private repository" : "Check repository").waitFor();
  }
  async function download(file) {
    const wait = panel.waitForEvent("download");
    await click("Download vault backup");
    if (moving || walletState) await confirmExport(panel, passphrase);
    await (await wait).saveAs(file);
  }
  return { panel, click, visible, connect, download, button };
}
async function waitForWrites(n, count = () => writes.length) {
  for (let i = 0; i < 80 && count() < n; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(count(), n, errors.join(", "));
}
async function checkDisk(p) {
  const stored = await p.panel.evaluate(() => chrome.storage.local.get(null));
  assert.equal(stored.step, "4");
  assert.equal(stored.pubkey, undefined);
  for (const field of ["jwk", "pendingCreds", "githubPrimaryV1"]) assert.equal(stored[field].sealed, 1);
  for (const secret of [setupToken, initialToken, repoToken, otp, passphrase, "demo-login", "synthetic-password"])
    assert(!JSON.stringify(stored).includes(secret));
}
async function confirmExport(scope, password) {
  if (password) await scope.getByLabel("Local vault passphrase", { exact: true }).fill(password);
  await scope.getByRole("button", { name: "Confirm download", exact: true }).click();
}

async function checkExports({ panel, click, button }, password) {
  await click("Vault backup");
  const downloads = [];
  const record = download => downloads.push(download);
  panel.on("download", record);
  await click("Download vault backup");
  if (password) {
    await confirmExport(panel, "incorrect password");
    await panel.getByText(/Check your passphrase and try again/).waitFor();
    const input = panel.getByLabel("Local vault passphrase", { exact: true });
    assert.equal(await input.inputValue(), "");
    await confirmExport(panel, password);
    // Cancel while the key derivation is still running. A later attempt must
    // neither complete the previous request nor reuse the earlier proof.
  } else {
    await panel.getByText(/This browser has no vault passphrase/).waitFor();
    assert.equal(await panel.getByLabel("Local vault passphrase", { exact: true }).count(), 0);
  }
  await click("Cancel export");
  await click("Download vault backup");
  await button("Confirm download").waitFor();
  assert.equal(downloads.length, 0);
  const saved = panel.waitForEvent("download");
  await confirmExport(panel, password);
  const path = join(temp, "settings-backup.json");
  await (await saved).saveAs(path);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), JSON.parse(await readFile(backup, "utf8")));
  await click("Import and export");
  await panel.getByText("Export unencrypted CSV", { exact: true }).click();
  await panel.getByText(/Spreadsheet apps can treat saved text as formulas/).waitFor();
  await click("Download CSV");
  await button("Confirm download").waitFor();
  assert.equal(downloads.length, 1);
  const csv = panel.waitForEvent("download");
  await confirmExport(panel, password);
  const csvPath = join(temp, "settings.csv");
  await (await csv).saveAs(csvPath);
  // Exact contents exclude the authenticator seed, old login and provider tokens.
  const exported = await readFile(csvPath, "utf8");
  assert.deepEqual(exported.split(/\r?\n/), [
    "name,url,username,password,note",
    ",https://demo.test,second device,synthetic-password,",
  ]);
  assert.equal(downloads.length, 2);
  panel.off("download", record);
  console.log("PASS separate key and CSV confirmations with " + (password ? "fresh passphrase" : "device warning"));
}

async function logoutAndRestore(p, backupFile = backup) {
  const { panel, click, button, visible } = p;
  const another = await panel.context().newPage();
  another.on("pageerror", (error) => errors.push(error.message));
  await another.goto(panel.url());
  await another.locator("[name=password]").fill(passphrase);
  await another.getByRole("button", { name: "Unlock", exact: true }).click();
  await another.getByRole("button", { name: "Lock vault" }).waitFor();
  await panel.bringToFront();
  await visible("Verified on GitHub");
  const original = structuredClone(file);
  const checkpoint = join(temp, "checkpoint.json");
  await click("Sync");
  await click("Restore on another device");
  const savedReceipt = panel.waitForEvent("download");
  await click("Download checkpoint");
  await (await savedReceipt).saveAs(checkpoint);
  const count = writes.length;
  await click("Settings");
  const before = await panel.evaluate(() => chrome.storage.local.get(null));
  await click("Log out");
  await click("Review logout");
  const dialog = panel.getByRole("alertdialog");
  await dialog.getByText(repo.full_name).waitFor();
  const confirm = "Log out and clear local vault";
  assert(await button(confirm).isDisabled());
  await dialog.getByRole("checkbox").check();
  await click("Cancel");
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get(null)), before);
  await click("Review logout");
  assert(await button(confirm).isDisabled());
  await preview(panel, "github-logout");
  const path = join(temp, "before-logout.json");
  const download = panel.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download vault backup" }).click();
  await confirmExport(dialog, passphrase);
  await (await download).saveAs(path);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), JSON.parse(await readFile(backupFile, "utf8")));
  await panel.evaluate(async () => {
    await chrome.storage.session.set({ transient: "old session" });
    await chrome.storage.local.set({ walletAddress: "old address" });
  });
  await dialog.getByRole("checkbox").check();
  await click(confirm);
  await visible("Protect this browser");
  await another.getByText("Protect this browser").waitFor();
  await preview(panel, "github-logged-out");
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get(null)), {});
  assert.deepEqual(await panel.evaluate(() => chrome.storage.session.get(null)), {});
  assert.deepEqual(file, original);
  await panel.reload();
  await visible("Protect this browser");
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(passphrase + " new");
  await panel.locator("[name=confirm]").fill(passphrase + " new");
  await click("Encrypt local vault");
  await another.getByText("Unlock Keyvault").waitFor();
  await another.close();
  await click("Use GitHub");
  await click("Restore");
  await p.connect();
  await click("Check repository");
  await panel.getByLabel("Vault backup").setInputFiles(path);
  assert(await button("Restore from GitHub").isDisabled());
  await panel.getByLabel("Checkpoint receipt (optional)").setInputFiles(checkpoint);
  await click("Restore from GitHub");
  if (backupFile === backup) {
    await expandLogin(panel);
    await visible("demo-login");
    await button("Copy one-time code").waitFor();
  } else {
    await expandLogin(panel, "previous.test");
    await visible("prior login");
    await expandLogin(panel, "queued.test");
    await visible("pending login");
  }
  await checkDisk(p);
  const after = await panel.evaluate(() => chrome.storage.local.get("localVaultV1"));
  assert.notEqual(after.localVaultV1.recovery, before.localVaultV1.recovery);
  assert.equal(writes.length, count);
  assert.deepEqual(file, original);
  await click("Sync");
  await visible("Verified on GitHub");
  console.log("PASS cancelled, logged out across panels, cleared both stores and restored in place without remote writes");
}
async function logoutDuringWrite(p) {
  const { panel, click, visible } = p;
  await expandLogin(panel, "demo.test");
  await panel.locator("article").filter({ hasText: "demo.test" }).getByLabel("Edit login").click();
  await panel.locator("#username").fill("before-logout");
  const count = writes.length;
  let release;
  heldReply = new Promise(resolve => { release = resolve; });
  try {
    await click("Update credential");
    await waitForWrites(count + 1);
    await click("Settings");
    await click("Log out");
    await click("Review logout");
    const dialog = panel.getByRole("alertdialog");
    await dialog.getByText(/1 pending change/).waitFor();
    await dialog.getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
  } finally {
    release(true);
    heldReply = undefined;
  }
  // Allow the late acknowledgement to reach the still-open document while
  // a clean profile reads the committed record.
  const restored = await restore(backup);
  await expandLogin(restored.panel, "demo.test");
  await restored.visible("before-logout");
  await visible("Protect this browser");
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get(null)), {});
  assert.deepEqual(await panel.evaluate(() => chrome.storage.session.get(null)), {});
  await panel.reload();
  await visible("Protect this browser");
  assert.equal(writes.length, count + 1);
  assert.deepEqual(errors, []);
  console.log("PASS A11 late GitHub acknowledgement left both stores empty and the committed edit recoverable");
}

async function editDeleteRace(a, deleteFirst, keepLocal, s3) {
  const provider = s3 ? "S3" : "GitHub";
  const count = s3 ? () => s3.state.manifests : () => writes.length;
  const open = s3 ? s3.restore : directory => restore(backup, directory);
  const directory = join(temp, "offline-profile");
  let b = await open(directory);
  async function change(p, remove) {
    await expandLogin(p.panel, "demo.test");
    if (remove) {
      await p.click("Delete login");
      await p.click("Confirm delete");
    } else {
      await p.click("Edit login");
      await p.panel.locator("#username").fill("edited-account");
      await p.click("Update credential");
    }
    await p.visible("Credentials");
  }
  // The offline browser has two pending changes. Restart it before allowing
  // either one to reach the provider.
  await b.panel.context().route("https://**/*", route => route.abort());
  await change(b, !deleteFirst);
  await b.click("New login");
  await b.panel.locator("#URL").fill("https://other.test");
  await b.panel.locator("#username").fill("unrelated-account");
  await b.panel.locator("#password-input").fill("synthetic-other");
  await b.click("Add credential");
  await b.click("Sync");
  await b.visible("Sync paused");
  const url = b.panel.url();
  await b.panel.context().close();
  b = await profile(false, false, directory, url);
  await b.click("Sync");
  await b.visible("Sync paused");
  assert.equal(count(), 2);
  // Keep B offline while A publishes the opposite change.
  await a.click("Vault");
  await change(a, deleteFirst);
  await waitForWrites(3, count);
  await a.click("Sync");
  await a.visible("Verified on " + provider);
  if (s3) {
    await s3.mount(b.panel.context(), b.panel);
    await b.panel.evaluate(() => chrome.permissions.request({ origins: ["https://objects.example.test/*"] }));
  }
  b.reconnect();
  await b.click("Sync now");
  await b.visible("Needs review");
  await b.panel.getByText(/demo\.test · Deleted/).waitFor();
  await b.panel.getByText(/demo\.test · edited-account/).waitFor();
  assert.equal(count(), 3);
  assert(await b.button("Resolve and sync").isDisabled());
  assert(!(await b.panel.locator("body").innerText()).includes("synthetic-password"));
  await b.click(keepLocal ? "Keep this device" : "Keep " + provider + " version");
  await b.click("Resolve and sync");
  await b.visible("Verified on " + provider);
  await waitForWrites(4, count);
  await a.click("Sync now");
  await a.visible("Verified on " + provider);
  const deleted = keepLocal ? !deleteFirst : deleteFirst;
  for (const p of [a, b, await open()]) {
    await p.click("Vault");
    await expandLogin(p.panel, "other.test");
    await p.visible("unrelated-account");
    assert.equal(await p.panel.locator("article h2 button").filter({ hasText: "demo.test" }).count(), deleted ? 0 : 1);
    if (!deleted) {
      await expandLogin(p.panel, "demo.test");
      await p.visible("edited-account");
      await p.button("Copy one-time code").waitFor();
    }
  }
  assert.equal(count(), 4);
  assert.deepEqual(errors, []);
  console.log("PASS B07 B10 D05", provider, deleteFirst ? "delete first" : "edit first",
    keepLocal ? "keep local" : "keep remote", "offline restart and unrelated login survived");
}

async function restore(fileName, directory, { corruptLastBatch = false } = {}) {
  const b = await profile(false, false, directory);
  await b.click("Restore");
  assert.equal(await b.panel.getByRole("link", { name: "Create on GitHub" }).count(), 0);
  await b.connect();
  const name = b.panel.getByLabel("Repository name", { exact: true });
  await name.fill("bad/name");
  assert(await b.button("Check repository").isDisabled());
  await name.fill("  my   vault  ");
  assert.equal(await name.inputValue(), "my-vault");
  await name.fill("keyvault");
  await b.click("Check repository");
  await b.panel.getByRole("checkbox", { name: /Restore without a checkpoint/ }).check();
  if (fileName === backup) {
    const valid = file;
    const count = writes.length;
    const last = corruptLastBatch && [...parts.values()].filter(entry => /\/\d+\.enc$/.test(entry.path)).at(-1);
    if (corruptLastBatch) {
      assert(last, "Expected a numbered batch containing the latest icon edit");
      // Keep the manifest intact and serve a truncated object with consistent Git metadata.
      const text = Buffer.from(last.content, "base64").toString();
      parts.set(last.path, blob(last.path, text.slice(0, -8)));
    } else {
      const tampered = JSON.parse(Buffer.from(valid.content, "base64").toString());
      tampered.signature = "00".repeat(64);
      file = { ...valid, content: Buffer.from(JSON.stringify(tampered)).toString("base64") };
    }
    try {
      await b.panel.getByLabel("Vault backup").setInputFiles(fileName);
      await b.click("Restore from GitHub");
      await b.panel.getByText(/Could not verify this vault/).waitFor();
      const before = await b.panel.evaluate(() =>
        chrome.storage.local.get(["jwk", "githubPrimaryV1", "pendingCreds"]),
      );
      assert.deepEqual(before, {});
      assert.equal(writes.length, count);
    } finally {
      file = valid;
      if (last) parts.set(last.path, last);
    }
    console.log(corruptLastBatch
      ? "PASS D14 damaged icon batch blocked restore without importing credentials or writing"
      : "PASS rejected a tampered restore before saving the key, token or credentials");
  } else await b.panel.getByLabel("Vault backup").setInputFiles(fileName);
  await b.click("Restore from GitHub");
  await b.visible("Credentials");
  return b;
}

async function checkConnections(a, mount, objects, secondary, state) {
  const original = JSON.stringify([...objects, ...secondary]);
  const saved = p => p.panel.evaluate(() => chrome.storage.local.get("githubPrimaryV1"));
  async function verify(p) {
    await checkDisk(p);
    await p.click("Sync");
    await p.visible("Verified on GitHub");
    await p.visible("S3 (2) · Up to date");
    assert(await p.panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await a.click("Settings");
  await a.click("Import and export");
  const download = a.panel.waitForEvent("download");
  await a.click("Export sync connections");
  await confirmExport(a.panel, passphrase);
  const filename = join(temp, "connections.json");
  await (await download).saveAs(filename);
  const contents = JSON.parse(await readFile(filename));
  assert.deepEqual(Object.keys(contents).sort(), ["ciphertext", "format", "iv"]);
  await a.click("Import and export");
  await a.click("Sync");
  await a.click("Verify backups");
  await a.panel.getByLabel("Check type").selectOption("recovery");
  await a.panel.getByLabel("Vault key file").setInputFiles(backup);
  await a.click("Run recovery rehearsal");
  await a.visible("Select the vault key and encrypted sync connections files.");
  await a.panel.getByLabel("Check type").selectOption("quick");
  await a.panel.getByLabel("Check type").selectOption("recovery");
  assert.equal(await a.panel.getByLabel("Vault key file").inputValue(), "");
  await a.panel.getByLabel("Encrypted sync connections", { exact: true }).setInputFiles(filename);
  await a.click("Run recovery rehearsal");
  await a.visible("Select the vault key and encrypted sync connections files.");
  assert.equal(JSON.stringify([...objects, ...secondary]), original);
  assert.equal(writes.length, 2);
  console.log("PASS C08 partial selections blocked rehearsal and switching modes cleared the key");
  await a.panel.getByLabel("Vault key file").setInputFiles(backup);
  await a.panel.getByLabel("Encrypted sync connections", { exact: true }).setInputFiles(filename);
  await a.click("Run recovery rehearsal");
  await a.panel.getByRole("region", { name: "Verification results" }).getByText(/Recovery rehearsal ·/).waitFor();
  assert.equal(await a.panel.getByLabel("Vault key file").inputValue(), "");
  assert.equal(JSON.stringify([...objects, ...secondary]), original);
  console.log("PASS browser recovery rehearsal from both exported files");
  // C16: destroy the source browser and its temporary storage before recovery.
  await a.panel.context().close();
  const c = await profile(false, true);
  await mount(c.panel.context(), c.panel);
  await c.click("Restore from connections file");
  const keyInput = c.panel.getByLabel("Vault key file");
  const fileInput = c.panel.getByLabel("Encrypted connections file");
  const requests = [];
  const track = request => { if (request.url().startsWith("https:")) requests.push(request.method()); };
  c.panel.context().on("request", track);
  const json = (name, data) => ({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  const wrong = await c.panel.evaluate(async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    return crypto.subtle.exportKey("jwk", key);
  });
  const damaged = { ...contents, ciphertext: (contents.ciphertext[0] === "A" ? "B" : "A") + contents.ciphertext.slice(1) };
  const rejectFiles = async () => {
    await c.click("Review connections");
    await c.visible("Choose a matching Keyvault backup and encrypted sync connections file.");
    assert.equal(await c.button("Verify and restore").count(), 0);
    assert.deepEqual(await saved(c), {});
  };
  await keyInput.setInputFiles(json("other-key.json", wrong));
  await fileInput.setInputFiles(filename);
  await rejectFiles();
  await keyInput.setInputFiles(backup);
  await c.click("Review connections");
  await c.button("Verify and restore").waitFor();
  // Changing the file after review must clear the old approval.
  await fileInput.setInputFiles(json("damaged.json", damaged));
  await rejectFiles();
  await fileInput.setInputFiles(filename);
  await c.click("Review connections");
  await c.button("Verify and restore").waitFor();
  assert.deepEqual(await saved(c), {});
  c.panel.context().off("request", track);
  assert.deepEqual(requests, []);
  console.log("PASS C15 wrong vault key and changed connections file blocked before any provider request");
  await c.click("Verify and restore");
  await c.visible("Credentials");
  await expandLogin(c.panel, "demo.test");
  await c.visible("demo-login");
  await c.click("Edit login");
  assert.equal(await c.panel.locator("#password-input").inputValue(), "synthetic-password");
  await c.click("Cancel");
  await verify(c);
  console.log("PASS C16 restored the latest login and all three destinations after source browser loss");
  await c.click("Settings");
  await c.click("Import and export");
  await c.panel.getByLabel("Import sync connections").setInputFiles(filename);
  // The last backup rejects access after review. No partial update is allowed.
  await c.button("Verify and apply").waitFor();
  await checkAccessibility(c.panel, "review-connections");
  const prior = await saved(c);
  assert(prior.githubPrimaryV1, "Expected an existing encrypted provider configuration");
  state.secondaryOffline = true;
  try {
    await c.click("Verify and apply");
    await c.panel.getByText(/No connections were applied/).waitFor();
    await checkAccessibility(c.panel, "connections-access-lost");
    assert.deepEqual(await saved(c), prior);
    assert.equal(JSON.stringify([...objects, ...secondary]), original);
    assert.equal(writes.length, 2);
    if (process.env.PANEL_SCREENSHOTS) {
      await c.panel.getByRole("heading", { name: "Review sync connections" }).locator("..").screenshot({
        path: join(process.env.PANEL_SCREENSHOTS, "connections-access-lost.png"), animations: "disabled",
      });
    }
  } finally {
    state.secondaryOffline = false;
  }
  console.log("PASS C10 secondary S3 rejection preserved the primary and allowed retry");
  await c.click("Verify and apply");
  await c.panel.getByText(/Connections applied/).waitFor();
  await checkAccessibility(c.panel, "connections-applied");
  await verify(c);
  assert.equal(writes.length, 2);
  assert.equal(JSON.stringify([...objects, ...secondary]), original);
  assert.deepEqual(errors, []);
  console.log("PASS encrypted connections export, clean profile restore, existing profile import, no remote writes");
}

async function publishedSnapshot() {
  exists = true;
  const vector = JSON.parse(await readFile("browser-extension/src/github/__tests__/publishedSnapshot.json", "utf8"));
  repo.id = vector.repositoryId;
  parts.clear();
  file = blob(snapshotPath, JSON.stringify(vector.snapshot));
  const originalKey = join(temp, "published-key.json");
  await writeFile(originalKey, JSON.stringify(vector.backup));
  return originalKey;
}

async function interruptedMigration() {
  const originalKey = await publishedSnapshot();
  const snapshot = file;
  interruptRef = true;
  const p = await restore(originalKey);
  await p.click("Sync");
  await p.visible("Sync paused");
  assert.equal(interruptRef, false);
  assert.equal(writes.length, 0);
  assert.equal(file, snapshot);
  assert.equal(parts.size, 0);
  // The retry updates the branch, but its acknowledgement is lost.
  heldReply = Promise.resolve(false);
  await p.click("Sync now");
  await waitForWrites(1);
  await p.visible("Sync paused");
  heldReply = undefined;
  assert.equal(file.path, path);
  assert.equal(JSON.parse(writes[0]).format, "keyvault-github-v2");
  await p.click("Sync now");
  await p.visible("Verified on GitHub");
  await p.panel.context().close();
  const fresh = await restore(originalKey);
  await fresh.click("Sync");
  await fresh.visible("Verified on GitHub");
  assert.equal(writes.length, 1);
  assert.deepEqual(errors, []);
  console.log("PASS B12 0.5.0 migration survived interrupted branch update and lost reply with one published commit");
}

async function checkBackupControls(panel, copy) {
  const session = await panel.context().newCDPSession(panel);
  const tree = async () => (await session.send("Accessibility.getFullAXTree")).nodes.filter(node => !node.ignored);
  const descriptions = (nodes, name) => nodes.filter(node => node.name?.value === name &&
    ["button", "DisclosureTriangle"].includes(node.role?.value)).map(node => node.description?.value);
  const size = panel.viewportSize();
  try {
    // A short summary can pass axe via its spacing exception at some scroll offsets.
    // Require a real target on each copy, including after Tab past the sticky navigation.
    for (const [width, height] of [[320, 850], [280, 560]]) {
      await panel.setViewportSize({ width, height });
      for (const name of ["S3", "Second S3"]) {
        const backup = copy(name);
        await backup.getByRole("button", { name: "Back up now", exact: true }).press("Tab");
        const target = await backup.getByText("Manage backup", { exact: true }).evaluate(el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          const hit = offset => el.contains(document.elementFromPoint(x + width / 2, y + height / 2 + offset));
          return { width, height, focused: document.activeElement === el, reachable: hit(-11) && hit(11) };
        });
        assert(target.width >= 24 && target.height >= 24 && target.focused && target.reachable,
          name + " Manage backup at " + width + " CSS px: " + JSON.stringify(target));
      }
    }
    console.log("PASS C03 both Manage backup targets are at least 24 CSS px and reachable by keyboard");
    const nodes = await tree();
    const first = "S3 Backup 1 https://objects.example.test/bucket/vault Up to date";
    const second = "S3 Backup 2 https://secondary.example.test/bucket/vault Needs attention";
    for (const name of ["Back up now", "Manage backup"])
      assert.deepEqual(descriptions(nodes, name), [first, second]);
    const card = copy("Second S3");
    const trigger = card.getByRole("button", { name: "Remove backup", exact: true });
    const cancel = card.getByRole("button", { name: "Cancel", exact: true });
    const stop = card.getByRole("button", { name: "Stop backing up", exact: true });
    const focused = async locator => {
      await locator.waitFor();
      assert(await locator.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }), "Expected visible keyboard focus on the backup action");
    };
    await card.getByText("Manage backup", { exact: true }).press("Enter");
    await trigger.press("Enter");
    await focused(cancel);
    const review = await tree();
    for (const name of ["Cancel", "Stop backing up"]) {
      const [description] = descriptions(review, name);
      assert(description?.startsWith(second + " Stop updates from this browser"));
      assert(description.endsWith("Files already uploaded stay in place."));
    }
    await panel.keyboard.press("Tab");
    await focused(stop);
    await panel.keyboard.press("Escape");
    await focused(trigger);
    await panel.keyboard.press("Enter");
    await focused(cancel);
    await panel.keyboard.press("Space");
    await focused(trigger);
    await card.getByText("Manage backup", { exact: true }).press("Enter");
    console.log("PASS C03 C04 numbered S3 destinations and status, warning, Cancel focus, Escape and return");
  } finally {
    await session.detach();
    await panel.setViewportSize(size);
  }
}

async function runVaultScenario() {
  if (process.argv.includes("--wallet-compat")) {
    const { walletCompatibility } = await import("./wallet-compat.mjs");
    exists = true;
    await walletCompatibility({
      fresh: state => profile(false, true, "", undefined, state), temp, passphrase,
      githubWrites: () => writes.length, errors, s3: process.argv.includes("--s3-primary"),
    });
    assert.deepEqual(errors, []);
    return;
  }
  if (process.argv.includes("--s3-primary") && !process.argv.includes("--storage-matrix")) {
    const { s3Profiles, simultaneous } = await import("./s3-profiles.mjs");
    const s3 = await s3Profiles(directory => profile(false, true, directory), backup, temp, otp, errors);
    if (process.argv.includes("--edit-delete"))
      await editDeleteRace(s3.source, process.argv.includes("--delete-first"), process.argv.includes("--keep-local"), s3);
    else await simultaneous(s3);
    assert.equal(writes.length, 0);
    assert.deepEqual(errors, []);
    return;
  }
  if (process.argv.includes("--storage-matrix")) {
    const { storageMatrix, records } = await import("./storage-matrix.mjs");
    const fixture = records();
    exists = true;
    file = blob(snapshotPath, fixture.snapshot);
    const keyFile = join(temp, "original-key.json");
    await writeFile(keyFile, JSON.stringify(fixture.backup));
    const source = await restore(keyFile);
    await storageMatrix({
      source, keyFile, fixture, temp, passphrase, confirmExport, errors,
      fresh: () => profile(false, true), githubWrites: () => writes.length,
      s3Primary: process.argv.includes("--s3-primary"),
    });
    const remote = [...writes, ...versions.flatMap(version =>
      [...version.values()].map(part => Buffer.from(part.content, "base64").toString()))].join("");
    for (const marker of ["synthetic-private-marker", "Previous contact", "tenant-742", "synthetic-session",
      fixture.rows[0].passkeys[0].privateKey, fixture.backup.secret, fixture.rows[0].otp.secret])
      assert(!remote.includes(marker), "Plaintext marker in GitHub fixture");
    assert.deepEqual(errors, []);
    return;
  }
  if (process.argv.includes("--wallet-to-s3")) {
    const { cloudFixture } = await import("./cloud-fixture.mjs");
    const p = await profile("s3");
    const { access, objects, mount } = await cloudFixture(p.panel.context(), p.panel, errors);
    await p.download(backup);
    await access("S3");
    await p.click("Move to S3");
    await p.visible("Verified on S3");
    await p.click("Sync");
    await p.click("Restore on another device");
    const receipt = join(temp, "wallet-move.json");
    const download = p.panel.waitForEvent("download");
    await p.click("Download checkpoint");
    await (await download).saveAs(receipt);
    const committed = new Map(objects);
    assert(committed.size > 0);
    await p.panel.context().close();
    const fresh = await profile(false, true);
    await mount(fresh.panel.context(), fresh.panel);
    await fresh.click("Use S3");
    await fresh.click("Restore");
    await fresh.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(backup);
    await fresh.panel.getByLabel("Signed checkpoint (optional)").setInputFiles(receipt);
    await access("S3", false, fresh.panel);
    await fresh.click("Restore from S3");
    await expandLogin(fresh.panel, "previous.test");
    await fresh.visible("prior login");
    await expandLogin(fresh.panel, "queued.test");
    await fresh.visible("pending login");
    assert.deepEqual(objects, committed);
    assert.deepEqual(errors, []);
    console.log("PASS G11 wallet to S3 recovered saved and pending records in a fresh profile");
    return;
  }
  if (process.argv.includes("--interrupt-migration")) return interruptedMigration();
  const persistent = process.argv.includes("--scheduled") ? join(temp, "weekly-profile") : "";
  const a = await profile(false, false, persistent);
  await preview(a.panel, "github-new");
  const ready = "My private repo is ready";
  const nameInput = a.panel.getByLabel("Repository name", { exact: true });
  assert.equal(await a.panel.getByRole("link", { name: /token/i }).count(), 0);
  assert.equal(await a.panel.locator("#github-access").count(), 0);
  await nameInput.fill("bad/name&visibility=public");
  assert(await a.button(ready).isDisabled());
  assert.equal(await a.panel.getByRole("link", { name: "Create on GitHub" }).count(), 0);
  await nameInput.fill("   ");
  assert.equal(await nameInput.inputValue(), "");
  assert(await a.button(ready).isDisabled());
  await nameInput.pressSequentially("keyvault  credentials");
  assert.equal(await nameInput.inputValue(), "keyvault-credentials");
  assert(await a.button(ready).isEnabled());
  await checkManualLink(a.panel, "Create on GitHub", "repository", false, "keyvault-credentials");
  await a.click(ready);
  await a.visible("keyvault-credentials");
  await preview(a.panel, "github-token");
  await checkManualLink(a.panel, "Create a token on GitHub", "sync", true);
  assert(!exists);
  await a.click("Back");
  assert.equal(await nameInput.inputValue(), "keyvault-credentials");
  await nameInput.fill("myvault");
  await nameInput.evaluate((input) => input.setSelectionRange(2, 2));
  await nameInput.pressSequentially(" new ");
  assert.equal(await nameInput.inputValue(), "my-new-vault");
  console.log("PASS normalized spaces while typing, kept the caret, and used the same name for GitHub");
  await nameInput.fill("keyvault");
  console.log("PASS private repo first, name carried over, no prefilled token permissions");
  console.log("PASS visible manual instructions and copyable links after rejected and invisible tabs");
  await a.panel.getByText("Advanced · Create via API").click();
  await a.click("Use a creation token");
  assert.equal(await a.panel.getByRole("link", { name: /token/i }).count(), 0);
  await a.connect(true);
  await preview(a.panel, "github-create");
  await a.click("Create private repository");
  await a.panel.getByText(/Revoke the setup token/).waitFor();
  assert.equal(await a.panel.getByLabel("Repository token", { exact: true }).inputValue(), "");
  if (device) {
    await a.panel.getByText("Sign in with a GitHub device code").click();
    for (const failure of ["denial", "expiry"]) {
      await a.click("Get device code");
      await a.visible("GitHub sign-in expired or was declined. Try again.");
      assert.equal(await a.button("Check repository").count(), 0);
      assert.equal(await a.panel.getByText("DEMO-CODE").count(), 0);
      assert.equal(writes.length, 0);
      console.log("PASS B04 retry after", failure);
    }
    await a.click("Get device code");
    await a.visible("DEMO-CODE");
    await a.button("Check repository").waitFor({ timeout: 18000 });
    assert.equal(polls, 2);
    console.log("PASS device approval with a public OAuth client ID");
  } else {
    assert.equal(await a.panel.getByText("Sign in with a GitHub device code").count(), 0);
    await a.connect();
  }
  await a.click("Check repository");
  await a.download(backup);
  await a.click("Create GitHub vault");
  await a.visible("Credentials");
  await checkDisk(a);
  if (device) {
    assert.deepEqual(errors, []);
    assert.equal(writes.length, 1);
    return;
  }
  if (process.argv.includes("--expired-token")) {
    repoToken = "synthetic-renewed-repo-token";
    await a.click("New login");
    await a.panel.locator("#URL").fill("https://demo.test");
    await a.panel.locator("#username").fill("demo-login");
    await a.panel.locator("#password-input").fill("synthetic-password");
    await a.click("Add credential");
    await a.click("Sync");
    await a.visible("GitHub rejected this token. Reconnect with a valid token.");
    await a.visible("1 local change waiting");
    assert(rejectedTokens > 0);
    assert.equal(writes.length, 1);
    await a.panel.getByText("Disconnect or replace token").click();
    await a.click("Disconnect GitHub");
    await a.visible("Disconnected");
    await a.panel.getByLabel("Repository token", { exact: true }).fill(initialToken);
    await a.click("Connect GitHub");
    await a.visible("GitHub rejected this token. Reconnect with a valid token.");
    await a.visible("1 local change waiting");
    assert.equal(writes.length, 1);
    const failures = rejectedTokens;
    const changed = "The repository or default branch changed. Sync stopped to protect your history.";
    const unsafe = "Choose a dedicated, private repository that you own. Public, archived and forked repositories are blocked.";
    const reconnect = async () => {
      await a.panel.getByLabel("Repository token", { exact: true }).fill(repoToken);
      await a.click("Connect GitHub");
    };
    const stored = () => a.panel.evaluate(() => chrome.storage.local.get(["githubPrimaryV1", "pendingCreds"]));
    const before = await stored();
    for (const [endpoint, json, message] of [
      ["/user", { login: "other-user" }, "Reconnect the original GitHub account."],
      [base, { ...repo, id: repo.id + 1 }, changed],
      [base, { ...repo, fork: true }, unsafe],
      [base, { ...repo, default_branch: "other" }, changed],
      [base, { ...repo, archived: true }, unsafe],
    ]) {
      const url = "https://api.github.com" + endpoint;
      await a.panel.route(url, route => route.fulfill({ json }));
      await reconnect();
      await a.visible(message);
      await a.visible("1 local change waiting");
      assert.deepEqual(await stored(), before);
      assert.equal(writes.length, 1);
      await a.panel.unroute(url);
    }
    console.log("PASS B15 wrong account, replaced repo, fork, changed branch and archived repo preserved pending edits");
    await reconnect();
    await waitForWrites(2);
    await a.visible("Verified on GitHub");
    await a.click("Lock vault");
    await a.panel.locator("[name=password]").fill(passphrase);
    await a.click("Unlock");
    await a.click("Sync");
    await a.click("Sync now");
    await a.visible("Verified on GitHub");
    assert.equal(rejectedTokens, failures);
    assert.equal(writes.length, 2);
    await a.click("Vault");
    await expandLogin(a.panel, "demo.test");
    await a.visible("demo-login");
    await checkDisk(a);
    console.log("PASS B11 GitHub 401 retained the edit, replacement token synced once and survived lock");
    return;
  }
  const firstOffline = process.argv.includes("--first-backup-offline");
  if (persistent || process.argv.includes("--connections") || process.argv.includes("--backups") || firstOffline) {
    const { cloudFixture } = await import("./cloud-fixture.mjs");
    const { panel, click, visible } = a;
    const { state, objects, secondary, access, mount } = await cloudFixture(panel.context(), panel, errors);
    const copy = name => panel.getByRole("article", { name: "S3 backup" }).filter({ hasText: name === "S3" ? "objects.example.test" : "secondary.example.test" });
    const action = (name, label) => copy(name).getByRole("button", { name: label, exact: true }).click();
    // Opening Sync on a long-lived panel must not fetch an obsolete storage
    // chunk after the unpacked build has been replaced on disk.
    await panel.evaluate(() => performance.clearResourceTimings());
    await click("Sync");
    assert.equal(await a.button("GitHub vault").getAttribute("aria-expanded"), "true");
    for (const label of ["Additional backups", "Restore on another device", "Change primary storage"])
      assert.equal(await a.button(label).getAttribute("aria-expanded"), "false");
    await visible("S3 · Off");
    assert.equal(await panel.getByText(/Google Drive/).count(), 0);
    await preview(panel, "sync-primary");
    await click("GitHub vault");
    assert.equal(await a.button("Sync now").count(), 0);
    await click("GitHub vault");
    await click("Additional backups");
    for (const name of ["S3", "Second S3"]) {
      await click("Add S3 backup");
      await access(name);
      await click("Save and back up");
      await copy(name).getByText("Up to date").waitFor();
    }
    await visible("Verified on GitHub");
    assert.deepEqual(await panel.evaluate(() => performance.getEntriesByType("resource")
      .map(entry => entry.name).filter(url => url.startsWith(location.origin + "/assets/") && url.endsWith(".js"))), []);
    assert.equal(writes.length, 1);
    await click("Settings");
    for (const name of ["Passkeys", "Site icons", "Import and export", "Vault backup", "Log out"])
      assert.equal(await a.button(name).getAttribute("aria-expanded"), "false", name);
    assert.equal(await a.button("Review logout").count(), 0);
    await preview(panel, "settings-collapsed");
    await a.button("Log out").press("Enter");
    await a.button("Review logout").press("Enter");
    const dialog = panel.getByRole("alertdialog");
    await dialog.getByText(/Remote copies stay in place/).waitFor();
    await dialog.getByText(/recovery code cannot restore/).waitFor();
    assert(await a.button("Cancel").evaluate(el => el === document.activeElement));
    assert(await a.button("Log out and clear local vault").isDisabled());
    await panel.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await a.button("Review logout").waitFor();
    assert.equal(writes.length, 1);
    console.log("PASS collapsed settings, keyboard logout review, safe focus and Escape cancellation");
    await click("Vault");
    const unavailable = "https://objects.example.test/**";
    const beforeFailure = new Map(objects);
    if (firstOffline) await panel.route(unavailable, route => route.fulfill({ status: 403 }));
    else state.secondaryOffline = true;
    await click("New login");
    await panel.locator("#URL").fill("https://demo.test");
    await panel.locator("#username").fill("demo-login");
    await panel.locator("#password-input").fill("synthetic-password");
    await click("Add credential");
    await waitForWrites(2);
    await click("Sync");
    await visible("S3 (2) · Needs attention");
    assert.equal(await a.button("Additional backups").getAttribute("aria-expanded"), "false");
    await preview(panel, "sync-backup-status");
    if (firstOffline) {
      await click("Additional backups");
      await copy("S3").getByText("Needs attention").waitFor();
      await copy("Second S3").getByText(/Revision 1/).waitFor();
      await visible("Verified on GitHub");
      assert.deepEqual(objects, beforeFailure);
      const healthy = new Map(secondary);
      const puts = [];
      panel.on("request", req => {
        if (req.method() === "PUT") puts.push(new URL(req.url()));
      });
      await panel.unroute(unavailable);
      await action("S3", "Back up now");
      await copy("S3").getByText(/Revision 1/).waitFor();
      await visible("S3 (2) · Up to date");
      assert.deepEqual(secondary, healthy);
      assert.equal(writes.length, 2);
      assert(puts.every(url => url.hostname === "objects.example.test"));
      assert.equal(puts.filter(url => url.pathname.endsWith("/manifest.enc")).length, 1);
      assert.equal(new Set(puts.map(url => url.pathname)).size, puts.length);
      await click("Additional backups");
      await click("Verify backups");
      await panel.getByLabel("Check type").selectOption("deep");
      await click("Run deep verification");
      await panel.getByRole("region", { name: "Verification results" }).getByText(/Deep verification ·/).waitFor();
      await panel.getByRole("heading", { name: "All backups match" }).waitFor();
      console.log("PASS C03 first backup denied, second advanced and retry repaired only the failed copy");
      return;
    }
    if (process.argv.includes("--backups")) {
      await a.button("Verify backups").press("Enter");
      const warning = panel.getByRole("region", { name: "Verification results" });
      await warning.getByText("Needs attention", { exact: true }).waitFor();
      await warning.getByText(/Could not read or verify/).waitFor();
      await warning.getByText(/secondary\.example\.test/).waitFor();
      await warning.getByText(/Check access and connectivity, then retry/).waitFor();
      await warning.getByText(/A dash means the count could not be verified/).waitFor();
      assert.deepEqual(await warning.getByRole("row", { name: /^Revision/ }).getByRole("cell").allTextContents(),
        ["1", "1", "—"]);
      assert.equal(await warning.getByRole("button", { name: "Back up now" }).count(), 0);
      await preview(panel, "verification-unreadable");
      await a.button("Verify backups").press("Enter");
      console.log("PASS unreadable backup identified with access guidance, unknown revision and no overwrite shortcut");
    }
    await click("Additional backups");
    await copy("Second S3").getByText("Needs attention").waitFor();
    await copy("S3").getByText(/Revision 1/).waitFor();
    await visible("Verified on GitHub");
    if (process.argv.includes("--backups")) await checkBackupControls(panel, copy);
    await preview(panel, "additional-backups");
    state.secondaryOffline = false;
    await action("Second S3", "Back up now");
    await copy("Second S3").getByText(/Revision 1/).waitFor();
    await preview(panel, "backups-retried");
    if (process.argv.includes("--connections")) return checkConnections(a, mount, objects, secondary, state);
    const beforeChecks = JSON.stringify([...objects, ...secondary]);
    await click("Additional backups");
    await click("Verify backups");
    const report = panel.getByRole("region", { name: "Verification results" });
    const schedule = panel.getByLabel("Scheduled deep verification");
    assert.equal(await schedule.inputValue(), "off");
    await click("Sync now");
    await report.getByText(/Quick check ·/).waitFor();
    await report.getByText("All backups match").waitFor();
    const originalSize = panel.viewportSize();
    try {
      for (const width of [240, 280, 320, 360, 480]) {
        await panel.setViewportSize({width, height: 560});
        const table = report.getByRole("table", { name: "Vault contents by location" });
        const metrics = await table.evaluate(el => {
          const range = document.createRange();
          const split = [...el.querySelectorAll("th:first-child")].filter(label => {
            range.selectNodeContents(label);
            return range.getClientRects().length > 1;
          }).map(label => label.innerText);
          return { split, overflow: el.parentElement.scrollWidth - el.parentElement.clientWidth };
        });
        assert.deepEqual(metrics, { split: [], overflow: 0 }, "Unreadable backup table at " + width);
        assert.equal(await table.getByRole("rowheader").count(), 7);
        assert.equal(await table.getByRole("cell").count(), 21);
      }
    } finally {
      await panel.setViewportSize(originalSize);
    }
    await preview(panel, "verification-quick");
    await schedule.selectOption("weekly");
    await panel.locator("select:has(option[value=weekly]:checked)").waitFor();
    if (persistent) {
      await panel.waitForFunction(() => !document.querySelector("select:has(option[value=weekly])").disabled);
      const address = panel.url();
      await panel.context().close();
      const restored = await profile(false, false, persistent, address);
      await mount(restored.panel.context(), restored.panel);
      await restored.panel.evaluate(() => chrome.permissions.request({
        origins: ["https://objects.example.test/*", "https://secondary.example.test/*"],
      }));
      const mutations = [];
      restored.panel.context().on("request", request => {
        if (request.url().startsWith("https://") && !["GET", "HEAD", "OPTIONS"].includes(request.method()))
          mutations.push(request.method());
      });
      restored.reconnect();
      await restored.click("Sync");
      await restored.click("Verify backups");
      const scheduleControl = restored.panel.getByLabel("Scheduled deep verification");
      assert.equal(await scheduleControl.inputValue(), "weekly");
      const disable = process.argv.includes("--disable-during-check");
      if (disable) {
        let resume;
        state.readBarrier = new Promise(resolve => { resume = resolve; });
        try {
          await Promise.all([
            restored.panel.waitForRequest(r => r.url().endsWith("/keyvault-v1/manifest.enc") && r.method() === "GET"),
            restored.click("Sync now"),
          ]);
          assert(await restored.panel.evaluate(async () =>
            (await navigator.locks.query()).held.some(lock => lock.name === "keyvault:verify-backups")),
            "Pause inside verification, after replication");
          await scheduleControl.selectOption("off", { timeout: 3000 });
          await restored.panel.locator("select:has(option[value=weekly]):has(option[value=off]:checked)").waitFor();
        } finally {
          state.readBarrier = undefined;
          resume();
        }
      } else {
        await restored.click("Sync now");
      }
      const result = restored.panel.getByRole("region", { name: "Verification results" });
      await result.getByText(/Deep verification ·/).waitFor();
      await result.getByText("All backups match").waitFor();
      assert.equal(JSON.stringify([...objects, ...secondary]), beforeChecks);
      assert.equal(writes.length, 2);
      assert.equal(await scheduleControl.inputValue(), disable ? "off" : "weekly");
      if (!disable) await preview(restored.panel, "weekly-restart");
      await restored.click("Sync now");
      await result.getByText(/Quick check ·/).waitFor();
      await result.getByText("All backups match").waitFor();
      assert.equal(await scheduleControl.inputValue(), disable ? "off" : "weekly");
      if (disable) console.log("PASS C07 turning off scheduled deep checks during deep verification survived report updates");
      assert.deepEqual(mutations, []);
      assert.deepEqual(errors, []);
      console.log("PASS C06 weekly schedule survives restart, runs one due deep check then a quick check without writes");
      return;
    }
    await click("Sync now");
    await report.getByText(/Deep verification ·/).waitFor();
    assert.deepEqual(await report.getByRole("row", { name: /^Passwords/ }).getByRole("cell").allTextContents(), ["1", "1", "1"]);
    await preview(panel, "verification");
    await click("Run quick check");
    await report.getByText(/Quick check ·/).waitFor();
    await panel.getByLabel("Check type").selectOption("deep");
    const verifyAction = panel.getByRole("button", { name: "Run deep verification", exact: true });
    const announcement = verifyAction.locator("..").locator('[role="status"][aria-atomic="true"]');
    assert.equal(await announcement.count(), 1, "Keep a single live verification status mounted across retries");
    const liveNode = await announcement.elementHandle();
    // Hold a real fetch at the fixture boundary while checking schedule controls.
    const manifest = "https://objects.example.test/bucket/vault/keyvault-v1/manifest.enc";
    let releaseRead;
    state.readBarrier = new Promise(resolve => { releaseRead = resolve; });
    try {
      await Promise.all([
        panel.waitForRequest(r => r.url() === manifest && r.method() === "GET"),
        verifyAction.press("Enter"),
      ]);
      assert(await schedule.isDisabled());
      assert.equal(await schedule.inputValue(), "weekly");
      assert(await panel.getByLabel("Check type").isDisabled());
      assert(await verifyAction.isDisabled(), "Keep the action name stable while checking");
      assert.equal(await liveNode.textContent(), "Verifying vault history…");
    } finally {
      state.readBarrier = undefined;
      releaseRead();
    }
    await report.getByText(/Deep verification ·/).waitFor();
    assert(await schedule.isEnabled());
    assert(await verifyAction.isEnabled());
    assert(await liveNode.evaluate(node => node.isConnected));
    assert.equal(await liveNode.textContent(), "Deep verification. All backups match");
    console.log("PASS C07 stable action, persistent result announcement and locked schedule during manual verification");
    await report.getByText("All backups match").waitFor();
    await schedule.selectOption("off");
    await click("Verify backups");
    await click("Additional backups");
    assert.equal(JSON.stringify([...objects, ...secondary]), beforeChecks);
    assert.equal(writes.length, 2);
    console.log("PASS browser-only quick, scheduled and manual deep checks without remote writes");
    const proof = name => join(temp, name + "-proof.json");
    for (const name of ["S3", "Second S3"]) {
      await copy(name).getByText("Manage backup").click();
      const download = panel.waitForEvent("download");
      await action(name, "Download backup checkpoint");
      await (await download).saveAs(proof(name));
    }
    const remote = JSON.stringify([...objects, ...secondary]);
    for (const text of [remote, JSON.stringify(await panel.evaluate(() => chrome.storage.local.get(null)))])
      for (const secret of ["demo-login", "synthetic-password", "synthetic-test-token", "synthetic-test-secret", repoToken])
        assert(!text.includes(secret));
    if (!await copy("Second S3").getByText("Remove backup").isVisible())
      await copy("Second S3").getByText("Manage backup").click();
    await action("Second S3", "Remove backup");
    await action("Second S3", "Cancel");
    await copy("Second S3").getByText("Up to date").waitFor();
    if (!await copy("Second S3").getByText("Remove backup").isVisible())
      await copy("Second S3").getByText("Manage backup").click();
    await action("Second S3", "Remove backup");
    const retained = new Map(secondary);
    const stoppedRequests = [];
    panel.on("request", request => {
      if (new URL(request.url()).hostname === "secondary.example.test") stoppedRequests.push(request.method());
    });
    await action("Second S3", "Stop backing up");
    await copy("Second S3").waitFor({ state: "detached" });
    assert(await a.button("Add S3 backup").evaluate(el => document.activeElement === el));
    await panel.getByRole("article", { name: "S3 Backup", exact: true }).waitFor();
    await click("Vault");
    await expandLogin(panel, "demo.test");
    await click("Edit login");
    await panel.getByPlaceholder("Optional notes").fill("after removal");
    await click("Update credential");
    await waitForWrites(3);
    await click("Sync");
    await click("Additional backups");
    await copy("S3").getByText(/Revision 2/).waitFor();
    assert.deepEqual(secondary, retained);
    assert.deepEqual(stoppedRequests, []);
    const afterRemoval = JSON.stringify([...objects, ...secondary]);
    console.log("PASS C04 stopped backup received no later requests, active backup reached revision 2");
    await click("Settings");
    await click("Log out");
    await click("Review logout");
    await panel.getByRole("alertdialog").getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
    await panel.context().close();
    // A lost device cannot supply cached logins or access to the primary.
    offline = true;
    for (const name of ["S3", "Second S3"]) {
      const fresh = await profile(false, true);
      const ctx = fresh.panel.context();
      await mount(ctx, fresh.panel);
      const requests = [];
      ctx.on("request", req => {
        if (req.url().startsWith("https://")) requests.push([req.method(), new URL(req.url()).hostname]);
      });
      await fresh.click("Use S3");
      await fresh.click("Restore");
      await fresh.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(backup);
      const receipt = fresh.panel.getByLabel("Signed checkpoint (optional)");
      await receipt.setInputFiles(proof(name === "S3" ? "Second S3" : "S3"));
      await access(name, false, fresh.panel);
      await fresh.click("Restore from S3");
      await fresh.panel.getByText(/Checkpoint mismatch/).waitFor();
      assert.deepEqual(await fresh.panel.evaluate(() =>
        chrome.storage.local.get(["jwk", "githubPrimaryV1", "pendingCreds"])), {});
      console.log("PASS C05 rejected another destination's valid checkpoint on", name);
      await receipt.setInputFiles(proof(name));
      await fresh.click("Restore from S3");
      await expandLogin(fresh.panel, "demo.test");
      await fresh.visible("demo-login");
      await preview(fresh.panel, name === "S3" ? "restored-s3" : "restored-secondary");
      await fresh.click("Edit login");
      assert.equal(await fresh.panel.locator("#password-input").inputValue(), "synthetic-password");
      assert.equal(await fresh.panel.getByPlaceholder("Optional notes").inputValue(), name === "S3" ? "after removal" : "");
      const host = name === "S3" ? "objects.example.test" : "secondary.example.test";
      assert(requests.length > 0);
      for (const request of requests) assert.deepEqual(request, ["GET", host]);
      console.log("PASS fresh profile restored from", name, "alone with GitHub offline and no writes");
    }
    assert.equal(writes.length, 3);
    assert.equal(JSON.stringify([...objects, ...secondary]), afterRemoval);
    assert.deepEqual(errors, []);
    console.log("PASS GitHub primary with two S3 backups, isolated failure, retry, removal and independent restore");
    return;
  }
  if (process.argv.includes("--cloud-items")) {
    const { createItems, checkItems, markers, testFavicons } = await import("./cloud-items.mjs");
    await a.click("New login");
    await a.panel.locator("#URL").fill("https://demo.test");
    await a.panel.locator("#username").fill("demo-login");
    await a.panel.locator("#password-input").fill("synthetic-password");
    await a.click("Add credential");
    await createItems(a);
    await a.click("Sync");
    await a.visible("Verified on GitHub");
    const stored = JSON.stringify(await a.panel.evaluate(() => chrome.storage.local.get(null))) +
      [...writes, ...[...parts.values()].map(part => Buffer.from(part.content, "base64").toString())].join("");
    for (const marker of markers) assert(!stored.includes(marker));
    const restored = await restore(backup, undefined, { corruptLastBatch: true });
    await checkItems(restored, true);
    await testFavicons(restored);
    assert.deepEqual(errors, []);
    return;
  }
  // The closed-panel popup can install credentials.get before the panel owns
  // the request. Observe the real panel handshake without faking a response.
  await a.panel.evaluate(() => {
    const connect = chrome.tabs.connect;
    chrome.tabs.connect = function (...args) {
      const port = connect.apply(this, args);
      if (port.name === "keyvault-passkeys") {
        port.onMessage.addListener(message => {
          if (message.type === "ready" && message.origin === "https://demo.test") {
            window.demoPanelReady = true;
            chrome.tabs.connect = connect;
          }
        });
      }
      return port;
    };
  });
  const site = await a.panel.context().newPage();
  await site.route("https://demo.test/**", route => route.fulfill({ contentType: "text/html", body: "<title>Demo</title>" }));
  await site.goto("https://demo.test/");
  await site.bringToFront();
  await a.panel.waitForFunction(() => window.demoPanelReady);
  await site.waitForFunction(() => Object.hasOwn(navigator.credentials, "get"));
  await site.evaluate(() => {
    window.attempt = navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32) } })
      .then(() => "unexpected success", error => error.name);
  });
  await a.panel.getByRole("alertdialog").getByText("https://demo.test", { exact: true }).waitFor();
  await a.click("Deny");
  assert.equal(await site.evaluate(() => window.attempt), "NotAllowedError");
  await site.close();
  console.log("PASS automatic passkey prompt from the GitHub vault");
  await a.click("New login");
  await a.panel.locator("#URL").fill("https://demo.test");
  await a.panel.locator("#username").fill("demo-login");
  await a.panel.locator("#password-input").fill("synthetic-password");
  const hotpRace = process.argv.includes("--hotp-race");
  await a.panel.getByLabel("Authenticator", { exact: true }).fill(
    hotpRace ? "otpauth://hotp/demo?secret=" + otp + "&counter=0" : otp,
  );
  await a.click("Add credential");
  await waitForWrites(2);
  await a.click("Sync");
  await a.visible("Verified on GitHub");
  await preview(a.panel, "github-sync");
  const saved = JSON.parse(await readFile(backup, "utf8"));
  for (const secret of [
    otp,
    passphrase,
    repoToken,
    setupToken,
    saved.secret,
    "demo-login",
    "synthetic-password",
  ])
    assert(![...writes, ...[...parts.values()].map(part => Buffer.from(part.content, "base64").toString())].join("").includes(secret));
  assert.deepEqual([...parts.keys()], [dir + "/1.enc"]);
  console.log("PASS created a private repository, signed and uploaded a login and OTP without a wallet");
  if (hotpRace) {
    const b = await restore(backup);
    offline = true;
    // Two isolated local stores can issue the same code before either syncs.
    await a.click("Vault");
    await Promise.all([a, b].map(async p => {
      await expandLogin(p.panel, "demo.test");
      await p.click("Generate code");
      await p.visible("755224");
    }));
    const keepRemote = process.argv.includes("--keep-remote");
    const advanced = keepRemote ? a : b;
    await advanced.click("Next code");
    await advanced.visible("287082");
    for (const p of [a, b]) {
      await p.click("Sync");
      await p.visible("Sync paused");
    }
    assert.equal(writes.length, 2);
    offline = false;
    await b.click("Sync now");
    await b.visible("Verified on GitHub");
    await a.click("Sync now");
    await a.visible("Needs review");
    assert.equal(writes.length, 3);
    await a.click(keepRemote ? "Keep GitHub version" : "Keep this device");
    await a.panel.getByText(/highest known next counter \(2\)/).waitFor();
    await a.click("Resolve and sync");
    await a.visible("Verified on GitHub");
    const fresh = await restore(backup);
    await expandLogin(fresh.panel, "demo.test");
    await fresh.click("Generate code");
    await fresh.visible("359152");
    await fresh.click("Sync");
    await fresh.visible("Verified on GitHub");
    assert.deepEqual(errors, []);
    console.log("PASS E06 offline duplicate reproduced, preserved highest counter after restore despite choosing older",
      keepRemote ? "GitHub version" : "local version");
    return;
  }
  if (process.argv.includes("--import-during-sync")) {
    await a.click("Vault");
    await expandLogin(a.panel, "demo.test");
    await a.click("Edit login");
    await a.panel.getByPlaceholder("Optional notes").fill("note before import");
    let release;
    heldReply = new Promise(resolve => { release = resolve; });
    try {
      await a.click("Update credential");
      await waitForWrites(3);
      await a.click("Settings");
      await a.click("Import and export");
      await a.click("Import from Chrome or Brave");
      await a.panel.getByLabel("Browser password CSV").setInputFiles({
        name: "during-sync.csv", mimeType: "text/csv",
        buffer: Buffer.from("url,username,password\nhttps://demo.test,demo-login,replacement-password\nhttps://extra.test,extra-user,extra-password"),
      });
      await a.panel.getByLabel("Action for line 2").selectOption({ label: "Update saved login" });
      await a.click("Review changes");
      await a.click("Confirm import");
      await a.visible("Import complete");
      assert.equal(writes.length, 3);
    } finally {
      release(true);
      heldReply = undefined;
    }
    await waitForWrites(4);
    await a.visible("Verified on GitHub");
    const restored = await restore(backup);
    await expandLogin(restored.panel, "extra.test");
    await restored.visible("extra-user");
    await restored.click("Edit login");
    assert.equal(await restored.panel.locator("#password-input").inputValue(), "extra-password");
    await restored.click("Cancel");
    await expandLogin(restored.panel, "demo.test");
    await restored.panel.locator("article").filter({ hasText: "demo.test" }).getByLabel("Edit login").click();
    assert.equal(await restored.panel.getByPlaceholder("Optional notes").inputValue(), "note before import");
    assert.equal(await restored.panel.locator("#password-input").inputValue(), "replacement-password");
    await restored.visible("Setup key saved");
    assert.equal(writes.length, 4);
    assert.deepEqual(errors, []);
    console.log("PASS F02 CSV update and addition during delayed sync restored with the original note and authenticator");
    return;
  }
  if (process.argv.includes("--note-edit")) {
    const editNote = async text => {
      await expandLogin(a.panel, "demo.test");
      await a.click("Edit login");
      await a.panel.getByPlaceholder("Optional notes").fill(text);
      await a.click("Update credential");
    };
    await a.click("Vault");
    let release;
    heldReply = new Promise(resolve => { release = resolve; });
    try {
      await editNote("first synthetic note");
      await waitForWrites(3);
      await editNote("second synthetic note");
      await a.button("New login").waitFor();
    } finally {
      release(true);
      heldReply = undefined;
    }
    await waitForWrites(4);
    await a.click("Sync");
    await a.visible("Verified on GitHub");
    const restored = await restore(backup);
    await expandLogin(restored.panel, "demo.test");
    await restored.button("Copy one-time code").waitFor();
    await restored.click("Edit login");
    assert.equal(await restored.panel.getByPlaceholder("Optional notes").inputValue(), "second synthetic note");
    assert.equal(await restored.panel.locator("#username").inputValue(), "demo-login");
    assert.equal(await restored.panel.locator("#password-input").inputValue(), "synthetic-password");
    assert.deepEqual(errors, []);
    console.log("PASS D04 note-only update during delayed acknowledgement survived clean restore");
    return;
  }
  if (process.argv.includes("--edit-delete")) {
    await editDeleteRace(a, process.argv.includes("--delete-first"), process.argv.includes("--keep-local"));
    return;
  }
  if (process.argv.includes("--independent")) {
    await a.click("Vault");
    await a.click("New login");
    await a.panel.locator("#URL").fill("https://alternate.test");
    await a.panel.locator("#username").fill("other-login");
    await a.panel.locator("#password-input").fill("second-synthetic");
    // The provider commits, but never acknowledges the automatic upload.
    let drop;
    heldReply = new Promise(resolve => { drop = resolve; });
    try {
      await a.click("Add credential");
      await waitForWrites(3);
      await a.click("Sync");
      await a.button("Sync now").waitFor();
      assert(await a.button("Sync now").isDisabled());
    } finally {
      drop();
      heldReply = undefined;
    }
    await a.visible("Sync paused");
    await a.click("Sync now");
    await a.visible("Verified on GitHub");
    assert.equal(writes.length, 3);
    console.log("PASS B08 manual sync disabled mid-upload and lost reply recovered without another write");
    await a.click("Vault");
    const b = await restore(backup);
    // Both profiles start at the same revision. Disconnect before either edit.
    async function edit(p, site, value) {
      await p.click("Sync");
      await p.panel.getByText("Disconnect or replace token").click();
      await p.click("Disconnect GitHub");
      await p.visible("Disconnected");
      await p.click("Vault");
      await expandLogin(p.panel, site);
      await p.panel.locator("article").filter({ hasText: site }).getByLabel("Edit login").click();
      await p.panel.locator("#username").fill(value);
      await p.click("Update credential");
      await p.click("Sync");
    }
    await edit(a, "demo.test", "first-edited");
    await edit(b, "alternate.test", "second-edited");
    assert.equal(writes.length, 3);
    for (const p of [a, b]) {
      await p.panel.getByLabel("Repository token", { exact: true }).fill(repoToken);
      await p.click("Connect GitHub");
      await p.visible("Verified on GitHub");
    }
    await waitForWrites(5);
    for (const p of [a, b, await restore(backup)]) {
      if (p === a || p === b) {
        await p.click("Sync now");
        await p.visible("Verified on GitHub");
        await p.click("Vault");
      }
      await expandLogin(p.panel, "demo.test");
      await p.visible("first-edited");
      await expandLogin(p.panel, "alternate.test");
      await p.visible("second-edited");
    }
    assert.equal(writes.length, 5);
    assert.deepEqual(errors, []);
    console.log("PASS B09 both disconnected edits survived reconnect in both profiles and a clean restore");
    await logoutDuringWrite(a);
    return;
  }
  await logoutAndRestore(a);
  const b = await restore(backup);
  await expandLogin(b.panel);
  await b.visible("demo-login");
  await b.button("Copy one-time code").waitFor();
  await checkDisk(b);
  await expandLogin(b.panel);
  await b.click("Edit login");
  assert.equal(await b.panel.locator("#password-input").inputValue(), "synthetic-password");
  await b.panel.locator("#username").fill("second device");
  await b.click("Update credential");
  await waitForWrites(3);
  await a.click("Sync now");
  await a.visible("Verified on GitHub");
  await a.click("Vault");
  await expandLogin(a.panel);
  await a.visible("second device");
  await a.click("Lock vault");
  await a.panel.locator("[name=password]").fill(passphrase + " new");
  await a.click("Unlock");
  await expandLogin(a.panel);
  await a.visible("second device");
  console.log("PASS restored into another profile, synced back and reopened the local vault");
  await a.click("Settings");
  await checkExports(a, passphrase + " new");
  await a.click("Change protection");
  await a.click("No passphrase");
  await a.panel.getByRole("checkbox", { name: /I understand this browser/ }).check();
  await a.panel.locator("[name=password]").fill(passphrase + " new");
  await a.click("Remove passphrase");
  await a.button("Add passphrase").waitFor();
  await a.panel.reload();
  await a.button("Add passphrase").waitFor();
  await checkExports(a);
  await checkDisk(a);
  await a.click("Sync");
  await a.click("Sync now");
  await a.visible("Verified on GitHub");
  console.log("PASS changed local protection and reopened the same GitHub vault and token");
  await a.panel.getByText("Disconnect or replace token").click();
  await a.click("Disconnect GitHub");
  await a.visible("Disconnected");
  await a.click("Vault");
  await expandLogin(a.panel);
  await a.click("Edit login");
  await a.panel.locator("#username").fill("offline copy");
  await a.click("Update credential");
  await a.click("Settings");
  await a.click("Log out");
  await a.click("Review logout");
  await a.panel.getByText(/1 pending change/).waitFor();
  await preview(a.panel, "github-logout-pending");
  await a.click("Cancel");
  await expandLogin(b.panel);
  await b.click("Edit login");
  await b.panel.locator("#username").fill("remote copy");
  await b.click("Update credential");
  await waitForWrites(4);
  await a.click("Sync");
  await a.panel.getByLabel("Repository token", { exact: true }).fill(repoToken);
  await a.click("Connect GitHub");
  await a.visible("Needs review");
  await preview(a.panel, "github-review");
  const reviewLogin = a.panel.getByText("Review login", { exact: true }).first();
  const password = a.panel.getByText("synthetic-password", { exact: true });
  await reviewLogin.click();
  const reveal = a.panel.getByText("Show password", { exact: true });
  await reveal.waitFor();
  assert.equal(await password.count(), 0);
  await reveal.click();
  await password.waitFor();
  await reviewLogin.click();
  await password.waitFor({ state: "detached" });
  await reviewLogin.click();
  await reveal.waitFor();
  assert.equal(await password.count(), 0);
  await a.click("Keep this device");
  await a.click("Resolve and sync");
  await waitForWrites(5);
  await a.visible("Verified on GitHub");
  await b.click("Sync");
  await b.click("Sync now");
  await b.visible("Verified on GitHub");
  await b.click("Vault");
  await expandLogin(b.panel);
  await b.visible("offline copy");
  console.log("PASS kept both concurrent changes until manual resolution and converged");
  await a.click("Vault");
  await expandLogin(a.panel);
  await a.click("Delete login");
  await a.click("Confirm delete");
  await waitForWrites(6);
  await b.click("Sync");
  await b.click("Sync now");
  await b.visible("Verified on GitHub");
  await b.click("Vault");
  await b.visible("Your vault is empty");
  offline = true;
  await b.click("Sync");
  await b.click("Sync now");
  await b.visible("Sync paused");
  offline = false;
  repo.private = false;
  await b.click("Sync now");
  await b.panel.getByText(/Public, archived/).waitFor();
  repo.private = true;
  const newest = file, latestParts = parts;
  const originals = Array.from({ length: 5 }, (_, i) => dir + "/" + (i + 1) + ".enc");
  assert.deepEqual([...parts.keys()].sort(), [...originals, dir + "/1-5.group.enc"].sort());
  const unpack = name => Buffer.from(parts.get(name).content, "base64").toString();
  assert.equal(unpack(dir + "/1-5.group.enc"), originals.map(unpack).join("\n"));
  parts = versions[1];
  file = { ...file, content: Buffer.from(writes[1]).toString("base64") };
  await b.click("Sync now");
  await b.panel.getByText(/History is missing/).waitFor();
  file = newest;
  parts = latestParts;
  await b.click("Sync now");
  await b.visible("Verified on GitHub");
  assert.equal(writes.length, 6);
  console.log("PASS propagated deletion and blocked offline, public and rolled-back repository states");
  for (const context of profiles.splice(0)) await context.close();
  file = undefined;
  const c = await profile(true);
  const moveName = c.panel.getByLabel("Repository name", { exact: true });
  await moveName.fill("  keyvault credentials  ");
  assert.equal(await moveName.inputValue(), "keyvault-credentials");
  await preview(c.panel, "github-move");
  await moveName.fill("keyvault");
  assert.equal(await c.panel.getByRole("link", { name: /token/i }).count(), 0);
  await checkManualLink(c.panel, "Create on GitHub", "repository", true);
  await c.click(ready);
  await checkManualLink(c.panel, "Create a token on GitHub", "sync", false);
  await c.connect();
  await c.click("Check repository");
  await c.download(join(temp, "old.json"));
  await c.click("Switch to GitHub");
  await c.click("Vault");
  await expandLogin(c.panel, "previous.test");
  await c.visible("prior login");
  await expandLogin(c.panel, "queued.test");
  await c.visible("pending login");
  await logoutAndRestore(c, join(temp, "old.json"));
  const d = await restore(join(temp, "old.json"));
  await expandLogin(d.panel, "previous.test");
  await d.visible("prior login");
  await expandLogin(d.panel, "queued.test");
  await d.visible("pending login");
  const search = d.panel.getByLabel("Search credentials");
  await search.fill("secondary.example.org");
  await expandLogin(d.panel, "previous.test");
  await d.visible("prior login");
  await d.panel.getByText("pending login", { exact: true }).waitFor({ state: "hidden" });
  await search.fill("");
  console.log("PASS linked websites survived GitHub vault migration and restore");
  assert.deepEqual(errors, []);
  console.log("PASS moved and restored both existing and pending credentials. Zero blockchain requests.");
  for (const context of profiles.splice(0)) await context.close();
  file = undefined;
  const key = await crypto.subtle.importKey(
    "jwk",
    JSON.parse(await readFile(join(temp, "old.json"), "utf8")),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encode([[1, 0, 999, 1000, false, "legacy.test", "legacy login", "demo", ""]]),
  );
  const wire = Buffer.from(iv).toString("base64") + Buffer.from(encrypted).toString("base64");
  legacyFile = {
    path: "entries/0.enc",
    size: wire.length,
    content: Buffer.from(wire).toString("base64"),
    type: "file",
    sha: "b".repeat(40),
    encoding: "base64",
  };
  const legacy = await profile();
  await legacy.click("Restore");
  await legacy.connect();
  await legacy.panel.getByRole("checkbox").check();
  await legacy.click("Check repository");
  await legacy.panel.getByLabel("Vault backup").setInputFiles(join(temp, "old.json"));
  await legacy.click("Import and start sync");
  await expandLogin(legacy.panel);
  await legacy.visible("legacy login");
  assert.equal(writes.length, 8);
  assert.deepEqual(errors, []);
  console.log("PASS imported an older numbered backup at a pinned commit without touching the originals");
  for (const context of profiles.splice(0)) await context.close();

  // The published 0.5.0 test vector contains an empty signed vault. There is
  // no user edit and no button click to trigger its first synchronization.
  const originalKey = await publishedSnapshot();
  const migrated = await restore(originalKey);
  await waitForWrites(9);
  assert.equal(file.path, path);
  assert.equal(JSON.parse(writes.at(-1)).format, "keyvault-github-v2");
  await migrated.click("Sync");
  await migrated.visible("Verified on GitHub");
  assert.equal(writes.length, 9);
  assert.deepEqual(errors, []);
  console.log("PASS upgraded a signed 0.5.0 vault on first sync with no edits or manual approval");

  await migrated.click("Settings");
  await migrated.click("Import and export");
  const choose = async () => {
    await migrated.click("Import from Chrome or Brave");
    await migrated.panel.getByLabel("Browser password CSV").setInputFiles({
      name: "demo.csv", mimeType: "text/csv",
      buffer: Buffer.from("url,username,password\r\nhttps://import.test,import-test-user,import-test-password"),
    });
    await migrated.click("Review changes");
  };
  const local = () => migrated.panel.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const before = await local();
  await choose();
  await migrated.click("Cancel import");
  await choose();
  assert.deepEqual(await local(), before);
  assert.equal(writes.length, 9);
  await migrated.click("Confirm import");
  await migrated.visible("Import complete");
  await waitForWrites(10);
  await migrated.visible("Verified on GitHub");
  for (const secret of ["import-test-user", "import-test-password"]) {
    assert(!JSON.stringify(await local()).includes(secret));
    assert(!writes.at(-1).includes(secret));
    for (const part of parts.values()) assert(!Buffer.from(part.content, "base64").toString().includes(secret));
  }
  const imported = await restore(originalKey);
  await expandLogin(imported.panel);
  await imported.visible("import-test-user");
  await expandLogin(imported.panel);
  await imported.click("Edit login");
  assert.equal(await imported.panel.locator("#password-input").inputValue(), "import-test-password");
  assert.equal(writes.length, 10);
  assert.deepEqual(errors, []);
  console.log("PASS preview and cancel did not write, confirmed CSV synced encrypted and restored on another profile");
}

try {
  if (process.argv.includes("--provider-rehearsal")) {
    const { providerRehearsal } = await import("./provider-rehearsal.mjs");
    exists = true; // A private, initialized fixture repository, no creation grant.
    await providerRehearsal({
      fresh: () => profile(false, true), key: backup, temp, errors,
      github: !process.argv.includes("--s3-primary"), publications: () => writes.length,
      confirm: panel => confirmExport(panel, passphrase),
      reader: enabled => { repoToken = enabled ? "synthetic-recovery-reader" : initialToken; },
    });
    assert.deepEqual(errors, []);
  } else await runVaultScenario();
} catch (error) {
  for (const ctx of profiles) {
    const panel = ctx.pages()[0];
    if (panel)
      console.error(
        await panel
          .locator("[role=alert], [role=status]")
          .allTextContents()
          .catch(() => []),
      );
  }
  console.error(errors);
  throw error;
} finally {
  for (const ctx of profiles) await ctx.close();
  await rm(temp, { force: true, recursive: true });
}
