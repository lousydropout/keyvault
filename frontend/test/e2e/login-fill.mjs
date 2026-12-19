import { expandLogin } from "./login-card.mjs";
// Exercise the packaged extension against offline, synthetic sign-in forms.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true, executablePath: process.env.KEYVAULT_BROWSER,
  // The browser debugging pipe lets this disposable profile reload the
  // unpacked build while keeping the synthetic site on the password step.
  ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--enable-unsafe-extension-debugging", "--host-resolver-rules=MAP * ~NOTFOUND"],
});
context.setDefaultTimeout(10000);
try {
  const browser = await context.browser().newBrowserCDPSession();
  const loaded = await browser.send("Extensions.loadUnpacked", { path: dist });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(() => {
    const urls = ["Apple", "apple.com", "https://browserbase.com/sign-in", "https://other.apple.com",
      "https://api.github.com", "https://b.example", "https://studio.example", "https://studio.example/work"];
    return chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify(urls.map((url, id) => ({
      id: id + 1, type: 0, timestamp: 1000, url, username: "alex" + id + "@example.org",
      password: "synthetic" + id, linkedSites: id === 6 ? ["https://studio-alt.example"] : undefined, description: "", version: 1, isDeleted: false,
    }))) });
  });
  const panel = context.pages()[0];
  await panel.setViewportSize({ width: 320, height: 680 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const button = name => panel.getByRole("button", { name, exact: true });
  await button("No passphrase").click();
  await panel.getByRole("checkbox").check();
  await button("Continue without passphrase").click();
  await button("All sites (8)").waitFor();
  await panel.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    window.passwordSent = [];
    chrome.tabs.sendMessage = (tab, message, options) => {
      if (message.action === "fillCredentials") window.passwordSent.push(!!message.password);
      return send(tab, message, options);
    };
  });
  const site = await context.newPage();
  await site.route("**/*", route => route.fulfill({ contentType: "text/html",
    body: '<form onsubmit="window.didSubmit=true;return false">' +
      (new URL(route.request().url()).origin === "https://account.apple.com"
        ? '<input type="text" placeholder="Email or Phone Number">'
        : '<label>Email<input type="email"></label>') + '<button>Continue</button></form>',
  }));
  await site.goto("https://browserbase.com/sign-in");
  await site.bringToFront();
  const first = panel.locator("article").first();
  const input = site.locator("input");
  await button("Fill").waitFor();
  assert.equal(await first.locator("h2 bdi").innerText(), "browserbase.com");
  await first.getByText("alex2@example.org", { exact: true }).waitFor();
  assert.equal(await panel.getByText("alex1@example.org").count(), 0);
  assert.equal(await button("Copy username").count(), 0);
  assert.equal(await button("Copy password").count(), 0);
  assert.equal(await panel.locator("article h2 button[aria-expanded=true]").count(), 0);
  if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({ path: resolve(process.env.PANEL_SCREENSHOTS, "compact-vault.png"), animations: "disabled" });
  assert.equal(await input.inputValue(), "");
  // Assistive technology needs an existing live region before the first update.
  const result = first.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
  assert.equal(await result.count(), 1, "The Fill announcement region must exist before activation");
  const region = await result.elementHandle();
  assert.equal(await region.textContent(), "");
  await panel.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (...args) => {
      if (args[1].action === "checkLoginFields") {
        chrome.tabs.sendMessage = send;
        await new Promise(resolve => { window.resumeFill = resolve; });
      }
      return send(...args);
    };
  });
  await button("Fill").press("Enter");
  await panel.waitForFunction(() => !!window.resumeFill);
  assert(await button("Fill").isDisabled());
  assert(await button("Fill").evaluate(node => node === document.activeElement));
  await panel.keyboard.press("Enter");
  await panel.evaluate(() => window.resumeFill());
  await result.filter({ hasText: /Username filled/ }).waitFor();
  assert(await button("Fill").evaluate(node =>
    node === document.activeElement && node.ariaDescribedByElements?.[0]?.getAttribute("role") === "status"));
  assert.equal(await region.textContent(), "Username filled. Continue on the site, then choose Fill again for your password.");
  assert.equal(await input.inputValue(), "alex2@example.org");
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false]);
  assert(!await site.evaluate(() => window.didSubmit));
  await site.evaluate(() => { document.querySelector("form").innerHTML = '<input type="password">'; });
  assert.equal(await input.inputValue(), "");
  for (let attempt = 0; attempt < 2; attempt++) {
    await input.fill("");
    await button("Fill").press("Enter");
    await site.waitForFunction(() => document.querySelector("input").value.length > 0);
    await result.filter({ hasText: /Login filled/ }).waitFor();
    assert.equal(await input.inputValue(), "synthetic2");
    assert.equal(await region.textContent(), "Login filled. Check the fields before signing in.");
    assert(!await site.evaluate(() => window.didSubmit));
  }
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true, true]);

  for (const html of [
    '<input type="email"><input type="email">',
    '<input type="email" autocomplete="one-time-code">',
    '<input type="email" hidden>',
    '<form action="http://example.org"><input type="email"></form>',
    '<input type="email"><input type="password" autocomplete="new-password">',
    '<iframe srcdoc="<input type=email>"></iframe>',
  ]) {
    await site.evaluate(html => { document.body.innerHTML = html; }, html);
    await button("Fill").click();
    await panel.getByText(/Could not identify a sign-in field/).waitFor();
    assert.equal(await region.textContent(), "", "Failed Fill retained a previous success");
    assert(await button("Fill").evaluate(node =>
      node.ariaDescribedByElements?.[0]?.getAttribute("role") === "alert"));
  }
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true, true]);
  assert.equal(await button("This site (1)").getAttribute("aria-pressed"), "true");
  assert.equal(await panel.getByText("b.example", { exact: true }).count(), 0);
  await expandLogin(panel, "b.example");
  await panel.getByText("alex5@example.org", { exact: true }).waitFor();
  await button("Copy username").waitFor();
  await panel.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await site.goto("https://account.apple.com/sign-in");
  const fillApple = button("Fill on account.apple.com");
  await fillApple.waitFor();
  assert.equal(await first.locator("h2 bdi").innerText(), "apple.com");
  assert.equal(await panel.getByText("alex2@example.org").count(), 0);
  assert.equal(await panel.getByText("alex5@example.org").count(), 0);
  assert.equal(await button("Copy username").count(), 0);
  assert.equal(await panel.evaluate(() => scrollY), 0);
  assert.equal(await button("This site (1)").getAttribute("aria-pressed"), "true");
  assert.equal(await panel.getByText("b.example", { exact: true }).count(), 0);
  assert.equal(await input.inputValue(), "");
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({path: resolve(process.env.PANEL_SCREENSHOTS, "fill-card.png"), fullPage: true});
  await fillApple.click();
  await panel.getByText(/Username filled/).waitFor();
  assert.equal(await input.inputValue(), "alex1@example.org");
  assert.equal(await first.locator("h2 bdi").innerText(), "apple.com");
  await site.evaluate(() => { document.querySelector("form").innerHTML = '<input type="password">'; });
  await fillApple.click();
  await panel.getByText(/Login filled/).waitFor();
  assert.equal(await input.inputValue(), "synthetic1");
  await site.goto("https://account.apple.com.fake.test/");
  await fillApple.waitFor({ state: "hidden" });
  await button("This site (0)").waitFor();
  assert.equal(await input.inputValue(), "");
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true, true, false, true]);
  console.log("PASS ranked logins, email-first fill, password isolation, one-click domain fill and navigation");

  // A saved subdomain beats the base domain on deeper descendants.
  await site.goto("https://child.other.apple.com/sign-in");
  await button("This site (2)").waitFor();
  assert.deepEqual(await panel.locator("article h2 bdi").allTextContents(), ["other.apple.com", "apple.com"]);
  assert.equal(await input.inputValue(), "");
  await first.getByRole("button", { name: "Fill on child.other.apple.com" }).click();
  await first.getByText(/Username filled/).waitFor();
  assert.equal(await input.inputValue(), "alex3@example.org");
  assert(!await site.evaluate(() => window.didSubmit));
  console.log("PASS closest parent ranks first and fills only the selected account on a nested host");

  // A different origin taking over the password step must not inherit
  // the username selection, even if that page has a matching form.
  await site.goto("https://redirect.example/sign-in");
  await site.evaluate(() => { document.body.innerHTML = '<input type="password">'; });
  await button("This site (0)").waitFor();
  assert.equal(await button("Fill").count(), 0);
  assert.equal(await input.inputValue(), "");
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true, true, false, true, false]);
  console.log("PASS D07 cross-origin password step does not inherit the previous login");

  // The menu permits a single explicit fill on another HTTPS site. Saving
  // that site is separate and must never release a login by itself.
  await site.goto("https://secondary.example.org/sign-in?ignored=1");
  await button("All sites (8)").click();
  const account = panel.locator("article").filter({ hasText: "browserbase.com" });
  assert.equal(await account.getByText("alex2@example.org").count(), 0);
  const actions = account.getByRole("button", { name: "Login actions" });
  const menu = panel.getByRole("menu");
  await actions.click();
  await menu.getByText("https://secondary.example.org", { exact: true }).waitFor();
  if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({ path: resolve(process.env.PANEL_SCREENSHOTS, "login-actions.png"), animations: "disabled" });
  await menu.getByRole("menuitem", { name: /Fill on this site/ }).press("Enter");
  await account.getByText(/Username filled/).waitFor();
  assert(await actions.evaluate(node => node === document.activeElement &&
    node.ariaDescribedByElements?.[0]?.textContent === "Username filled. Use the same menu on the password step."));
  assert.equal(await input.inputValue(), "alex2@example.org");
  await button("This site (0)").waitFor();
  await site.evaluate(() => { document.body.innerHTML = '<input type="password">'; });
  // Navigate after field discovery, before the final origin check.
  await panel.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    let checked = false;
    chrome.tabs.sendMessage = async (...args) => {
      if (checked && args[1].action === "readOrigin") {
        chrome.tabs.sendMessage = send;
        await new Promise(resolve => { window.releaseProbe = resolve; });
        const origin = await send(...args);
        window.rechecked = origin;
        return origin;
      }
      const result = await send(...args);
      if (args[1].action === "checkLoginFields" && result === "password") checked = true;
      return result;
    };
  });
  const sentBefore = await panel.evaluate(() => window.passwordSent.length);
  await actions.click();
  await menu.getByRole("menuitem", { name: /Fill on this site/ }).click();
  await panel.waitForFunction(() => !!window.releaseProbe);
  assert(await actions.isDisabled());
  await panel.keyboard.press("ArrowDown");
  await panel.keyboard.press("Enter");
  assert.equal(await menu.count(), 0, "A second activation reopened the menu during a pending Fill");
  await site.goto("https://replacement.example/sign-in");
  await site.evaluate(() => { document.body.innerHTML = '<input type="password">'; });
  await panel.evaluate(() => window.releaseProbe());
  await panel.waitForFunction(() => window.rechecked === "https://replacement.example");
  await button("This site (0)").waitFor();
  assert.equal(await panel.evaluate(() => window.passwordSent.length), sentBefore);
  assert.equal(await input.inputValue(), "");
  console.log("PASS D08 navigation during a one-time fill cancels credential delivery");
  await site.goto("https://secondary.example.org/sign-in");
  await button("All sites (8)").click();
  await site.evaluate(() => { document.body.innerHTML = '<input type="password">'; });
  // Move the intended tab to a second window during discovery. Even a
  // replacement tab on the same origin must not receive this one-time fill.
  const substitute = await context.newPage();
  await substitute.route("**/*", route => route.fulfill({ contentType: "text/html", body: '<input type="password">' }));
  await substitute.goto("https://secondary.example.org/other");
  await site.bringToFront();
  await button("All sites (8)").click();
  await panel.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (...args) => {
      const result = await send(...args);
      if (args[1].action === "checkLoginFields" && result === "password") {
        chrome.tabs.sendMessage = send;
        await new Promise(resolve => { window.releaseWindowProbe = resolve; });
      }
      return result;
    };
  });
  await actions.click();
  await menu.getByRole("menuitem", { name: /Fill on this site/ }).click();
  await panel.waitForFunction(() => !!window.releaseWindowProbe);
  const moved = await panel.evaluate(async () => {
    const [target] = await chrome.tabs.query({active: true, currentWindow: true});
    const other = await chrome.windows.create({ tabId: target.id, focused: true });
    if (other.id === target.windowId) throw Error("Expected a separate window");
    return { id: target.id, windowId: target.windowId };
  });
  await substitute.bringToFront();
  await panel.evaluate(() => window.releaseWindowProbe());
  // Changing tabs resets the vault list to This site and unmounts the
  // previous action. Reopen All sites only after the new tab is selected.
  await panel.locator('button[aria-pressed="true"]').filter({ hasText: "This site (0)" }).waitFor();
  await button("All sites (8)").click();
  await actions.click();
  await menu.getByText("https://secondary.example.org", { exact: true }).waitFor();
  await panel.keyboard.press("Escape");
  assert.equal(await panel.evaluate(() => window.passwordSent.length), sentBefore);
  assert.equal(await substitute.locator("input").inputValue(), "");
  assert.equal(await input.inputValue(), "");
  await panel.evaluate(({id, windowId}) => chrome.tabs.move(id, {windowId, index: -1}), moved);
  await site.bringToFront();
  await substitute.close();
  await button("All sites (8)").click();
  console.log("PASS D08 moving a tab between windows did not transfer a pending fill");
  await actions.click();
  await menu.getByRole("menuitem", { name: /Fill on this site/ }).click();
  await account.getByText(/Login filled/).waitFor();
  assert.equal(await input.inputValue(), "synthetic2");
  assert.equal(await panel.evaluate(() => window.passwordSent.length), sentBefore + 1);
  await button("This site (0)").waitFor();
  await site.evaluate(() => { document.body.innerHTML = '<input type="email">'; });
  await actions.click();
  await menu.getByRole("menuitem", { name: /Add this site/ }).click();
  await button("This site (1)").waitFor();
  assert.equal(await input.inputValue(), "");
  await button("This site (1)").click();
  await actions.click();
  assert(await menu.getByText("Site already added").isDisabled());
  await panel.keyboard.press("Escape");
  await button("Fill on secondary.example.org").click();
  await account.getByText(/Username filled/).waitFor();
  assert.equal(await input.inputValue(), "alex2@example.org");
  await site.goto("https://child.secondary.example.org/sign-in");
  await button("This site (0)").waitFor();
  await site.goto("https://browserbase.com/sign-in");
  await button("Fill").waitFor();
  assert.equal(await account.locator("h2 bdi").innerText(), "browserbase.com");
  console.log("PASS one-time fill, separate site linking, duplicate protection and exact linked host");

  await site.goto("https://studio.example/login");
  await button("This site (2)").waitFor();
  const group = panel.getByRole("button", { name: /studio\.example.*2 logins/ });
  assert.deepEqual(await panel.getByRole("group", { name: "Filter credentials" }).locator("button").allTextContents(),
    ["This site (2)", "All sites (8)"]);
  assert.equal(await button("This site (2)").getAttribute("aria-pressed"), "true");
  assert.equal(await group.getAttribute("aria-expanded"), "true");
  assert.equal(await button("Fill").count(), 2);
  assert.equal(await button("Copy username").count(), 0);
  if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({path: resolve(process.env.PANEL_SCREENSHOTS, "grouped-current.png"), animations: "disabled"});
  await panel.locator("article").filter({ hasText: "alex7@example.org" }).getByRole("button", { name: "Fill", exact: true }).click();
  await panel.getByText(/Username filled/).waitFor();
  assert.equal(await input.inputValue(), "alex7@example.org");
  await site.goto("https://studio-alt.example/login");
  await button("Fill on studio-alt.example").waitFor();
  await button("All sites (8)").click();
  assert.equal(await button("Fill").count(), 0);
  assert.equal(await panel.getByText("alex7@example.org").count(), 0);
  await button("Account 2").click();
  await button("alex7@example.org").waitFor();
  assert.equal(await button("Fill on studio-alt.example").count(), 1);
  console.log("PASS grouped accounts keep independent Fill targets and hide unrelated usernames");

  // Reproduce an extension reload while the user is on step two. This
  // synthetic origin already has host access, like a toolbar-granted tab.
  await site.goto("https://api.github.com/sign-in");
  await button("Fill").waitFor();
  await site.evaluate(() => {
    document.body.innerHTML = '<input type="password">';
    window.stillOnPasswordStep = true;
  });
  const address = panel.url();
  const tabId = await panel.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  const restricted = await context.newPage();
  await restricted.goto("chrome://extensions/");
  await restricted.bringToFront();
  await button("Search all sites").waitFor();
  assert.equal(await button("Refresh page").count(), 0);
  assert.equal(await panel.getByText("Can’t connect to this tab").count(), 0);
  assert.equal(await button("Fill").count(), 0);
  // An internal page must never become the saved login address.
  const website = panel.locator("#URL");
  async function enterManualLogin() {
    await button("New login").click();
    await website.waitFor();
    assert.equal(await website.inputValue(), "");
    assert(await button("Add credential").isDisabled());
    await website.fill("https://manual.example");
    await panel.locator("#username").fill("manual-account");
    await panel.locator("#password-input").fill("synthetic-manual");
  }
  await enterManualLogin();
  await button("Cancel").click();
  await button("All sites (8)").waitFor();
  await enterManualLogin();
  await button("Add credential").click();
  await button("All sites (9)").waitFor();
  assert.equal(await button("Fill").count(), 0);
  assert.equal(await button("Refresh page").count(), 0);
  await expandLogin(panel, "manual.example");
  await panel.getByText("manual-account", { exact: true }).waitFor();
  await button("Edit login").click();
  assert.equal(await website.inputValue(), "https://manual.example");
  await button("Cancel").click();
  console.log("PASS D02 restricted tab left the website blank, cancelled cleanly and saved one manual login");
  await restricted.close();
  console.log("PASS chrome://extensions stays quiet with This site selected");

  const ungranted = await context.newPage();
  await ungranted.route("**/*", route => route.fulfill({ contentType: "text/html", body: '<input type="password">' }));
  await ungranted.goto("https://browserbase.com/sign-in");
  await panel.close();
  assert.deepEqual(await browser.send("Extensions.loadUnpacked", { path: dist }), loaded);
  const reopened = await context.newPage();
  await reopened.goto(address);
  const connected = () => reopened.evaluate(id => chrome.tabs.sendMessage(id,
    { type: "FROM_EXTENSION", action: "readOrigin" }, { frameId: 0 }).catch(() => null), tabId);
  assert(!await connected(), "Pre-reload document should lack the extension listener");
  await site.bringToFront();
  const fill = reopened.getByRole("button", { name: "Fill", exact: true });
  await fill.waitFor();
  assert.equal(await connected(), "https://api.github.com");
  assert(await site.evaluate(() => window.stillOnPasswordStep));
  assert.equal(await input.inputValue(), "");
  await fill.click();
  await reopened.getByText(/Login filled/).waitFor();
  assert.equal(await input.inputValue(), "synthetic4");
  console.log("PASS reconnected the existing password step after an extension reload without refreshing the site");

  await ungranted.bringToFront();
  const refresh = reopened.getByRole("button", { name: "Refresh page", exact: true });
  await reopened.getByRole("button", { name: "Search all sites" }).waitFor();
  assert.equal(await refresh.count(), 0);
  assert.equal(await fill.count(), 0);

  // Model Chrome making the HTTPS URL visible while script injection is
  // still withheld. The URL alone must never authorize a fill.
  await reopened.evaluate(() => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    window.restoreTabQuery = () => { chrome.tabs.query = query; };
    chrome.tabs.query = async options => {
      const tabs = await query(options);
      return tabs.map(tab => tab.url ? tab : { ...tab, url: "https://browserbase.com/sign-in" });
    };
  });
  await reopened.getByRole("button", { name: "Settings", exact: true }).click();
  await reopened.getByRole("button", { name: "Vault", exact: true }).click();
  await refresh.waitFor();
  assert.equal(await fill.count(), 0);
  await reopened.evaluate(() => {
    const reload = chrome.tabs.reload.bind(chrome.tabs);
    chrome.tabs.reload = () => {
      chrome.tabs.reload = reload;
      return Promise.reject(new Error("Tab unavailable"));
    };
  });
  await refresh.click();
  await reopened.getByText(/Couldn’t refresh this tab/).waitFor();
  await Promise.all([ungranted.waitForEvent("load"), refresh.click()]);
  assert.equal(await ungranted.evaluate(() => performance.getEntriesByType("navigation")[0].type), "reload");
  assert(await site.evaluate(() => window.stillOnPasswordStep));
  await fill.waitFor();
  assert.equal(await ungranted.locator("input").inputValue(), "");
  await ungranted.goto("https://secondary.example.org/login");
  const linked = reopened.getByRole("button", { name: "Fill on secondary.example.org" });
  await linked.waitFor();
  await expandLogin(reopened, "browserbase.com");
  await reopened.locator("article").filter({ hasText: "alex2@example.org" }).getByRole("button", { name: "Edit login" }).click();
  assert.equal(await reopened.locator("#URL").inputValue(), "https://browserbase.com/sign-in");
  await reopened.getByRole("heading", { name: "Additional websites" }).waitFor();
  await reopened.getByRole("button", { name: "Remove https://secondary.example.org" }).click();
  await reopened.getByRole("button", { name: "Update credential" }).click();
  await reopened.getByRole("button", { name: "This site (0)" }).waitFor();
  assert.equal(await linked.count(), 0);
  console.log("PASS linked-site persistence and removal without replacing the original website");
  console.log("PASS a tab without access stays unfilled and reconnects after page refresh");

  // A12: change the actual site access control in this disposable profile.
  await reopened.evaluate(() => window.restoreTabQuery());
  await ungranted.goto("https://browserbase.com/sign-in");
  await fill.waitFor();
  const access = await context.newPage();
  await access.goto("chrome://extensions/?id=" + new URL(address).host);
  const hosts = access.locator("select#hostAccess");
  await hosts.selectOption({ label: "On click" });
  await access.reload();
  await access.locator("select#hostAccess").waitFor();
  assert.equal(await hosts.inputValue(), "ON_CLICK");
  await ungranted.bringToFront();
  await reopened.getByRole("button", { name: "Search all sites" }).waitFor();
  assert.equal(await fill.count(), 0);
  assert.equal(await ungranted.locator("input").inputValue(), "");
  console.log("PASS A12 revoked site access prevents fill before reload");
  await ungranted.reload();
  await reopened.getByRole("button", { name: "Search all sites" }).waitFor();
  assert.equal(await fill.count(), 0);
  assert.equal(await ungranted.locator("input").inputValue(), "");
  console.log("PASS A12 revoked site access prevents fill after reloading a visible login form");
} finally {
  await context.close();
}
