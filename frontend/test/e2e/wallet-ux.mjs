// Packaged wallet walkthrough. No public host resolves in extensionProfile.
// Serve the web UI from a separate local build. Never forward a browser request.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extensionProfile } from "./extension-profile.mjs";
import { checkAccessibility, checkReviewAction } from "./accessibility.mjs";
import { expandLogin } from "./login-card.mjs";
import {
  backupJSON, bundle, discovery, entries, files, fixture, hashForBatch, installWallet,
  login, mirror, original, repo, site, sync, wallet,
} from "./wallet-ux-fixture.mjs";

const { ctx, extensionId } = await extensionProfile();
const p = ctx.pages()[0];
const button = (name, scope = p) => scope.getByRole("button", { name, exact: typeof name === "string" });
const enter = (name, scope) => button(name, scope).press("Enter");
const label = name => p.getByLabel(name, { exact: true });
const seen = text => p.getByText(text, { exact: typeof text === "string" }).first().waitFor();
const focused = locator => locator.evaluate(el => el === document.activeElement);
const ax = await ctx.newCDPSession(p);
await ax.send("Accessibility.enable");
const tree = async () => (await ax.send("Accessibility.getFullAXTree")).nodes.filter(n => !n.ignored);
const role = n => n.role.value;
const name = n => n.name?.value;
const brief = n => role(n) + " " + name(n);
async function zoom(factor, width) {
  await p.setViewportSize({ width: width * factor, height: 820 });
  await p.evaluate(async f => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, f), factor);
  await p.waitForFunction(([f, w]) => devicePixelRatio === f && innerWidth === w && innerHeight === 820 / f, [factor, width]);
  assert.equal(await p.evaluate(() => chrome.tabs.getZoom()), factor);
}
async function inspect(state, expected = [], scan = true) {
  await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const nodes = await tree();
  const active = nodes.findLast(n => n.properties?.some(v => v.name === "focused" && v.value.value));
  const bounds = await p.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth, document.activeElement.tagName]);
  console.log(state, bounds.join("/"), active && brief(active));
  for (const [r, pattern] of expected)
    assert(nodes.some(n => role(n) === r && pattern.test(name(n))), state + " missing " + r + " " + pattern);
  assert.equal(bounds[0], bounds[2], "Page overflows at " + state);
  if (!scan || !process.env.KEYVAULT_AXE_SOURCE) return;
  try {
    await checkAccessibility(p, state);
  } catch (error) {
    if (!Array.isArray(error.actual) || !error.actual.every(r => r.rule === "target-size" ||
      r.rule === "color-contrast" && r.kind === "incomplete")) throw error;
    const details = await p.evaluate(async rules => {
      const result = await window.axe.run(document, { runOnly: rules });
      return [...result.incomplete, ...result.violations].flatMap(r => r.nodes.map(n => n.target[0]));
    }, error.actual.map(r => r.rule));
    assert(details.length, "Re-run did not reproduce axe finding");
    console.log("Rescan", state, details);
    for (const selector of details) {
      await p.locator(selector).evaluate(el => el.scrollIntoView({ block: "center" }));
      try { await checkAccessibility(p, state + " centered"); }
      catch (issue) {
        if (selector !== "#backupInput" || !Array.isArray(issue.actual) ||
          !issue.actual.every(r => r.kind === "incomplete" && r.rule === "color-contrast")) throw issue;
      }
    }
  }
}
// Capture only the synthetic controls below. Page.captureScreenshot keeps the
// browser's actual viewport at 200% without stitching the fixed navigation bar.
async function capture(state, target, session = ax) {
  const dir = process.env.KEYVAULT_UX_SHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await target.evaluate(el => el.scrollIntoView({ block: "center" }));
  const { data } = await session.send("Page.captureScreenshot", { format: "png" });
  await writeFile(join(dir, state + ".png"), Buffer.from(data, "base64"));
}

