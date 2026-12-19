import { observePanel } from "./passkey-rp.mjs";
import { checkDashboardLoad } from "./dashboard-load.mjs";
// Test only synthetic accounts in a disposable profile. No live RP or user vault.
import assert from "node:assert/strict";
import { createPublicKey, createHash, verify } from "node:crypto";
import { extensionProfile } from "./extension-profile.mjs";

const { ctx: context, extensionId } = await extensionProfile("", 9000);
const passphrase = "synthetic local passphrase";
const origin = "https://signin.example.test";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const bytes = value => Buffer.from(value, "base64url");
const errors = [];
context.on("weberror", error => errors.push(error.error().message));
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const url = "chrome-extension://" + extensionId + "/side_panel/index.html";
  await worker.evaluate(() => chrome.storage.local.set({step:"3"}));
  const panel = context.pages()[0];
  await panel.goto(url);
  await panel.getByRole("checkbox").check();
  await panel.locator("[name=password]").fill(passphrase);
  await panel.locator("[name=confirm]").fill(passphrase);
  await button(panel, "Encrypt local vault").click();
  await button(panel, "Settings").click();
  await button(panel, "Passkeys").click();
  const toggle = page => page.getByRole("switch", { name: "Show passkey requests when the panel is closed" });
  await panel.getByText("Panel + popup", { exact: true }).waitFor();
  assert.equal(await toggle(panel).isChecked(), true);
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get("passkeyPopup")), {});
  await observePanel(panel, origin);
  const site = await context.newPage();
  await site.route("**/*", route => route.fulfill({contentType:"text/html",body:'<button>Continue</button>'}));
  await site.addInitScript(() => {
    const nativeGet = navigator.credentials.get.bind(navigator.credentials);
    window.before = navigator.credentials.get = async options => {
      if (window.useAuthenticator) return nativeGet(options);
      throw new DOMException("Browser", "NativeFallback");
    };
  });
  const connected = () => site.waitForFunction(() => navigator.credentials.get !== window.before);
  await site.goto(origin);
  await site.bringToFront();
  await connected();
  const trigger = async (kind = "get", click = true) => {
    if (click) await button(site, "Continue").click();
    await site.evaluate(kind => {
      window.abort = new AbortController();
      const challenge = new Uint8Array(32).fill(7);
      const publicKey = kind === "create" ? {
        challenge, authenticatorSelection: { residentKey: "required" }, rp: { name:"Example", id:"example.test" }, pubKeyCredParams:[{type:"public-key",alg:-7}],
        user:{ id:new Uint8Array([1,2]), name:"alice", displayName:"Alice" },
      } : { challenge, rpId:"example.test", userVerification:"required" };
      window.result = navigator.credentials[kind]({ publicKey, signal:window.abort.signal })
        .then(credential => credential.toJSON(), error => error.name);
    }, kind);
  };
  const result = () => site.evaluate(() => Promise.race([
    window.result, new Promise((_, reject) => setTimeout(() => reject(new Error("No response")), 9000)),
  ]));
  await panel.waitForFunction(() => window.panelReady);
  await trigger();
  await panel.getByRole("alertdialog").waitFor();
  assert.equal(context.pages().length, 2);
  const overlap = await site.evaluate(async () => {
    const publicKey = { challenge: new Uint8Array(32).fill(8), rpId: "example.test" };
    return navigator.credentials.get({ publicKey }).then(() => "unexpected", error => error.name);
  });
  assert.equal(overlap, "NotAllowedError");
  assert.equal(await panel.getByRole("alertdialog").count(), 1);
  assert.equal(context.pages().length, 2);
  console.log("PASS overlapping passkey request refused without replacing the first prompt");
  await button(panel,"Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await site.evaluate(() => {
    window.result = navigator.credentials.get({
      publicKey: { challenge: new Uint8Array(32), rpId: "example.test", timeout: 3000 },
    }).then(() => "unexpected", error => error.name);
  });
  await panel.getByRole("alertdialog").waitFor();
  assert.equal(await result(), "NotAllowedError");
  await panel.getByRole("alertdialog").waitFor({ state: "hidden" });
  console.log("PASS E11 site timeout dismissed the panel request");
  await site.evaluate(() => { window.panelHandler = navigator.credentials.get; });
  await button(panel, "Lock vault").click();
  await panel.getByText("Unlock Keyvault", { exact: true }).waitFor();
  await site.waitForFunction(() => navigator.credentials.get !== window.panelHandler);
  await connected();
  const whileLocked = await prompt();
  assert.equal(await whileLocked.getByRole("alertdialog").count(), 0);
  await button(whileLocked, "Deny").click();
  assert.equal(await result(), "NotAllowedError");
  await panel.getByText("Unlock Keyvault", { exact: true }).waitFor();
  await panel.close();
  await site.bringToFront();
  console.log("PASS E10 locked panel uses a separate unlock prompt without disclosing accounts");
  await trigger("get", false);
  assert.equal(await result(), "NativeFallback");
  console.log("PASS panel takes priority and no interaction uses browser fallback");

  async function prompt(kind = "get", remembered = false) {
    await site.bringToFront();
    // Respect the extension's prompt throttle.
    await site.waitForTimeout(850);
    const opened = context.waitForEvent("page");
    await trigger(kind);
    const win = await opened;
    await win.waitForURL(url + "#passkey-approval");
    if (remembered) await win.getByRole("alertdialog").waitFor();
    else await win.getByText(/Passkey request from/).waitFor();
    return win;
  }
  async function unlock(win) {
    await win.locator("[name=password]").fill(passphrase);
    await button(win, "Unlock").click();
    await win.getByRole("alertdialog").waitFor();
    assert.equal(await win.locator("#passkey-passphrase").count(), 0);
  }
  const bypass = await site.evaluate(async () => {
    const publicKey = { challenge: new Uint8Array(32), rpId: "example.test" };
    const controller = new AbortController();
    controller.abort();
    return Promise.all([
      { publicKey, signal: controller.signal },
      { publicKey, mediation: "conditional" },
      { publicKey, mediation: "silent" },
      { publicKey: { ...publicKey, extensions: { prf: {} } } },
    ].map(options => navigator.credentials.get(options).then(() => "unexpected", error => error.name)));
  });
  assert.deepEqual(bypass, ["AbortError", "NativeFallback", "NativeFallback", "NativeFallback"]);
  assert.equal(context.pages().length, 1);
  console.log("PASS E10 pre-abort and native handling of passive and unsupported requests");
  const creation = await prompt("create");
  await creation.locator("[name=password]").fill("wrong");
  await button(creation,"Unlock").click();
  await creation.getByRole("alert").waitFor();
  await unlock(creation);
  await checkDashboardLoad(creation, false);
  await button(creation,"Save passkey").click();
  const created = await result();
  assert.equal(created.type,"public-key");
  const sign = await prompt();
  await unlock(sign);
  await button(sign,"Sign in").click();
  const assertion = await result();
  assert.equal(assertion.id, created.id);
  function verifyAssertion(registration, response) {
    const { clientDataJSON, authenticatorData, signature } = response;
    const client = JSON.parse(bytes(clientDataJSON));
    assert.equal(client.origin, origin);
    assert.equal(client.type, "webauthn.get");
    assert.deepEqual(bytes(client.challenge), Buffer.alloc(32, 7));
    assert.equal(bytes(authenticatorData)[32] & 5, 5);
    assert(verify("sha256", Buffer.concat([bytes(authenticatorData), createHash("sha256").update(bytes(clientDataJSON)).digest()]),
      createPublicKey({key:bytes(registration.response.publicKey),format:"der",type:"spki"}), bytes(signature)));
  }
  verifyAssertion(created, assertion.response);
  console.log("PASS registered and signed with fresh verification while the panel stayed closed");
  const denied = await prompt();
  await button(denied,"Deny").click();
  assert.equal(await result(),"NotAllowedError");
  const fallback = await prompt();
  await button(fallback,"Use browser instead").click();
  assert.equal(await result(),"NativeFallback");
  // Hand both operations to the browser with a disposable platform authenticator.
  const protocol = await context.newCDPSession(site);
  await protocol.send("WebAuthn.enable");
  const { authenticatorId } = await protocol.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await site.evaluate(() => { window.useAuthenticator = true; });
  const nativeCreate = await prompt("create");
  await button(nativeCreate, "Use browser instead").click();
  const native = await result();
  assert.equal(native.type, "public-key");
  assert.notEqual(native.id, created.id);
  const nativeSign = await prompt();
  await button(nativeSign, "Use browser instead").click();
  const browserAssertion = await result();
  assert.equal(browserAssertion.id, native.id);
  verifyAssertion(native, browserAssertion.response);
  await protocol.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  await protocol.detach();
  await site.evaluate(() => { window.useAuthenticator = false; });
  console.log("PASS E10 browser fallback registered and used a distinct virtual platform passkey");
  const closed = await prompt();
  await closed.close();
  assert.equal(await result(),"NotAllowedError");
  const aborted = await prompt();
  const gone = aborted.waitForEvent("close");
  await site.evaluate(() => window.abort.abort());
  assert.equal(await result(),"AbortError");
  await gone;
  const navigated = await prompt();
  await Promise.all([navigated.waitForEvent("close"), site.reload()]);
  await connected();
  console.log("PASS denial, native fallback, close, abort and same-origin navigation");
  // A second normal window can keep its own tab active while the original
  // request is awaiting approval. A new gesture must not replace the prompt.
  const secondPage = context.waitForEvent("page");
  await worker.evaluate(() => chrome.windows.create({ url: "about:blank", type: "normal" }));
  const second = await secondPage;
  await second.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<button>Continue</button>" }));
  await second.addInitScript(() => {
    window.before = navigator.credentials.get = async () => { throw new DOMException("Browser", "NativeFallback"); };
  });
  await second.goto("https://other.example.test");
  await second.waitForFunction(() => navigator.credentials.get !== window.before);
  const firstPrompt = await prompt();
  await second.bringToFront();
  await second.waitForTimeout(850);
  await button(second, "Continue").click();
  const concurrent = await second.evaluate(() => Promise.race([
    navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32).fill(9), rpId: "example.test" } })
      .then(() => "unexpected", error => error.name),
    new Promise(resolve => setTimeout(() => resolve("timed out"), 5000)),
  ]));
  assert.equal(concurrent, "NotAllowedError");
  await firstPrompt.getByText(origin, { exact: true }).waitFor();
  await unlock(firstPrompt);
  await button(firstPrompt, "Sign in").click();
  const first = await result();
  assert.equal(first.id, created.id);
  verifyAssertion(created, first.response);
  await second.close();
  console.log("PASS E11 concurrent window refused while the original tab received its own assertion");
  const switched = await prompt();
  const switchedClosed = switched.waitForEvent("close");
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, windowType: "normal" });
    await chrome.tabs.create({ windowId: tab.windowId, active: true, url: "about:blank" });
  });
  await switchedClosed;
  assert.equal(await result(), "NotAllowedError");
  const locked = await prompt();
  await unlock(locked);
  await Promise.all([locked.waitForEvent("close"), locked.evaluate(() => {
    window.dispatchEvent(new Event("keyvault-lock"));
  })]);
  assert.equal(await result(), "NotAllowedError");
  const disabled = await prompt();
  await Promise.all([disabled.waitForEvent("close"),
    worker.evaluate(() => chrome.storage.local.set({ passkeyMode: JSON.stringify("disabled") }))]);
  assert.equal(await result(), "NotAllowedError");
  await site.waitForFunction(() => navigator.credentials.get === window.before);
  await site.bringToFront();
  await trigger();
  assert.equal(await result(), "NativeFallback");
  console.log("PASS original tab change, manual lock, disabled mode and browser handoff");
  const settings = await context.newPage();
  await settings.goto(url);
  await settings.locator("[name=password]").fill(passphrase);
  await button(settings, "Unlock").click();
  await button(settings, "Settings").click();
  await button(settings, "Change protection").click();
  await settings.getByLabel("Ask for passphrase").selectOption("hour");
  await settings.locator("[name=password]").fill(passphrase);
  await button(settings, "Save protection").click();
  await button(settings, "Change protection").waitFor();
  await settings.close();
  await worker.evaluate(() => chrome.storage.local.set({ passkeyMode: JSON.stringify("automatic") }));
  await connected();
  const remembered = await prompt("get", true);
  await remembered.locator("#passkey-passphrase").fill(passphrase);
  await button(remembered, "Sign in").click();
  assert.equal((await result()).id, created.id);
  console.log("PASS remembered access still requires fresh verification for required requests");
  // Change the real grant while the original site stays loaded and active.
  const access = await context.newPage();
  await access.goto("chrome://extensions/?id=" + extensionId);
  const hosts = access.locator("select#hostAccess");
  const previous = await hosts.inputValue();
  const revoked = await prompt("get", true);
  await revoked.locator("#passkey-passphrase").fill(passphrase);
  await hosts.selectOption({ label: "On click" });
  assert.equal(await hosts.inputValue(), "ON_CLICK");
  await button(revoked, "Sign in").click();
  assert(await result() === "NotAllowedError", "Approval must recheck the current site grant");
  await site.bringToFront();
  await site.waitForTimeout(850);
  await trigger();
  assert.equal(await result(), "NotAllowedError", "A retained listener must not open a second popup");
  await hosts.selectOption(previous);
  await access.close();
  console.log("PASS E11 revoking access before approval and before a new request on a retained tab");

  const preferences = await context.newPage();
  await preferences.goto(url);
  await button(preferences, "Settings").click();
  await button(preferences, "Passkeys").click();
  await toggle(preferences).click();
  await preferences.getByText("Panel only", { exact: true }).waitFor();
  await preferences.reload();
  await button(preferences, "Settings").click();
  await button(preferences, "Passkeys").click();
  await preferences.getByText("Panel only", { exact: true }).waitFor();
  assert.equal(await toggle(preferences).isChecked(), false);
  await preferences.close();
  await site.bringToFront();
  await site.reload();
  await trigger();
  assert.equal(await result(), "NativeFallback");
  console.log("PASS explicit opt-out persists after reopening and leaves passkeys to the browser");
  assert.deepEqual(errors, []);
} finally { await context.close(); }
