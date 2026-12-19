import assert from "node:assert/strict";
import { join } from "node:path";
import { cloudFixture } from "./cloud-fixture.mjs";
import { expandLogin } from "./login-card.mjs";

const origin = "https://objects.example.test";
export async function s3Profiles(fresh, keyFile, temp, otp, errors) {
  const source = await fresh();
  const { click, panel, visible } = source;
  const { state, access, mount } = await cloudFixture(panel.context(), panel, errors);
  await click("Use S3");
  await source.download(keyFile);
  await access("S3");
  await click("Create S3 vault");
  await click("New login");
  await panel.locator("#URL").fill("https://demo.test");
  await panel.locator("#username").fill("demo-login");
  await panel.locator("#password-input").fill("synthetic-password");
  await panel.getByLabel("Authenticator", { exact: true }).fill(otp);
  await click("Add credential");
  await click("Sync");
  await visible("Verified on S3");
  await click("Restore on another device");
  const receipt = join(temp, "original.json");
  const download = panel.waitForEvent("download");
  await click("Download checkpoint");
  await (await download).saveAs(receipt);
  assert.equal(state.manifests, 2);
  async function restore(directory) {
    const p = await fresh(directory);
    await mount(p.panel.context(), p.panel);
    await p.click("Use S3");
    await p.click("Restore");
    await p.panel.getByLabel("Vault backup", { exact: true }).setInputFiles(keyFile);
    await p.panel.getByLabel("Signed checkpoint (optional)").setInputFiles(receipt);
    await access("S3", false, p.panel);
    await p.click("Restore from S3");
    await p.visible("Credentials");
    return p;
  }
  return { source, restore, state, mount };
}

// Hold A's conditional manifest write. B publishes a different item using
// the same base. A must reload B's change and append its own exactly once.
export async function simultaneous({ source: a, restore, state }) {
  const b = await restore();
  const release = Promise.withResolvers();
  const manifest = origin + "/**/manifest.enc";
  await a.panel.route(manifest, async route => {
    if (route.request().method() === "PUT") {
      await release.promise;
    }
    await route.fallback();
  });
  try {
    await a.click("Vault");
    await expandLogin(a.panel, "demo.test");
    await a.click("Edit login");
    await a.panel.locator("#username").fill("first-edited");
    const pending = a.panel.waitForRequest(request =>
      request.method() === "PUT" && request.url().endsWith("/manifest.enc"));
    await a.click("Update credential");
    await a.click("Sync");
    await pending;
    assert(await a.button("Sync now").isDisabled());
    await b.click("New login");
    await b.panel.locator("#URL").fill("https://alternate.test");
    await b.panel.locator("#username").fill("second-edited");
    await b.panel.locator("#password-input").fill("second-synthetic");
    await b.click("Add credential");
    await b.click("Sync");
    await b.visible("Verified on S3");
    assert.equal(state.manifests, 3);
  } finally {
    release.resolve();
  }
  await a.visible("Sync paused");
  await a.panel.getByText(/Storage changed during sync/).waitFor();
  await a.panel.unroute(manifest);
  assert.equal(state.manifests, 3);
  state.dropReply = origin + "/bucket/vault";
  await a.click("Sync now");
  await a.panel.getByText(/Could not reach storage/).waitFor();
  assert.equal(state.manifests, 4);
  for (const p of [a, b]) {
    await p.click("Sync now");
    await p.visible("Verified on S3");
  }
  for (const p of [a, b, await restore()]) {
    await p.click("Vault");
    await expandLogin(p.panel, "demo.test");
    await p.visible("first-edited");
    await expandLogin(p.panel, "alternate.test");
    await p.visible("second-edited");
    await p.button("All sites (2)").waitFor();
  }
  assert.equal(state.manifests, 4);
  console.log("PASS B08 B09 S3 stale write, lost retry reply and convergence on three profiles");
}