async function traverse(...targets) {
  for (const target of targets) {
    await p.keyboard.press("Tab");
    assert(await focused(target), "Unexpected tab stop before " + target);
    assert(await target.evaluate(el => {
      const b = el.getBoundingClientRect();
      return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight;
    }), "Clipped tab stop " + target);
  }
  await p.keyboard.press("Shift+Tab");
  assert(await focused(targets.at(-2)));
}
async function setup() {
  await p.goto("chrome-extension://" + extensionId + "/side_panel/index.html");
  await zoom(1, 320);
  await p.getByRole("checkbox").press("Space");
  for (const field of ["password", "confirm"]) await p.locator("[name=" + field + "]").fill("synthetic-profile-passphrase");
  await enter("Encrypt local vault");
  await seen("Choose your storage");
  await inspect("storage at 100%");
  await zoom(2, 240);
  const address = label("Wallet address");
  await inspect("choose", [["textbox", /^Wallet address$/]]);
  await traverse(button("Restore from connections file"), button("Use GitHub"), button("Use S3"), address, button("Confirm"));
  await address.fill("bad");
  await address.press("Enter");
  await seen(/Enter a valid wallet address/);
  await inspect("invalid address", [["alert", /.*/]]);
  await address.fill(wallet);
  await enter("Confirm");
  await seen("Connect a wallet");
  await inspect("confirm address");
  await p.keyboard.press("Tab");
  console.log("After address submission, Tab", (await tree()).filter(n =>
    role(n) === "button" && n.properties?.some(v => v.name === "focused" && v.value.value)).map(brief));
  await button("Cancel").focus();
  await p.keyboard.press("Tab");
  assert(await focused(button("Continue")));
  await p.keyboard.press("Shift+Tab");
  assert(await focused(button("Cancel")));
  await enter("Cancel");
  await seen("Choose your storage");
  await inspect("cancel address", [], false);
  await address.fill(wallet);
  await enter("Confirm");
  await enter("Continue");
  await seen("Searching for existing accounts");
  await inspect("discovery waiting");
  discovery.resolve();
  await seen(/networks were unavailable/);
  assert.equal(await button("Generate new vault key").count(), 0);
  await inspect("discovery failed", [["alert", /.*/], ["button", /^Retry$/]]);
  await enter("Import existing backup");
  await enter(/Back/);
  await button("Import existing backup").waitFor();
  assert(await focused(button("Import existing backup")), "Restore the fallback import action after Back");
  fixture.offline = false;
  await enter("Retry");
  await seen("Enable Chains");
  await inspect("networks", [["checkbox", /Base/], ["checkbox", /Astar/], ["status", /.*/]]);
  const boxes = p.getByRole("checkbox");
  await boxes.first().press("Space");
  await p.keyboard.press("Tab");
  assert(await focused(boxes.last()));
  await p.keyboard.press("Space");
  assert(await button("Continue").isDisabled());
  await p.getByRole("checkbox", { name: /Base/ }).press("Space");
  await enter("Continue");
  await seen("Using Base");
  await enter("Import vault backup");
  const paste = p.locator("#backupInput");
  await paste.waitFor();
  await inspect("import", [["textbox", /paste the contents/], ["button", /Select your vault backup/]]);
  // axe can report incomplete contrast on a textarea even with opaque colors.
  await checkContrast(paste, "empty backup input");
  console.log("Paste field", await paste.evaluate(el => {
    el.scrollIntoView({ block: "center" });
    const { color, backgroundColor } = getComputedStyle(el);
    const { left, top, right, bottom } = el.getBoundingClientRect();
    const clear = [left + 12, right - 12].every(x => [top + 12, bottom - 12].every(y => document.elementFromPoint(x,y) === el));
    return { color, backgroundColor, clear };
  }));
  await p.locator("#backup-file-selector").focus();
  await traverse(paste, button("Import key"), button(/Back/));
  await paste.fill("{");
  await enter("Import key");
  await seen(/Invalid JSON format/);
  await inspect("invalid JSON", [["alert", /.*/]]);
  await checkContrast(paste, "invalid backup input");
  await enter(/Back/);
  await seen("Using Base");
  await inspect("cancel import", [], false);
  assert(await focused(button("Import vault backup")), "Return focus to the import action");
  await p.keyboard.press("Tab");
  assert(await focused(button("Reset account")));
  await p.keyboard.press("Shift+Tab");
  assert(await focused(button("Import vault backup")));
  await p.keyboard.press("Enter");
  assert.equal(await paste.inputValue(), "");
  await paste.fill(backupJSON);
  await enter("Import key");
  await expandLogin(p, "demo.test");
  await inspect("restored");
}
async function automatic() {
  await zoom(2, 320);
  await enter("Sync");
  await seen("Off");
  await enter("Automatic sync");
  await enter("Set up automatic sync");
  const url = label("Sync server URL");
  await url.waitFor();
  await inspect("automatic setup", [["textbox", /^Sync server URL$/]]);
  await url.fill(sync + "?token=test");
  await enter("Enable sync");
  await seen(/Remove any tokens/);
  await inspect("invalid endpoint", [["alert", /.*/]]);
  await enter("Cancel");
  await button("Set up automatic sync").waitFor();
  await inspect("cancel setup", [], false);
  await enter("Set up automatic sync");
  await url.fill(sync);
  await enter("Enable sync");
  await seen(/Still off/);
  await inspect("unavailable endpoint", [["alert", /.*/]]);
  fixture.available = true;
  await enter("Enable sync");
  await seen(/Last successful check/);
  await seen("On");
  await inspect("automatic enabled");
  fixture.available = false;
  await enter("Sync now");
  await seen("Retrying");
  await seen(/Server unavailable or access denied/);
  await inspect("automatic outage", [["status", /.*/]]);
  fixture.available = true;
  await enter("Sync now");
  await seen("On");
  await enter("Turn off");
  await seen("Off");
  await enter("Set up automatic sync");
  assert(mirror.size > 0);
  await seen(/Reconnect to the same address/);
  await seen(sync);
  assert.equal(await url.count(), 0);
  await inspect("pinned endpoint");
  await pending();
  await enter("Cancel");
  await enter("Vault");
}

