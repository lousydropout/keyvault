// Synthetic profiles only. No OS clipboard, provider login or real keys.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const pgp = createRequire(resolve("browser-extension/package.json"))("openpgp");

async function menu(profile, action) {
  await profile.click("Tools");
  await profile.panel.getByRole("menuitem", { name: action, exact: true }).click();
}

export async function identity(p, alias) {
  await menu(p, "Message keys");
  await p.panel.getByLabel("Public alias").fill(alias);
  await p.click("Generate keypair");
  // Capture the explicit copy action without replacing the user's clipboard.
  await p.panel.evaluate(() => {
    const original = navigator.clipboard.writeText;
    window.publicKeyCopies = [];
    navigator.clipboard.writeText = async value => { window.publicKeyCopies.push(value); };
    window.restoreCopy = () => {
      navigator.clipboard.writeText = original;
      delete window.publicKeyCopies;
      delete window.restoreCopy;
    };
  });
  await p.panel.getByText("View public key").click();
  const key = await p.panel.locator("pre").textContent();
  assert.match(key, /^-----BEGIN PGP PUBLIC KEY BLOCK-----/);
  try {
    assert.equal(await p.panel.evaluate(() => window.publicKeyCopies.length), 0);
    await p.click("Copy public key");
    await p.panel.waitForFunction(() => window.publicKeyCopies.length > 0);
    assert(await p.panel.evaluate(expected =>
      window.publicKeyCopies.length === 1 && window.publicKeyCopies[0] === expected, key),
      "Copy must write only the displayed public key");
  } finally {
    await p.panel.evaluate(() => window.restoreCopy());
  }
  console.log("PASS H01 explicit copy wrote exactly the displayed public key to an isolated clipboard");
  await p.click("Open contacts");
  return key;
}

async function verify(p) {
  await p.click("Verify fingerprint");
  assert(await p.button("Trust this key").isDisabled());
  await p.panel.getByRole("checkbox", { name: /compared the full fingerprint/ }).check();
  await p.click("Trust this key");
  await p.visible("Verified");
}

