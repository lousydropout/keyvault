import assert from "node:assert/strict";
import { checkDeleteReview } from "./accessibility.mjs";
import { expandLogin } from "./login-card.mjs";

export const markers = ["Private locations 1792", "example backup location 5281", "data:image/png"];
const [title, text] = markers;

async function notes({ panel, click }) {
  await click("Tools");
  await panel.getByRole("menuitem", { name: "Secure notes", exact: true }).click();
}

export async function createItems(p) {
  const { panel, click, visible } = p;
  await notes(p);
  await click("New note");
  await panel.getByLabel("Title", { exact: true }).fill(title);
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill(text + " draft");
  await click("Save note");
  await visible(title);
  assert(!((await panel.locator("body").innerText()).includes(text)));
  await panel.getByText(title, { exact: true }).click();
  await visible("Edit note");
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill(text);
  await click("Save note");
  await visible(title);
  await click("Vault");
  await expandLogin(panel, "demo.test");
  await click("Edit login");
  await panel.getByText("Site icon", { exact: true }).click();
  const input = panel.getByLabel("Choose site icon");
  await input.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer: Buffer.from("<svg/>") });
  await panel.getByText(/Couldn’t update the icon/).waitFor();
  const png = await panel.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    canvas.getContext("2d").fillRect(0, 0, 16, 16);
    return canvas.toDataURL().split(",")[1];
  });
  await input.setInputFiles({ name: "custom.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await panel.getByRole("button", { name: "Site icon", exact: true }).locator("img").waitFor();
  await click("Update credential");
  await expandLogin(panel, "demo.test");
  await panel.locator("article h2 img").waitFor();
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

export async function checkItems(p, remove = false) {
  const { panel, click } = p;
  await click("Vault");
  await expandLogin(panel, "demo.test");
  const image = panel.locator("article h2 img");
  await image.waitFor();
  assert.equal(await image.evaluate(img => img.decode().then(() => img.naturalWidth)), 16);
  if (remove) {
    await click("Edit login");
    await panel.getByText("Site icon", { exact: true }).click();
    const preview = panel.getByRole("button", { name: "Site icon", exact: true }).locator("img");
    const original = await preview.getAttribute("src");
    assert(original?.startsWith("data:image/png;base64,"));
    // Retain a valid PNG header and dimensions but omit the image data.
    const truncated = Buffer.from(original.split(",")[1], "base64").subarray(0, 33);
    await panel.getByLabel("Choose site icon").setInputFiles({
      name: "truncated.png", mimeType: "image/png", buffer: truncated,
    });
    await panel.getByText(/Couldn’t update the icon/).waitFor();
    assert.equal(await preview.getAttribute("src"), original);
    await click("Cancel");
    await expandLogin(panel, "demo.test");
    assert.equal(await image.getAttribute("src"), original);
    console.log("PASS D14 truncated PNG rejected and restored icon preserved after cancel");
    await click("Edit login");
    await panel.getByText("Site icon", { exact: true }).click();
    await click("Remove icon");
    await click("Update credential");
    await expandLogin(panel, "demo.test");
    await image.waitFor({ state: "hidden" });
    await panel.locator("article h2").getByText("D", { exact: true }).waitFor();
  }
  await notes(p);
  const search = panel.getByLabel("Search note titles");
  await search.fill("5281"); // Unique to the note body.
  await panel.getByText("No matching notes.", { exact: true }).waitFor();
  assert.equal(await panel.getByText(title, { exact: true }).count(), 0);
  await search.clear();
  await panel.getByText(title, { exact: true }).waitFor();
  await search.fill("LOCATIONS");
  await panel.getByText(title, { exact: true }).waitFor();
  assert(!(await panel.locator("body").innerText()).includes(text));
  console.log("PASS D13 restored notes search by title only and keep matching bodies hidden");
  await panel.getByText(title, { exact: true }).click();
  assert.equal(await panel.getByRole("textbox", { name: "Note", exact: true }).inputValue(), text);
  if (remove) {
    await checkDeleteReview(panel, "Delete note");
    await click("Delete note");
    await click("Confirm delete");
    await p.visible("No notes yet");
  }
  await click("Vault");
  console.log("PASS restored edited note and normalized site icon" + (remove ? ", deletion and initial fallback" : ""));
}

export async function testFavicons({ panel, click }) {
  // Model user consent and Chrome's internal cache without using a real
  // browsing history. No remote icon provider should receive any request.
  await panel.evaluate(() => {
    const state = window.iconTest = { allow: false, granted: false, lookups: [] };
    const permissions = chrome.permissions;
    for (const name of ["request", "contains", "remove"]) {
      const original = permissions[name].bind(permissions);
      permissions[name] = (args, ...rest) => {
        if (!args.permissions?.includes("favicon")) return original(args, ...rest);
        if (name === "request") state.granted = state.allow;
        if (name === "remove") state.granted = false;
        return Promise.resolve(state.granted);
      };
    }
    const original = window.fetch;
    window.fetch = async (input, ...rest) => {
      const url = String(input);
      if (!url.startsWith(chrome.runtime.getURL("_favicon/"))) return original(input, ...rest);
      const page = new URL(url).searchParams.get("pageUrl");
      state.lookups.push(page);
      if (!state.granted) throw new Error("No favicon access");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 16;
      if (page === "https://icons.test/" || page === "https://demo.test/") canvas.getContext("2d").fillRect(2, 2, 10, 10);
      return new Response(await new Promise(resolve => canvas.toBlob(resolve)));
    };
  });
  const lookups = () => panel.evaluate(() => window.iconTest.lookups.filter(url => url !== "https://no-icon.invalid/"));
  const settings = async () => { await click("Settings"); await click("Site icons"); };
  const automatic = panel.getByRole("switch", { name: "Auto-save favicons for new logins" });
  const display = panel.getByRole("switch", { name: "Show site icons" });
  const checked = async (item, value) => panel.locator('[role="switch"][aria-checked="' + value + '"]')
    .and(item).waitFor();
  await settings();
  await checked(display, true);
  await checked(automatic, false);
  await automatic.click();
  await panel.getByText(/Favicon access was denied/).waitFor();
  await checked(automatic, false);
  await panel.evaluate(() => { window.iconTest.allow = true; });
  await click("Vault");
  await expandLogin(panel, "demo.test");
  await click("Edit login");
  const disclosure = panel.getByRole("button", { name: "Site icon", exact: true });
  assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
  await click("Cache favicon");
  await disclosure.locator("img").waitFor();
  assert.equal(await panel.evaluate(() => window.iconTest.granted), false);
  await click("Undo");
  assert.equal(await disclosure.locator("img").count(), 0);
  await click("Cache favicon");
  await disclosure.locator("img").waitFor();
  await click("Update credential");
  await expandLogin(panel, "demo.test");
  await panel.locator("article h2 img").waitFor();
  assert.deepEqual(await lookups(), ["https://demo.test/", "https://demo.test/"]);
  await panel.evaluate(() => { window.iconTest.lookups = []; });
  await settings();
  await automatic.click();
  await checked(automatic, true);
  await click("Vault");
  await expandLogin(panel, "demo.test");
  await click("Edit login");
  await click("Update credential");
  assert.deepEqual(await lookups(), []);
  const site = await panel.context().newPage();
  await site.route("https://icons.test/**", route => route.fulfill({ contentType: "text/html", body: "<title>Test</title>" }));
  await site.goto("https://icons.test/sign-in?private=1");
  await site.bringToFront();
  await click("New login");
  const checkbox = panel.getByLabel("Save this site’s favicon if available");
  await checkbox.waitFor();
  await panel.locator("#URL").fill("https://other.test");
  assert.equal(await checkbox.count(), 0);
  await panel.locator("#URL").fill("https://icons.test");
  await checkbox.waitFor();
  await panel.locator("#username").fill("icon-login");
  assert.deepEqual(await lookups(), []);
  await click("Add credential");
  await panel.bringToFront();
  await expandLogin(panel, "icons.test");
  const image = panel.getByRole("button", { name: "icons.test", exact: true }).locator("img");
  await image.waitFor();
  assert.deepEqual(await lookups(), ["https://icons.test/"]);
  await click("Edit login");
  await panel.getByText("Site icon", { exact: true }).click();
  await click("Remove icon");
  await click("Cancel");
  await expandLogin(panel, "icons.test");
  await image.waitFor();
  await click("Edit login");
  assert.deepEqual(await lookups(), ["https://icons.test/"]);
  await click("Refresh favicon");
  await panel.getByText("This icon is already saved.").waitFor();
  await click("Update credential");
  await settings();
  await display.click();
  await checked(display, false);
  await checked(automatic, false);
  await click("Vault");
  await expandLogin(panel, "icons.test");
  assert.equal(await image.count(), 0);
  await settings();
  await display.click();
  await checked(display, true);
  await checked(automatic, false);
  await click("Vault");
  await expandLogin(panel, "icons.test");
  await image.waitFor();
  assert.deepEqual(await lookups(), ["https://icons.test/", "https://icons.test/"]);
  await site.close();
  await panel.evaluate(() => {
    window.iconTest.granted = false;
    // Simulate permission being revoked immediately after the user grants it.
    const request = chrome.permissions.request;
    chrome.permissions.request = async (...args) => {
      const allowed = await request(...args);
      window.iconTest.granted = false;
      return allowed;
    };
  });
  await settings();
  await automatic.click();
  await checked(automatic, false);
  await panel.waitForFunction(() => !window.iconTest.granted);
  console.log("PASS favicon consent, creation only, explicit edits, cancellation and local display settings");
}