async function refresh() {
  await zoom(2, 240);
  entries[0] = await bundle(login(1, 1800, "different"));
  entries.push(await bundle(login(1, 2000, "changed"), login(2, 2000, "other", "other"), login(3, 2000, "remove", "remove")));
  await enter("Refresh from chain");
  await seen(/Could not load wallet history/);
  await inspect("refresh error", [["alert", /.*/]]);
  entries[0] = original;
  await enter("Refresh from chain");
  await seen("Chain checked");
  await expandLogin(p, "demo.test");
  await seen("changed");
  await seen("other.test");
  await enter("Edit login");
  await p.locator("#username").fill("cancelled");
  await enter("Cancel");
  await expandLogin(p, "demo.test");
  await seen("changed");
  await inspect("cancel edit");
  await enter("Edit login");
  await p.locator("#username").fill("updated");
  await enter("Update credential");
  await expandLogin(p, "demo.test");
  await seen("updated");
  for (const width of [240, 320]) {
    await zoom(2, width);
    await enter("Delete login");
    await button("Cancel").waitFor();
    assert(await focused(button("Cancel")));
    await checkReviewAction(p, "Cancel");
    await checkReviewAction(p, "Confirm delete");
    await inspect("delete review", [["button", /^Confirm delete$/]]);
    await p.keyboard.press("Tab");
    assert(await focused(button("Confirm delete")));
    await p.keyboard.press("Escape");
    assert(await focused(button("Delete login")));
  }
  await expandLogin(p, "remove.test");
  const remove = p.locator("article").filter({ hasText: "remove.test" });
  await enter("Delete login", remove);
  await enter("Confirm delete", remove);
  await remove.waitFor({ state: "detached" });
  await seen("other.test");
  await inspect("after deletion");
}

