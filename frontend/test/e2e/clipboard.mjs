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
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium", executablePath: process.env.KEYVAULT_BROWSER, headless: false,
    args: ["--ozone-platform=x11", "--disable-extensions-except=" + dist, "--load-extension=" + dist,
      "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking"],
  });
  try {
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
  } finally {
    await ctx.close();
  }
}
