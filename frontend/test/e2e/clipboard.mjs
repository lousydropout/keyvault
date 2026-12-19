// Linux-only. Always launch an isolated X server so these checks cannot touch
// the user's clipboard. Requires xvfb-run, xauth, xclip and dbus-run-session.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { expandLogin } from "./login-card.mjs";

if (!process.argv.includes("--isolated")) {
  const env = { ...process.env };
  for (const key of ["DISPLAY", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "XAUTHORITY"]) delete env[key];
  execFileSync("xvfb-run", ["-a", "dbus-run-session", "--", process.execPath, process.argv[1], "--isolated"],
    { stdio: "inherit", env });
} else {
  assert.match(process.env.XAUTHORITY ?? "", /\/xvfb-run\.[^/]+\/Xauthority$/);
  const dist = resolve(process.env.KEYVAULT_DIST || "browser-extension/dist");
  const cdp = process.env.KEYVAULT_LOAD_CDP === "1";
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium", executablePath: process.env.KEYVAULT_BROWSER, headless: false,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--ozone-platform=x11", ...(cdp ? ["--enable-unsafe-extension-debugging"] :
      ["--disable-extensions-except=" + dist, "--load-extension=" + dist]),
      "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking"],
  });
  try {
    if (cdp) await (await ctx.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: dist });
    ctx.setDefaultTimeout(10000);
    const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
    const username = "test@clipboard.example", password = "fictional local clipboard password";
    await worker.evaluate(({ username, password }) => chrome.storage.local.set({
      step: "3", pendingCreds: JSON.stringify([{ id: 1, type: 0, timestamp: 1000, url: "https://clipboard.example",
        username, password, description: "", version: 1, isDeleted: false }]),
    }), { username, password });
    const panel = ctx.pages()[0];
    await panel.goto("chrome-extension://" + new URL(worker.url()).host + "/side_panel/index.html");
    await panel.bringToFront();
    const click = name => panel.getByRole("button", { name, exact: true }).click();
    const clipboard = () => execFileSync("xclip", ["-selection", "clipboard", "-o"], {
      encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"],
    });
    async function verifyCopy(label, expected) {
      await click(label);
      for (let attempt = 0; attempt < 40; attempt++) {
        await delay(50);
        if (clipboard() === expected) return;
      }
      assert.fail(label + " did not copy the selected field");
    }
    await panel.evaluate(() => navigator.clipboard.writeText("initial"));
    await click("Show recovery code");
    const code = await panel.locator("section code").innerText();
    assert(code.length > 0);
    await click("Hide recovery code");
    assert(clipboard() === "initial");
    await verifyCopy("Copy recovery code", code);
    await panel.getByRole("checkbox").check();
    for (const name of ["password", "confirm"]) await panel.locator("[name=" + name + "]").fill("synthetic local passphrase");
    await click("Encrypt local vault");
    await expandLogin(panel);
    assert(clipboard() === code);
    await verifyCopy("Copy username", username);
    async function interruptRead(control, action) {
      // Hold only the synthetic login read. Keep the real clipboard and session checks.
      await panel.evaluate(() => {
        const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
        crypto.subtle.decrypt = async (params, key, data) => {
          if (new TextDecoder().decode(params.additionalData).includes("/panel/login/")) {
            delete crypto.subtle.decrypt;
            const result = await decrypt(params, key, data);
            await new Promise(resolve => { window.resumeRead = resolve; });
            return result;
          }
          return decrypt(params, key, data);
        };
      });
      await click(control);
      await panel.waitForFunction(() => typeof window.resumeRead === "function");
      await click(action);
      await panel.getByRole("button", { name: control, exact: true }).waitFor({ state: "detached" });
      await panel.evaluate(async () => {
        window.resumeRead();
        delete window.resumeRead;
        // Drain the promise chain before inspecting the system clipboard.
        await new Promise(resolve => setTimeout(resolve, 0));
      });
    }
    for (const action of ["Settings", "Lock vault"]) {
      await interruptRead("Copy password", action);
      assert(clipboard() === username, "Interrupted copy changed the clipboard");
      if (action === "Settings") await click("Vault");
      else {
        await panel.locator("[name=password]").fill("synthetic local passphrase");
        await click("Unlock");
      }
      await expandLogin(panel);
    }
    console.log("PASS navigation and lock both cancelled a pending password copy");
    await verifyCopy("Copy password", password);
    await click("New login");
    const field = panel.locator("#password-input");
    const initial = await field.inputValue();
    await click("Generate");
    const generated = await field.inputValue();
    assert(generated.length > 0 && generated !== initial);
    assert.equal(await field.getAttribute("type"), "password");
    assert(clipboard() === password);
    await verifyCopy("Copy password", generated);
    await click("Generate");
    assert(await field.inputValue() !== generated);
    assert(clipboard() === generated);
    await click("Lock vault");
    await panel.getByRole("button", { name: "Unlock", exact: true }).waitFor();
    assert.equal(await panel.getByRole("button", { name: "Copy password" }).count(), 0);
    console.log("PASS A03 D03 real X11 clipboard, recovery code, username and saved and generated passwords, locked controls removed");
    console.log("Clipboard retains the last copy after lock:", clipboard() === generated);
    await panel.locator("[name=password]").fill("synthetic local passphrase");
    await click("Unlock");
    await click("Vault");
    await panel.getByRole("button", { name: "New login" }).waitFor();
    const site = await ctx.newPage();
    await site.route("**/*", route => route.fulfill({ contentType: "text/html", body: '<input type="password">' }));
    await site.goto("https://clipboard.example/sign-in");
    await site.bringToFront();
    await panel.evaluate(() => {
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      window.fills = 0;
      chrome.tabs.sendMessage = (...args) => {
        if (args[1].action === "fillCredentials") window.fills++;
        return send(...args);
      };
    });
    for (const action of ["Settings", "Lock vault"]) {
      await interruptRead("Fill", action);
      if (action === "Settings") await click("Vault");
      else {
        await panel.locator("[name=password]").fill("synthetic local passphrase");
        await click("Unlock");
      }
      await panel.getByRole("button", { name: "Fill", exact: true }).waitFor();
      assert.equal(await panel.evaluate(() => window.fills), 0);
      assert.equal(await site.locator("input").inputValue(), "");
    }
    await click("Fill");
    await panel.getByText(/Login filled/).waitFor();
    assert(await site.locator("input").inputValue() === password);
    assert.equal(await panel.evaluate(() => window.fills), 1);
    console.log("PASS interrupted Fill sent nothing and explicit retry filled exactly once");
  } finally {
    await ctx.close();
  }
}