async function settings() {
  await zoom(2, 240);
  await enter("Settings");
  fixture.offline = true;
  await enter("Wallet and storage");
  await seen(/Network unavailable/);
  await inspect("network unavailable");
  fixture.offline = false;
  await enter("Wallet and storage");
  await enter("Wallet and storage");
  const astar = p.getByRole("switch", { name: "Enable Astar chain" });
  await astar.waitFor();
  await inspect("network switches", [["switch", /Enable Astar chain/], ["switch", /Enable Base chain/]]);
  if (await astar.getAttribute("aria-checked") !== "true") await astar.press("Space");
  await p.waitForFunction(async () => JSON.parse((await chrome.storage.local.get("enabledChainIds")).enabledChainIds).length === 2);
  await enter("Add repository");
  const url = label("Repository URL"), token = label("Personal access token"), display = label("Display name");
  await url.fill("https://example.test");
  await token.fill("github_pat_synthetic");
  assert(await button("Save repository").isDisabled());
  await inspect("invalid repository", [["alert", /.*/]]);
  await enter("Cancel");
  await inspect("cancel repository", [], false);
  await p.keyboard.press("Tab");
  console.log("After cancel, Tab", await p.evaluate(() => [document.activeElement.tagName,
    document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent.slice(0, 25)]));
  await enter("Add repository");
  assert.equal(await token.inputValue(), "");
  await url.fill("https://github.com/" + repo);
  await token.fill("github_pat_synthetic");
  await display.fill("Weekend");
  await url.focus();
  await traverse(token, button("Show personal access token"), display, button("Cancel"), button("Save repository"));
  await inspect("save repository");
  await enter("Save repository");
  const remove = "Remove repository Weekend";
  await button(remove).waitFor();
  p.once("dialog", dialog => dialog.dismiss());
  await enter(remove);
  await button(remove).waitFor();
  await inspect("cancel disconnect", [["button", /^Remove repository Weekend$/]]);
}

async function moveCancel() {
  for (const [action, title] of [["Move vault to GitHub", "Move to GitHub"], ["Move to S3", "Move vault"]]) {
    if (!await button(action).isVisible()) await enter("Wallet and storage");
    await enter(action);
    await seen(title);
    await inspect(title, [["button", /^Back$/]]);
    await enter("Back");
    await button("Settings").waitFor();
    await inspect("back from " + title, [], false);
    await enter("Settings");
  }
}

const base = p.locator('[data-chain-id="8453"]');
const openBase = "Open wallet website for Base";
const pushBackup = "Push to GitHub backup Weekend (synthetic/periodic)";
const pending = () => seen(/2 changes awaiting blockchain confirmation/);
async function manual() {
  await enter("Sync");
  await pending();
  await enter("GitHub backups");
  const backup = p.locator("[data-repo-url]");
  await backup.getByText(/0 files on GitHub/).waitFor();
  await enter(pushBackup, backup);
  await button("Retry").waitFor();
  assert(await button(pushBackup, backup).isDisabled());
  await inspect("public backup", [["alert", /.*/]]);
  assert.equal(files.length, 0);
  fixture.privateRepo = true;
  await enter("Retry");
  await backup.getByText(/0 files on GitHub/).waitFor();
  await button(openBase, base).waitFor();
  await inspect("destinations");
  await capture("destinations", base);
  const labels = [openBase, "Push to Base", "Open wallet website for Astar", "Push to Astar", pushBackup];
  const actions = (await tree()).filter(n => role(n) === "button" && /^(Push|Open)\b/.test(name(n)));
  assert.deepEqual(actions.map(name).sort(), [...labels].sort());
  await button(openBase).focus();
  await traverse(button("Push to Base"), button("Open wallet website for Astar"), button("Push to Astar"),
    button("GitHub backups"), button(pushBackup));
  await enter(pushBackup, backup);
  await seen("Push complete");
  assert.equal(files.length, 3);
  await pending();
  await inspect("backup complete");
  await enter("Push to Base", base);
  await seen(/Open the configured Keyvault website/);
  await inspect("no website", [["alert", /.*/]]);
  await pending();
  await enter("Retry");
  await button(openBase, base).waitFor();
}

async function checkContrast(control, state) {
  const ratio = await control.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
    const style = getComputedStyle(el);
    const canvas = document.createElement("canvas").getContext("2d");
    function luminance(color) {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = canvas.getImageData(0, 0, 1, 1).data;
      if (alpha !== 255) throw Error("Expected opaque control colors");
      const linear = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      return 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
    }
    const text = luminance(style.color), background = luminance(style.backgroundColor);
    return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
  });
  console.log("Control contrast", state, ratio.toFixed(2));
  assert(ratio >= 4.5);
}