export async function addContact(p, name, publicKey) {
  await p.click("Add contact");
  await p.panel.getByLabel("Contact name").fill(name);
  await p.panel.getByLabel("Public key", { exact: true }).fill(publicKey);
  await p.click("Review key");
  await p.click("Save contact");
  await p.visible("Unverified");
  assert.equal(await p.button("Sign and encrypt").count(), 0);
  await verify(p);
  assert(await p.panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

export async function send(p, text) {
  await p.panel.getByLabel("Private message").fill(text);
  await p.click("Sign and encrypt");
  const output = await p.panel.locator("pre").textContent();
  assert.match(output, /^-----BEGIN PGP MESSAGE-----/);
  assert(!output.includes(text));
  return output;
}

export async function receive(p, ciphertext, text, trusted = true) {
  if (trusted) await p.click("Decrypt");
  await p.panel.getByLabel("Encrypted message", { exact: true }).fill(ciphertext);
  await p.click("Decrypt and check signature");
  await p.visible(trusted ? "Verified message" : "Signature matches this key");
  assert.equal(await p.panel.locator("pre").textContent(), text);
  if (!trusted) await p.panel.getByText(/Sender identity is not trusted/).waitFor();
}

async function openContact(p, name) {
  await menu(p, "Contacts");
  await p.panel.getByLabel("Search contacts").fill(name.slice(0, 6));
  await p.panel.getByText(name, { exact: true }).click();
}

export async function removeTrust(p) {
  await p.click("Remove trust");
  await p.click("Confirm removal of trust");
  await p.visible("Untrusted");
  assert.equal(await p.button("Sign and encrypt").count(), 0);
  assert.equal(await p.button("Encrypt").count(), 0);
}

export async function githubContacts({ a, restore, backup, stored, sync }) {
  const alias = "Alice-test-sender";
  const name = "Private-contact-847";
  const text = "Private text 32975";
  const bob = await pgp.generateKey({ type: "ecc", curve: "curve25519Legacy", userIDs: [{ name: "Bob-private-test" }], format: "object" });
  const alice = await pgp.readKey({ armoredKey: await identity(a, alias) });
  await sync(a);
  await a.click("Add contact");
  await a.panel.getByLabel("Contact name").fill(name);
  const file = a.panel.getByLabel("Or choose an armored key file");
  const upload = text => file.setInputFiles({ name: "contact.asc", mimeType: "text/plain", buffer: Buffer.from(text) });
  await upload("invalid contact");
  await a.click("Review key");
  await a.panel.getByText(/Use one valid, unexpired OpenPGP public key/).waitFor();
  assert.equal(await a.button("Save contact").count(), 0);
  await upload(bob.publicKey.armor());
  await a.panel.getByText(/Use one valid, unexpired OpenPGP public key/).waitFor({state: "hidden"});
  await a.click("Review key");
  await a.button("Save contact").waitFor();
  await a.click("All contacts");
  await a.visible("Your private address book");
  assert.equal(await a.panel.getByText(name, {exact: true}).count(), 0);
  console.log("PASS invalid contact file rejected and valid preview cancelled without saving");
  await addContact(a, name, bob.publicKey.armor());
  await sync(a);
  const sent = await send(a, text);
  const opened = await pgp.decrypt({
    message: await pgp.readMessage({ armoredMessage: sent }), verificationKeys: alice,
    decryptionKeys: bob.privateKey, expectSigned: true,
  });
  await opened.signatures[0].verified;
  assert.equal(opened.data, text);
  const reply = await pgp.encrypt({ message: await pgp.createMessage({ text }), encryptionKeys: alice, signingKeys: bob.privateKey });
  await receive(a, reply, text);
  const replacement = await pgp.encrypt({
    message: await pgp.createMessage({ text: "second synthetic message" }),
    encryptionKeys: alice, signingKeys: bob.privateKey,
  });
  await pageDetection(a, name, reply, text, replacement);
  const b = await restore(backup);
  await openContact(b, name);
  await b.visible("Verified");
  await receive(b, reply, text);
  await removeTrust(b);
  await sync(b);
  await receive(b, reply, text, false);
  await a.click("Sync");
  await a.click("Sync now");
  await openContact(a, name);
  await a.visible("Untrusted");
  assert.equal(await a.button("Encrypt").count(), 0);
  await verify(a);
  await sync(a);
  await a.click("Delete contact");
  await a.click("Confirm delete");
  await a.visible("Your private address book");
  await sync(a);
  const c = await restore(backup);
  await menu(c, "Contacts");
  await c.visible("Your private address book");
  const data = stored() + JSON.stringify(await a.worker.evaluate(() => chrome.storage.local.get(null)));
  for (const marker of [alias, name, text, "Bob-private-test", bob.publicKey.getFingerprint(), "BEGIN PGP", reply])
    assert(!data.includes(marker));
  console.log("PASS encrypted GitHub contact sync, signed exchange, restore, withdrawal of trust, historical signature checks, re-verification and deletion");
}

async function pageDetection(p, name, reply, text, replacement) {
  const { panel, click, button, visible } = p;
  const site = await panel.context().newPage();
  const origin = "https://mail.example.test";
  await site.route("**/*", route => route.fulfill({ contentType: "text/html", body:
    "<pre></pre><div hidden></div><textarea></textarea><div contenteditable></div><blockquote></blockquote><iframe></iframe>" }));
  await site.goto(origin);
  await site.bringToFront();
  await site.evaluate(armor => {
    for (const el of document.body.children) el.textContent = armor;
    document.querySelector("iframe").contentDocument.body.textContent = armor;
    window.seen = [];
    window.addEventListener("message", e => window.seen.push(e.data));
  }, reply);
  await menu(p, "Page messages");
  await visible(origin);
  assert.equal(await button("Decrypt and verify").count(), 0);
  await click("Detect messages on this site");
  await visible("1 encrypted message");
  await click("Vault");
  await panel.getByRole("button", { name: /1 encrypted message.*Review/ }).click();
  const select = panel.getByLabel("Expected sender");
  const sender = select.locator("option").filter({ hasText: name });
  const choose = async () => select.selectOption(await sender.getAttribute("value"));
  await choose();
  await click("Decrypt and verify");
  await visible("Verified message from " + name);
  assert.equal(await panel.locator("pre").innerText(), text);
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert(!await site.evaluate(text => document.body.innerText.includes(text) || JSON.stringify(window.seen).includes(text), text));
  const stored = await panel.evaluate(() => chrome.storage.local.get(null));
  assert.equal(stored.messageOriginsV1.sealed, 1);
  for (const marker of [origin, reply, text]) assert(!JSON.stringify(stored).includes(marker));
  // Same origin, count and sender, but a different signed message.
  await site.locator("pre").evaluate((el, armor) => el.textContent = armor, replacement);
  await panel.locator("pre").waitFor({ state: "detached" });
  await visible("1 encrypted message");
  assert.equal(await select.inputValue(), "");
  assert.equal(await button("Decrypt and verify").count(), 0);
  assert.equal(await panel.getByText("second synthetic message", { exact: true }).count(), 0);
  await choose();
  await click("Decrypt and verify");
  await visible("Verified message from " + name);
  assert.equal(await panel.locator("pre").innerText(), "second synthetic message");
  assert(!await site.evaluate(() => document.body.innerText.includes("second synthetic message")));
  await site.locator("pre").evaluate((el, armor) => el.textContent = armor, reply);
  await panel.locator("pre").waitFor({ state: "detached" });
  await choose();
  await click("Decrypt and verify");
  await visible("Verified message from " + name);
  assert.equal(await panel.locator("pre").innerText(), text);
  console.log("PASS H05 same-count message replacement clears plaintext and requires fresh sender selection");
  await click("Clear message");
  await site.evaluate(() => document.querySelector("pre").textContent += "\n-----BEGIN PGP MESSAGE-----\n\nAAAA\n-----END PGP MESSAGE-----");
  await visible("2 encrypted messages");
  await choose();
  await panel.getByLabel("Message in page order").selectOption("1");
  await click("Decrypt and verify");
  await panel.getByText(/Unable to verify this message/).waitFor();
  assert.equal(await panel.locator("pre").count(), 0);
  await panel.getByLabel("Message in page order").selectOption("0");
  await click("Decrypt and verify");
  await visible("Verified message from " + name);
  await site.goto("https://other.mail.example.test");
  await visible("https://other.mail.example.test");
  await button("Detect messages on this site").waitFor();
  assert.equal(await panel.locator("pre").count(), 0);
  await site.goto(origin);
  await site.locator("pre").evaluate((el, armor) => el.textContent = armor, reply);
  await visible("1 encrypted message");
  const limited = panel.getByText(/Only part of this page was checked/);
  const block = site.locator("pre");
  await block.evaluate((el, armor) => el.textContent = Array(6).fill(armor).join("\n"), reply);
  await visible("5 encrypted messages");
  await limited.waitFor();
  assert.equal(await panel.getByLabel("Message in page order").locator("option").count(), 5);
  await block.evaluate(el => {
    el.textContent = "-----BEGIN PGP MESSAGE-----\n" + "A".repeat(256 * 1024) + "\n-----END PGP MESSAGE-----";
  });
  await visible("No complete messages found");
  await limited.waitFor();
  assert.equal(await select.count(), 0);
  await block.evaluate((el, armor) => el.textContent = armor, reply);
  await visible("1 encrypted message");
  await limited.waitFor({ state: "hidden" });
  await block.evaluate((el, armor) => el.textContent = "x".repeat(512 * 1024) + armor, reply);
  await visible("No complete messages found");
  await limited.waitFor();
  assert.equal(await button("Decrypt and verify").count(), 0);
  console.log("PASS H05 five-message cap, oversized block and page limits, and recovery after truncation");
  await click("Stop detecting on this site");
  await button("Detect messages on this site").waitFor();
  assert.equal(await select.count(), 0);
  await site.close();
  await panel.bringToFront();
  console.log("PASS exact-site opt-in, visible top-frame armor, signed decryption, malformed selection, privacy and navigation");
}

export async function cloudContacts(p, provider) {
  const alias = provider + "-test-owner";
  const name = "Trusted-contact-8273";
  const text = "Synthetic confidential reply 4021";
  const bob = await pgp.generateKey({ type: "ecc", curve: "curve25519Legacy", userIDs: [{ name }], format: "object" });
  const alice = await pgp.readKey({ armoredKey: await identity(p, alias) });
  await addContact(p, name, bob.publicKey.armor());
  const reply = await pgp.encrypt({ message: await pgp.createMessage({ text }), encryptionKeys: alice, signingKeys: bob.privateKey });
  await receive(p, reply, text);
  await p.panel.getByText("Verified on " + provider, { exact: true }).first().waitFor();
  return {
    markers: [name, alias, text, "BEGIN PGP", bob.publicKey.getFingerprint()],
    async restored() {
      await openContact(p, name);
      await p.visible("Verified");
      await receive(p, reply, text);
      await p.click("Vault");
      console.log("PASS restored signed messaging identity and verified contacts on", provider);
    },
  };
}
