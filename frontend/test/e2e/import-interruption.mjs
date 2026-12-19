import assert from "node:assert/strict";

// Pause after the import has compared revisions and sealed the new queue,
// before the extension hands it to storage. Drain that same queue on resume.
export async function leaveDuringImport(panel, confirm) {
  const queue = () => panel.evaluate(() => chrome.storage.local.get("pendingCreds"));
  const before = await queue();
  await panel.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => {
      const box = await encrypt(...args);
      if (new TextDecoder().decode(args[0].additionalData) === "keyvault/local/v1/pendingCreds") {
        crypto.subtle.encrypt = encrypt;
        await new Promise(resolve => { window.resumeImport = resolve; });
      }
      return box;
    };
  });
  await confirm();
  await panel.waitForFunction(() => !!window.resumeImport);
  await panel.getByRole("button", { name: "Vault", exact: true }).click();
  await panel.getByRole("button", { name: "New login", exact: true }).waitFor();
  await panel.evaluate(async () => {
    window.resumeImport();
    delete window.resumeImport;
    await navigator.locks.request("keyvault:storage:local:pendingCreds", () => {});
  });
  assert(JSON.stringify(await queue()) === JSON.stringify(before), "Import wrote to the queue after navigation");
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByRole("button", { name: "Import and export", exact: true }).click();
}
