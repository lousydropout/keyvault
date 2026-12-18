import assert from "node:assert/strict";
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
    await panel.getByText("Site icon", { exact: true }).click();
    await click("Remove icon");
    await image.waitFor({ state: "hidden" });
    await panel.locator("article h2").getByText("D", { exact: true }).waitFor();
  }
  await notes(p);
  await panel.getByLabel("Search note titles").fill("locations");
  await panel.getByText(title, { exact: true }).click();
  assert.equal(await panel.getByRole("textbox", { name: "Note", exact: true }).inputValue(), text);
  if (remove) {
    await click("Delete note");
    await click("Confirm delete");
    await p.visible("No notes yet");
  }
  await click("Vault");
  console.log("PASS restored edited note and normalized site icon" + (remove ? ", deletion and initial fallback" : ""));
}