async function publication() {
  const [web] = await Promise.all([ctx.waitForEvent("page"), enter(openBase, base)]);
  // A chrome.tabs.create navigation can start before Playwright attaches.
  // Reload its verified target through the local fixture after attachment.
  await web.waitForURL(/^(https:|chrome-error:)/, { waitUntil: "load" });
  await web.bringToFront();
  const session = await ctx.newCDPSession(web);
  const { entries: history, currentIndex } = await session.send("Page.getNavigationHistory");
  const target = history[currentIndex].url;
  assert.equal(target, site + "/?chain=base_8453");
  await web.goto(target);
  await web.setViewportSize({ width: 1280, height: 820 });
  await button("Connect wallet", web).waitFor();
  const preview = web.getByRole("link", { name: "Preview guide", exact: true });
  assert(await preview.isVisible());
  assert.equal(await preview.getAttribute("href"), "https://www.blockchainkeyvault.com/preview");
  await web.setViewportSize({ width: 640, height: 820 });
  const id = await p.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  await p.evaluate(id => chrome.tabs.setZoom(id, 2), id);
  await web.waitForFunction(() => innerWidth === 320 && devicePixelRatio === 2);
  async function website(state, expected) {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const active = nodes.findLast(n => n.properties?.some(v => v.name === "focused" && v.value.value));
    const bounds = await web.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth, document.activeElement.tagName]);
    assert.equal(bounds[0], bounds[2], "Site overflow at " + state);
    console.log(state, bounds.join("/"), active && brief(active));
    if (process.env.KEYVAULT_AXE_SOURCE) {
      const issues = await web.evaluate(async () => {
        const report = await window.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        });
        return ["violations", "incomplete"].flatMap(kind => report[kind].map(rule =>
          [kind, rule.id, rule.nodes.length]));
      });
      console.log("Website axe", state, issues);
      assert.deepEqual(issues.filter(([kind]) => kind === "violations"), [], state);
    }
    for (const [r, pattern] of expected)
      assert(nodes.some(n => role(n) === r && pattern.test(name(n))), state + " missing " + r + " " + pattern);
  }
  if (process.env.KEYVAULT_AXE_SOURCE) {
    const source = await readFile(process.env.KEYVAULT_AXE_SOURCE, "utf8");
    assert.equal(createHash("sha256").update(source).digest("hex"),
      "880970c081707360e64f34cea25ff91892f5bc95675b0776925b9709dd8a68bb");
    await web.evaluate(source);
  }
  const connect = button("Connect wallet", web);
  await connect.press("Enter");
  const dialog = web.getByRole("dialog", { name: "Connect wallet" });
  await dialog.waitFor();
  await dialog.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
  await website("provider picker", [["dialog", /Connect wallet/], ["button", /Local test wallet/]]);
  const provider = button(/Local test wallet/, web);
  assert(await focused(provider));
  await web.keyboard.press("Tab");
  assert(await focused(button("Close", web)));
  await web.keyboard.press("Tab");
  assert(await focused(provider));
  await web.keyboard.press("Shift+Tab");
  assert(await focused(button("Close", web)));
  await web.keyboard.press("Escape");
  await web.getByRole("dialog").waitFor({ state: "hidden" });
  await web.waitForFunction(() => document.activeElement.id === "connect-wallet-modal");
  await connect.press("Enter");
  await enter(/Local test wallet/, web);
  await button("Switch to Base", web).waitFor();
  await website("network mismatch", [["button", /^Switch to Base$/]]);
  const changeNetwork = button("Switch to Base", web);
  await checkContrast(changeNetwork, "switch default");
  await changeNetwork.focus();
  await checkContrast(changeNetwork, "switch focus");
  await changeNetwork.hover();
  await checkContrast(changeNetwork, "switch hover");
  await web.mouse.move(0, 0);
  await capture("network", button("Switch to Base", web), session);
  await enter("Switch to Base", web);
  await web.getByText("Ready for updates").waitFor();
  await website("ready", [["status", /.*/], ["button", /Disconnect wallet/]]);
  await web.getByText(/Review the network and fee/).waitFor();
  assert.equal(await web.getByText(/\b\d+\.\d+\.\d+\b/).count(), 0);
  await web.locator('[aria-current="step"]').filter({ hasText: /Manual uploads, choose Push for Base/ }).waitFor();
  await web.bringToFront();
  await enter("Push to Base", base);
  await button("Retry or check confirmation", web).waitFor();
  await website("rejected", [["alert", /.*/], ["button", /Retry or check confirmation/]]);
  const rejection = await web.getByRole("alert").first().evaluate(el => ({
    length: el.textContent.length, includesCall: el.textContent.includes(window.batch.data),
    rejection: /reject/i.test(el.textContent), height: el.getBoundingClientRect().height,
    retryTop: el.querySelector("button").getBoundingClientRect().top,
  }));
  console.log("Rejection summary", rejection);
  assert(rejection.rejection && rejection.length < 150 && !rejection.includesCall);
  assert(await focused(web.getByRole("alert").first()));
  await web.keyboard.press("Tab");
  assert(await focused(button("Retry or check confirmation", web)));
  await checkReviewAction(web, "Retry or check confirmation");
  const retry = button("Retry or check confirmation", web);
  await checkContrast(retry, "retry focus");
  await capture("rejected", retry, session);
  await retry.hover();
  await checkContrast(retry, "retry hover");
  await web.mouse.move(0, 0);
  const close = button("Dismiss notification", web);
  assert(await close.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return getComputedStyle(el).opacity === "1" && rect.width >= 24 && rect.height >= 24;
  }));
  await close.focus();
  const buttons = (await session.send("Accessibility.getFullAXTree")).nodes;
  const action = buttons.find(n => role(n) === "button" && n.properties?.some(v => v.name === "focused" && v.value.value));
  assert(action && await focused(close));
  assert.equal(name(action), "Dismiss notification");
  await web.keyboard.press("Enter");
  await close.waitFor({ state: "hidden" });
  assert.equal(await web.evaluate(() => window.attempts), 1);
  await enter("Retry or check confirmation", web);
  const hash = web.getByLabel("Transaction hash from your wallet");
  await hash.waitFor();
  await website("hash required", [["textbox", /Transaction hash from your wallet/], ["button", /^Verify transaction$/]]);
  await hash.fill("invalid");
  await web.keyboard.press("Tab");
  assert(await focused(button("Verify transaction", web)));
  await enter("Verify transaction", web);
  await web.getByText(/Enter a complete transaction hash/).waitFor();
  await checkContrast(button("Verify transaction", web), "verify focus");
  await hash.fill("0x" + "4".repeat(64));
  await enter("Verify transaction", web);
  await web.getByText("Could not check transaction.", { exact: true }).waitFor();
  assert.equal(await web.getByText(/synthetic RPC details/).count(), 0);
  await hash.fill("0x" + "2".repeat(64));
  await enter("Verify transaction", web);
  await web.getByText(/Transaction does not match/).waitFor();
  await website("wrong transaction", [["alert", /.*/]]);
  await pending();
  await seen(/Saved publication/);
  assert.equal(await web.evaluate(() => window.attempts), 2);
  await inspect("lost reply", [["button", /^Resume$/], ["button", /^Open website$/], ["button", /^Pushing to Base$/]]);
  fixture.batch = await web.evaluate(() => window.batch);
  await hash.fill(hashForBatch);
  await enter("Verify transaction", web);
  await web.getByText(/Receipt destination mismatch/).waitFor();
  await seen(/Receipt mismatch/);
  await button("Check confirmation").waitFor();
  await website("wrong receipt on site", [["alert", /.*/]]);
  assert.equal(await web.evaluate(() => window.attempts), 2);
  await web.close();
  await p.bringToFront();
  await enter("Vault");
  await button("New login").waitFor();
  await enter("Sync");
  const priorReads = fixture.receiptReads;
  await enter("Check confirmation");
  await button("Check confirmation").waitFor();
  await p.locator("section").filter({ has: button("Check confirmation") }).getByText("Receipt mismatch").waitFor();
  assert(fixture.receiptReads > priorReads);
  await inspect("wrong receipt", [["alert", /.*/], ["button", /^Check confirmation$/]]);
  await capture("receipt", button("Check confirmation"));
  await pending();
  assert.equal(await button("Resume").count(), 0);
  await enter("Vault");
  await expandLogin(p, "demo.test");
  await seen("updated");
  await seen("other.test");
  assert.equal(await p.getByText("remove.test").count(), 0);
}

try {
  await installWallet(ctx);
  await setup();
  await refresh();
  await automatic();
  await settings();
  await moveCancel();
  await manual();
  await publication();
  console.log("PASS functional assertions. Review accessibility observations separately.");
} finally {
  discovery.resolve();
  await ctx.close();
}
