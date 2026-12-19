import { storage } from "./vaultFixture";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { button, click, origin, startVault } from "./panelFixture";
import { changeField } from "./solidFixture";
import { Detection } from "@/side_panel/pageMessages";
import { Contacts } from "@/side_panel/contacts";
import { GenerateKeypair } from "@/side_panel/generateKeypair";
import { KEYPAIRS, PENDING_CREDS, PUBKEY } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import { changeTrust, localContacts, newContact } from "@/utils/contacts";
import { createKeypairCred, type Cred, type KeypairCred } from "@/utils/credentials";
import { detectionField } from "@/utils/localVault";
import * as messages from "@/utils/pageMessages";
import * as sites from "@/utils/activeSite";
import * as pgp from "@/utils/openpgp";

vi.mock("@/utils/getPublicKey", () => ({ getPublicKey: vi.fn(async () => "") }));
vi.mock("@/utils/contactKeys", () => ({ readCertificate: vi.fn(), contactMessage: vi.fn() }));
vi.mock("@/utils/openpgp", () => ({
  importPublicKey: vi.fn(async (text: string) => ({
    getFingerprint: () => "b".repeat(40),
    isPrivate: () => text === "invalid",
    toPublic: () => ({ armor: () => "public armor" }),
  })),
  genKey: vi.fn(),
}));

const fingerprint = "a".repeat(40);
const publicKey = "-----BEGIN PGP PUBLIC KEY BLOCK-----\nsynthetic";
const owner = { keyId: "test", publicKey: "own public", privateKey: "synthetic private" };
const sender = changeTrust(newContact("Test sender", fingerprint, publicKey), "verified");
const page = { id: 47, origin, manage: true };

beforeEach(async () => {
  vi.stubGlobal("scrollTo", vi.fn());
  await startVault();
});

async function setup() {
  const pair = await createKeypairCred(owner);
  await protectedStore<KeypairCred[]>(KEYPAIRS, []).update(rows => rows.push(pair));
  await protectedStore<Cred[]>(localContacts, []).update(rows => rows.push(sender));
  await protectedStore<string[]>(detectionField, []).update(sites => sites.push(origin));
  vi.spyOn(messages, "inspect").mockResolvedValue({
    snapshot: { count: 2, limited: false, revision: "a".repeat(64) },
    ciphertext: "synthetic message",
  });
}

