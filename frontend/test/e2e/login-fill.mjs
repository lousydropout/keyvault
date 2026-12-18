// Exercise the packaged extension against offline, synthetic sign-in forms.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true,
  args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
context.setDefaultTimeout(10000);
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(() => {
    const urls = ["Apple", "apple.com", "https://browserbase.com/sign-in", "https://other.apple.com",
      "https://a.example", "https://b.example", "https://c.example", "https://d.example"];
    return chrome.storage.local.set({ step: "3", pendingCreds: JSON.stringify(urls.map((url, id) => ({
      id: id + 1, type: 0, timestamp: 1000, url, username: "alex" + id + "@example.org",
      password: "synthetic" + id, description: "", version: 1, isDeleted: false,
    }))) });
  });
  const panel = context.pages()[0];
  await panel.setViewportSize({ width: 320, height: 680 });
  await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
  const button = name => panel.getByRole("button", { name, exact: true });
  await button("No passphrase").click();
  await panel.getByRole("checkbox").check();
  await button("Continue without passphrase").click();
  await button("All (8)").click();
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
      (route.request().url().includes("account.apple.com")
        ? '<input type="text" placeholder="Email or Phone Number">'
        : '<label>Email<input type="email"></label>') + '<button>Continue</button></form>',
  }));
  await site.goto("https://browserbase.com/sign-in");
  await site.bringToFront();
  const first = panel.locator("article").first();
  const input = site.locator("input");
  await button("Fill").waitFor();
  assert.equal(await first.locator("h2").innerText(), "browserbase.com");
  assert.equal(await input.inputValue(), "");
  await button("Fill").click();
  await panel.getByText(/Username filled/).waitFor();
  assert.equal(await input.inputValue(), "alex2@example.org");
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false]);
  assert(!await site.evaluate(() => window.didSubmit));
  await site.evaluate(() => { document.querySelector("form").innerHTML = '<input type="password">'; });
  assert.equal(await input.inputValue(), "");
  await button("Fill").click();
  await panel.getByText(/Login filled/).waitFor();
  assert.equal(await input.inputValue(), "synthetic2");
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true]);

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
  }
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true]);
  await panel.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await site.goto("https://account.apple.com/sign-in");
  const fillApple = button("Fill on account.apple.com");
  await fillApple.waitFor();
  assert.equal(await first.locator("h2").innerText(), "apple.com");
  assert.equal(await panel.evaluate(() => scrollY), 0);
  await button("This site (1)").click();
  assert.equal(await input.inputValue(), "");
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.PANEL_SCREENSHOTS) await panel.screenshot({path: resolve(process.env.PANEL_SCREENSHOTS, "fill-card.png"), fullPage: true});
  await fillApple.click();
  await panel.getByText(/Username filled/).waitFor();
  assert.equal(await input.inputValue(), "alex1@example.org");
  assert.equal(await first.locator("h2").innerText(), "apple.com");
  await site.evaluate(() => { document.querySelector("form").innerHTML = '<input type="password">'; });
  await fillApple.click();
  await panel.getByText(/Login filled/).waitFor();
  assert.equal(await input.inputValue(), "synthetic1");
  await site.goto("https://account.apple.com.fake.test/");
  await fillApple.waitFor({ state: "hidden" });
  await button("This site (0)").waitFor();
  assert.equal(await input.inputValue(), "");
  assert.deepEqual(await panel.evaluate(() => window.passwordSent), [false, true, false, true]);
  console.log("PASS ranked logins, email-first fill, password isolation, one-click domain fill and navigation");
} finally {
  await context.close();
}
