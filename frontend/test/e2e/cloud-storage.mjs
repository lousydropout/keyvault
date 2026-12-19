import { checkAccessibility } from "./accessibility.mjs";
import { checkItems, createItems, markers } from "./cloud-items.mjs";
import { expandLogin } from "./login-card.mjs";
import { cloudFixture } from "./cloud-fixture.mjs";
// Disposable Chromium profile, synthetic keys and intercepted provider requests only.
import { extensionProfile } from "./extension-profile.mjs";
import { leaveDuringImport } from "./import-interruption.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const temp = await mkdtemp(join(tmpdir(), "kv-cloud-"));
const { ctx, extensionId } = await extensionProfile("", 9000);
const errors = [];
ctx.on("weberror", err => errors.push(err.error().message));

const panel = ctx.pages()[0];
try {
  const button = name => panel.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const visible = text => panel.getByText(text, { exact: true }).first().waitFor();
  await panel.setViewportSize({ width: 320, height: 760 });
  await panel.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  const sameHost = process.argv.includes("--same-host");
  const { access, objects, secondary, state, backupUrl } = await cloudFixture(ctx, panel, errors, { sameHost });
  const pass = "synthetic passphrase for tests";
  const backup = join(temp, "backup.json");
  async function setup() {
    await panel.getByRole("checkbox").check();
    await panel.locator("[name=password]").fill(pass);
    await panel.locator("[name=confirm]").fill(pass);
    await click("Encrypt local vault");
    await click("Use S3");
  }
  async function download(name, file) {
    const promise = panel.waitForEvent("download");
    await click(name);
    await (await promise).saveAs(file);
  }
  async function scenario() {
    const name = "S3";
    const checkpoint = join(temp, name + ".json");
    const status = "Verified on " + name;
    await setup();
    await download("Download vault backup", backup);
    await access(name);
    await click("Create " + name + " vault");
    await click("New login");
    await panel.locator("#URL").fill("https://demo.test");
    await panel.locator("#username").fill("demo-login");
    await panel.locator("#password-input").fill("synthetic-password");
    await click("Add credential");
    await click("Sync");
    await visible(status);
    if (process.argv.includes("--interrupt-export")) {
      const downloads = [];
      panel.on("download", d => downloads.push(d.suggestedFilename()));
      await panel.evaluate(() => {
        window.downloadClicks = 0;
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          if (this.download) window.downloadClicks++;
          return click.call(this);
        };
      });
      for (const action of ["Vault", "Lock vault"]) {
        await click("Settings");
        await click("Import and export");
        await panel.evaluate(() => {
          const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
          window.exportPaused = false;
          crypto.subtle.encrypt = async (...args) => {
            const encrypted = await encrypt(...args);
            // Password-only JSON contains an encrypted CSV payload.
            if (!new TextDecoder().decode(args[2]).includes("name,url,username,password,note")) return encrypted;
            crypto.subtle.encrypt = encrypt;
            await new Promise(resolve => { window.resumeExport = resolve; window.exportPaused = true; });
            return encrypted;
          };
        });
        await click("Export encrypted JSON");
        await panel.waitForFunction(() => window.exportPaused);
        await click(action);
        if (action === "Vault") await button("New login").waitFor();
        else await visible("Unlock Keyvault");
        await panel.evaluate(async () => {
          window.resumeExport();
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        assert.equal(await panel.evaluate(() => window.downloadClicks), 0);
        assert.deepEqual(downloads, []);
      }
      await panel.locator("[name=password]").fill(pass);
      await click("Unlock");
      await click("Settings");
      if (!await button("Export encrypted JSON").isVisible()) await click("Import and export");
      const file = join(temp, "reopened.json");
      await download("Export encrypted JSON", file);
      assert.equal(downloads.length, 1);
      assert.equal(await panel.evaluate(() => window.downloadClicks), 1);
      console.log("PASS F04 no delayed JSON download after navigation or lock, fresh export succeeded");
      await click("Vault");
      await expandLogin(panel, "demo.test");
      await click("Delete login");
      await click("Confirm delete");
      await button("All sites (0)").waitFor();
      await click("Sync");
      await visible(status);
      await click("Settings");
      await click("Import and export");
      await panel.evaluate(() => {
        const read = File.prototype.text;
        File.prototype.text = async function () {
          File.prototype.text = read;
          const content = await read.call(this);
          await new Promise(resolve => { window.resumeRead = resolve; });
          return content;
        };
      });
      const select = () => panel.getByLabel("Select encrypted JSON").setInputFiles(file);
      await select();
      await panel.waitForFunction(() => !!window.resumeRead);
      await click("Lock vault");
      await visible("Unlock Keyvault");
      await panel.locator("[name=password]").fill(pass);
      await click("Unlock");
      await click("Vault");
      await panel.evaluate(() => window.resumeRead());
      await button("All sites (0)").waitFor();
      await click("Settings");
      await click("Import and export");
      const history = new Map(objects);
      await leaveDuringImport(panel, select);
      assert.deepEqual(objects, history);
      console.log("PASS F04 navigation before the final write cancelled JSON import without sync");
      await select();
      await visible("Imported 1. Skipped 0 duplicates.");
      console.log("PASS F04 delayed JSON import discarded across lock and unlock, fresh import succeeded");
      return;
    }
    if (process.argv.includes("--s3-backup")) {
      await click("Additional backups");
      await click("Add S3 backup");
      await access("Second S3");
      await click("Save and back up");
      await visible("Up to date");
      if (process.argv.includes("--grouped")) {
        const first = [...secondary.keys()].find(path => path.includes("/objects/"));
        assert(first);
        const copy = panel.getByRole("article", { name: "S3 backup" });
        for (let revision = 2; revision <= 5; revision++) {
          await click("Vault");
          await expandLogin(panel, "demo.test");
          await click("Edit login");
          await panel.getByPlaceholder("Optional notes").fill("edit " + revision);
          await click("Update credential");
          await click("Sync");
          await visible(status);
          await click("Additional backups");
          await copy.getByText(new RegExp("Revision " + revision + " ")).waitFor();
          await copy.getByText("Up to date").waitFor();
        }
        assert.equal([...secondary.keys()].filter(path => path.includes("/objects/")).length, 6);
        const original = secondary.get(first);
        const manifests = state.manifests;
        secondary.delete(first);
        await click("Back up now");
        await copy.getByText("Missing S3 vault object.").waitFor();
        await copy.getByText("Needs attention").waitFor();
        secondary.set(first, original);
        await click("Back up now");
        await copy.getByText("Up to date").waitFor();
        assert.equal(state.manifests, manifests);
        console.log("PASS C03 manual backup detected missing original behind a good group and retried without a write");
        return;
      }
      if (sameHost) {
        const first = new Map(secondary);
        const copy = panel.getByRole("article", { name: "S3 backup" });
        state.secondaryOffline = true;
        await click("Back up now");
        await copy.getByText("Needs attention").waitFor();
        await copy.getByText("Manage backup", { exact: true }).click();
        await click("Update access");
        await access("Second S3", true);
        await click("Verify and save");
        await copy.locator("form").getByText(/S3 request failed/).waitFor();
        await panel.getByRole("button", { name: "Verify and save" }).waitFor();
        assert.deepEqual(secondary, first);
        state.secondaryOffline = false;
        state.renewed = true;
        await access("Second S3", true);
        await click("Verify and save");
        await copy.getByText("Up to date").waitFor();
        assert.deepEqual(secondary, first);
        console.log("PASS C02 C03 same host, distinct prefix, denied backup renewal and retry");
      }
      const firstCopy = new Map(secondary);
      const loseReply = process.argv.includes("--lost-reply");
      if (loseReply) state.dropReply = backupUrl;
      await click("Vault");
      await expandLogin(panel, "demo.test");
      await click("Edit login");
      await panel.getByPlaceholder("Optional notes").fill("saved after backup setup");
      await click("Update credential");
      await click("Sync");
      await visible(status);
      await click("Additional backups");
      if (loseReply) {
        const copy = panel.locator("article").filter({ hasText: backupUrl });
        await copy.getByText("Needs attention").waitFor();
        assert.equal(state.dropReply, undefined);
        await visible(status);
        const committed = [new Map(objects), new Map(secondary)];
        const writes = [];
        const track = req => { if (req.method() === "PUT") writes.push(new URL(req.url()).pathname); };
        ctx.on("request", track);
        await click("Back up now");
        await copy.getByText("Up to date").waitFor();
        ctx.off("request", track);
        assert.deepEqual(writes, []);
        assert.deepEqual([objects, secondary], committed);
        console.log("PASS C03 lost backup reply recovered without a duplicate write");
      }
      await visible("Up to date");
      assert.notDeepEqual(secondary, firstCopy);
      await panel.getByText("Manage backup").click();
      await download("Download backup checkpoint", checkpoint);
      if (!loseReply) {
        await click("Additional backups");
        await click("Verify backups");
        const missing = backupUrl + "/**/objects/**";
        let misses = 0;
        await panel.route(missing, route => {
          misses++;
          return route.fulfill({ status: 404 });
        });
        const mode = panel.getByLabel("Check type");
        const heading = name => panel.getByRole("heading", { name, exact: true }).waitFor();
        await mode.selectOption("deep");
        await click("Run deep verification");
        await heading("Needs attention");
        assert(misses > 0);
        await panel.unroute(missing);
        await mode.selectOption("quick");
        await click("Run quick check");
        await visible("The previous full read failed. Run deep verification again.");
        const vaultButton = panel.getByRole("button", { name: "S3 vault", exact: true });
        // Shift+Tab back from the quick check through the sticky navigation boundary.
        for (let i = 0; i < 10 && !await vaultButton.evaluate(el => el.matches(":focus")); i++) {
          await panel.keyboard.press("Shift+Tab");
        }
        assert(await vaultButton.evaluate(el => {
          const { top, bottom } = el.getBoundingClientRect();
          const nav = document.querySelector('nav[aria-label="Main"]');
          return el.matches(":focus") && top >= nav.getBoundingClientRect().bottom + 4 && bottom <= innerHeight;
        }), "Focused S3 control and its focus ring must clear the sticky navigation");
        await checkAccessibility(panel, "previous-deep-check-failed");
        await heading("Needs attention");
        await mode.selectOption("deep");
        await click("Run deep verification");
        await heading("All backups match");
        console.log("PASS quick check retained the missing object warning until a successful deep check");
      }
      await click("Settings");
      await click("Log out");
      await click("Review logout");
      await panel.getByRole("alertdialog").getByRole("checkbox").check();
      await click("Log out and clear local vault");
      await visible("Protect this browser");
      const prior = [new Map(objects), new Map(secondary)];
      const requests = [];
      await panel.route("https://objects.example.test/bucket/vault/**", route => route.abort());
      ctx.on("request", request => {
        if (request.url().startsWith("https://")) requests.push([request.method(), request.url()]);
      });
      await setup();
      await click("Restore");
      await panel.getByLabel("Vault backup", { exact: true }).setInputFiles(backup);
      await panel.getByLabel("Signed checkpoint (optional)").setInputFiles(checkpoint);
      await access("Second S3");
      await click("Restore from S3");
      await expandLogin(panel, "demo.test");
      await visible("demo-login");
      await click("Edit login");
      assert.equal(await panel.locator("#password-input").inputValue(), "synthetic-password");
      assert.equal(await panel.getByPlaceholder("Optional notes").inputValue(), "saved after backup setup");
      assert(requests.length > 0);
      for (const [method, url] of requests) {
        assert.equal(method, "GET");
        assert(url.startsWith(backupUrl + "/keyvault-v1/"));
      }
      assert.deepEqual([objects, secondary], prior);
      console.log("PASS C02 C14 S3 backup restored after logout with S3 primary unavailable and no remote writes");
      return;
    }
    const profile = { panel, button, click, visible };
    const earlier = new Map(objects);
    await createItems(profile);
    await click("Sync");
    await visible(status);
    await click("Restore on another device");
    await download("Download checkpoint", checkpoint);
    await panel.getByText("Disconnect or update access").click();
    await click("Disconnect " + name);
    const primary = "https://objects.example.test/**";
    const deny = route => route.fulfill({ status: 403 });
    const beforeDenied = new Map(objects);
    await panel.route(primary, deny);
    try {
      await access(name, true);
      await click("Reconnect " + name);
      await panel.getByRole("alert").filter({ hasText: /403/ }).waitFor();
      await checkAccessibility(panel, "reconnect-denied");
      assert.deepEqual(objects, beforeDenied);
    } finally {
      await panel.unroute(primary, deny);
    }
    await access(name, true);
    await click("Reconnect " + name);
    await visible(status);
    console.log("PASS B14 S3 rejected reconnect left objects intact and retry succeeded");
    const raw = JSON.stringify(await panel.evaluate(() => chrome.storage.local.get(null)));
    for (const text of [raw, JSON.stringify([...objects, ...secondary])])
      for (const secret of ["synthetic-test-token", "synthetic-test-secret", "demo-login", "synthetic-password", "demo.test", pass, ...markers])
        assert(!text.includes(secret));
    await click("Settings");
    await click("Log out");
    await click("Review logout");
    await panel.getByRole("alertdialog").getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
    await setup();
    await click("Restore");
    const keyFile = panel.getByLabel("Vault backup", { exact: true });
    const attempted = [];
    const offline = route => {
      attempted.push(route.request().method());
      return route.abort("internetdisconnected");
    };
    await panel.route(primary, offline);
    try {
      await panel.getByLabel("Signed checkpoint (optional)").setInputFiles(checkpoint);
      await access(name);
      assert(await button("Restore from S3").isDisabled());
      await keyFile.setInputFiles(checkpoint);
      await visible("Choose your original Keyvault backup JSON file.");
      await checkAccessibility(panel, "invalid-key-file");
      assert(await button("Restore from S3").isDisabled());
      await keyFile.setInputFiles(backup);
      await panel.waitForFunction(() => [...document.querySelectorAll("button")].some(
        button => button.textContent.trim() === "Restore from S3" && !button.disabled));
      await keyFile.setInputFiles([]);
      assert(await button("Restore from S3").isDisabled());
      assert.deepEqual(attempted, []);
      console.log("PASS C15 absent, invalid and cleared vault keys prevented offline restore requests");
    } finally {
      await panel.unroute(primary, offline);
    }
    await keyFile.setInputFiles(backup);
    const latest = new Map(objects);
    const replace = snapshot => {
      objects.clear();
      for (const [path, body] of snapshot) objects.set(path, body);
    };
    const writes = [];
    const track = request => {
      if (request.url().startsWith("https://objects.example.test/") && request.method() === "PUT")
        writes.push(request.method());
    };
    panel.on("request", track);
    const assertEmpty = async () => {
      assert.deepEqual(await panel.evaluate(async () =>
        Object.keys(await chrome.storage.local.get(["jwk", "githubPrimaryV1", "pendingCreds"]))), []);
      assert.deepEqual(writes, []);
    };
    replace(earlier);
    await access(name);
    await click("Restore from " + name);
    await panel.getByRole("alert").filter({ hasText: /Checkpoint mismatch/ }).waitFor();
    await checkAccessibility(panel, "checkpoint-mismatch");
    assert.equal(await panel.getByText("demo-login", { exact: true }).count(), 0);
    await assertEmpty();
    replace(latest);
    const blobs = "https://objects.example.test/bucket/vault/keyvault-v1/objects/*";
    for (const status of [404, 200]) {
      const fault = route => route.fulfill({ status, body: "damaged" });
      await panel.route(blobs, fault);
      try {
        await access(name);
        await click("Restore from " + name);
        const message = status === 404 ? /Missing S3 vault object/ : /Could not verify the encrypted storage data/;
        await panel.getByRole("alert").filter({ hasText: message }).waitFor();
        await checkAccessibility(panel, "restore-rejected");
        await assertEmpty();
      } finally {
        await panel.unroute(blobs, fault);
      }
    }
    panel.off("request", track);
    console.log("PASS C15 missing and corrupt S3 objects blocked restore without importing or writing");
    await access(name);
    await click("Restore from " + name);
    await expandLogin(panel);
    await visible("demo-login");
    console.log("PASS C05 newer checkpoint rejected earlier S3 history and current history restored");
    if (process.env.PANEL_SCREENSHOTS) {
      await panel.screenshot({
        path: join(process.env.PANEL_SCREENSHOTS, "primary-s3.png"),
        fullPage: true, animations: "disabled"
      });
    }
    await checkItems(profile, false);
    {
      const before = JSON.stringify([...objects]);
      await click("Sync");
      await click("Change primary storage");
      await click("Move to S3");
      await click("Download vault backup");
      await panel.getByLabel("Local vault passphrase", { exact: true }).fill(pass);
      await download("Confirm download", join(temp, "moved.json"));
      await access("Second S3");
      await click("Move to S3");
      await visible("Verified on S3");
      await click("Vault");
      await expandLogin(panel);
      await visible("demo-login");
      await checkItems(profile, true);
      assert.equal(JSON.stringify([...objects]), before);
      console.log("PASS primary storage switch left the original S3 location unchanged");
    }
    await click("Settings");
    await click("Log out");
    await click("Review logout");
    await panel.getByRole("alertdialog").getByRole("checkbox").check();
    await click("Log out and clear local vault");
    await visible("Protect this browser");
    console.log("PASS", name, "create, automatic sync, checkpoint, disconnect, reconnect, logout and verified restore");
  }
  await scenario();
  assert.deepEqual(errors, []);
} catch (error) {
  console.log(errors);
  throw error;
} finally {
  await ctx.close();
  await rm(temp, { recursive: true, force: true });
}