it("requires the same tab and origin when turning on message detection", async () => {
  vi.spyOn(sites, "activeSite").mockResolvedValue({ id: 48, origin });
  const scan = vi.spyOn(messages, "inspect");
  render(<Detection {...page}/>);
  fireEvent.click(await screen.findByRole("button", { name: "Detect messages on this site" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Check the tab");
  expect(scan).not.toHaveBeenCalled();
});

it.each(["navigation", "sender trust", "recipient key", "message index", "sync conflict"])(
  "cancels a pending decryption on a change to %s", async reason => {
    await setup();
    let finish!: (result: string) => void;
    const worker = vi.spyOn(messages, "decryptBlock").mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const view = render(<Detection {...page}/>);
    await screen.findByLabelText("Expected sender");
    expect(worker).not.toHaveBeenCalled();
    changeField("Expected sender", fingerprint);
    await waitFor(() => expect(button("Decrypt and verify")).toBeEnabled());
    click("Decrypt and verify");
    await waitFor(() => expect(worker).toHaveBeenCalledOnce());
    const signal = worker.mock.calls[0][3];
    expect(signal.aborted).toBe(false);
    if (reason === "navigation") view.rerender(<Detection {...page} id={48}/>);
    if (reason === "sync conflict") view.rerender(<Detection {...page} blocked/>);
    if (reason === "sender trust") {
      await protectedStore<Cred[]>(localContacts, []).update(rows => rows.push(changeTrust(sender, "untrusted")));
    }
    if (reason === "recipient key") {
      await protectedStore<KeypairCred[]>(KEYPAIRS, []).update(rows => { rows[0].publicKey = "changed"; });
    }
    if (reason === "message index") changeField("Message in page order", "1");
    await waitFor(() => expect(signal.aborted).toBe(true));
    finish("stale plaintext");
    await worker.mock.results[0].value;
    expect(screen.queryByText("stale plaintext")).toBeNull();
  });

it("clears the badge and visible plaintext when detection stops", async () => {
  await setup();
  const setBadgeText = vi.fn(async () => {});
  vi.stubGlobal("chrome", { ...chrome, action: { setBadgeText } });
  vi.spyOn(messages, "decryptBlock").mockResolvedValue("verified text");
  render(<Detection {...page}/>);
  await screen.findByLabelText("Expected sender");
  expect(setBadgeText).toHaveBeenCalledWith({ tabId: page.id, text: "2" });
  changeField("Expected sender", fingerprint);
  await waitFor(() => expect(button("Decrypt and verify")).toBeEnabled());
  click("Decrypt and verify");
  await screen.findByText("verified text");
  click("Stop detecting on this site");
  await screen.findByRole("button", { name: "Detect messages on this site" });
  expect(screen.queryByText("verified text")).toBeNull();
  expect(setBadgeText).toHaveBeenLastCalledWith({ tabId: page.id, text: "" });
});

it("discards a private draft when contact sync enters conflict review", async () => {
  await setup();
  const view = render(<Contacts/>);
  fireEvent.click(await screen.findByText("Test sender"));
  changeField("Private message", "unsent draft");
  view.rerender(<Contacts blocked/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Resolve the contact conflict");
  expect(screen.queryByDisplayValue("unsent draft")).toBeNull();
  view.rerender(<Contacts/>);
  expect(await screen.findByLabelText("Private message")).toHaveValue("");
});

it("does not journal a new message key if the user leaves during generation", async () => {
  let finish!: (key: typeof owner) => void;
  const pending = new Promise<typeof owner>(resolve => { finish = resolve; });
  vi.mocked(pgp.genKey).mockReturnValueOnce(pending);
  const view = render(<GenerateKeypair github/>);
  fireEvent.click(await screen.findByRole("button", { name: "Generate keypair" }));
  expect(button("Generating…")).toBeDisabled();
  view.unmount();
  finish(owner);
  await pending;
  await new Promise(done => setTimeout(done, 0));
  for (const field of [KEYPAIRS, PENDING_CREDS]) {
    expect(await protectedStore<Cred[]>(field, []).update(rows => rows.length)).toBe(0);
  }
});

it("requires a fresh wallet page after a chain change and shares only public armor", async () => {
  await setup();
  const wallet = "0x" + "1".repeat(40);
  await storage.local.set({ [PUBKEY]: JSON.stringify(wallet) });
  const create = vi.fn().mockResolvedValueOnce({ id: 11 }).mockResolvedValueOnce({ id: 12 });
  const sendMessage = vi.fn(async () => ({ delivered: true }));
  vi.stubGlobal("chrome", { ...chrome, tabs: { create, sendMessage } });
  render(<GenerateKeypair/>);
  fireEvent.click(await screen.findByRole("button", { name: "Open wallet page" }));
  await waitFor(() => expect(button("Send public key")).toBeEnabled());
  await act(async () => { await storage.local.set({ chainId: "8453" }); });
  await screen.findByText("Public key on Base");
  expect(button("Send public key")).toBeDisabled();
  click("Open wallet page");
  await waitFor(() => expect(button("Send public key")).toBeEnabled());
  click("Send public key");
  expect(sendMessage).toHaveBeenCalledWith(12, {
    type: "FROM_EXTENSION", action: "sharePublicKey", origin: "https://dapp.blockchainkeyvault.com",
    data: { pubkey: "public armor", address: wallet, chainId: 8453 },
  }, { frameId: 0 });
  await screen.findByText(/Waiting for chain confirmation/);
});

it("withholds copy and publication controls if the stored public key parses as private", async () => {
  await setup();
  await storage.local.set({ [PUBKEY]: JSON.stringify("0x" + "1".repeat(40)) });
  await protectedStore<KeypairCred[]>(KEYPAIRS, []).update(rows => { rows[0].publicKey = "invalid"; });
  render(<GenerateKeypair/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not read the public key");
  expect(screen.queryByRole("button", { name: "Copy public key" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Open wallet page" })).toBeNull();
});
