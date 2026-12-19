import { local, storage } from "./vaultFixture";
import { watchStore } from "@/utils/watchStore";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { alice, bob, button, click, startVault } from "./panelFixture";
import "./solidFixture";
import { Settings } from "@/side_panel/settings";
import { LogoutContext } from "@/side_panel/logoutContext";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import { encryptLoginBackup } from "@/utils/csv";
import { readPending } from "@/utils/loginIndex";
import { withCurrentLogins } from "@/utils/loginStore";
import { closeVault, protect, resumeVault } from "@/utils/localVault";
import { PUBKEY } from "@/constants/hookVariables";
import { discoverAccounts } from "@/utils/discoverAccounts";

vi.mock("@/utils/discoverAccounts", () => ({ discoverAccounts: vi.fn(async () => ({ allChains: [] })) }));

const cloud = { repo: "owner/private", pending: 1, status: "Waiting" };
const confirm = "Log out and clear local vault";
const accept = () => fireEvent.click(screen.getByRole("checkbox", { name: /unsynced changes/ }));

it("requires a new acknowledgement after cancel, a new pending count or a storage switch", async () => {
  await startVault([alice]);
  const logout = vi.fn();
  const settings = (github = cloud) => <LogoutContext.Provider value={logout}><Settings github={github}/></LogoutContext.Provider>;
  const view = render(settings());
  expect(screen.queryByText("Review logout")).toBeNull();
  click("Log out");
  click("Review logout");
  expect(button("Cancel")).toHaveFocus();
  expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription(/1 pending change/);
  expect(screen.getByRole("checkbox", { name: /unsynced changes/ })).toHaveAccessibleDescription(/Cancel and sync first/);
  expect(button(confirm)).toBeDisabled();
  accept();
  expect(button(confirm)).toBeEnabled();
  click("Cancel");
  click("Review logout");
  expect(button(confirm)).toBeDisabled();
  accept();
  view.rerender(settings({ ...cloud, pending: 2 }));
  expect(screen.getByText(/2 pending changes/)).toBeVisible();
  expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription(/2 pending changes/);
  expect(button(confirm)).toBeDisabled();
  accept();
  view.rerender(settings({ ...cloud, pending: 2, repo: "owner/new" }));
  expect(button(confirm)).toBeDisabled();
  expect(logout).not.toHaveBeenCalled();
  accept();
  click(confirm);
  expect(logout).toHaveBeenCalledOnce();
});

it("dismisses logout with Escape and drops the acknowledgement", async () => {
  await startVault();
  const logout = vi.fn();
  render(<LogoutContext.Provider value={logout}><Settings /></LogoutContext.Provider>);
  click("Log out");
  click("Review logout");
  accept();
  fireEvent(screen.getByRole("alertdialog"), new Event("cancel"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  click("Review logout");
  expect(button(confirm)).toBeDisabled();
  expect(logout).not.toHaveBeenCalled();
});

it("subscribes to repository settings and contacts networks only when the wallet section opens", async () => {
  await startVault();
  local[PUBKEY] = JSON.stringify("0x" + "a".repeat(40));
  const get = vi.spyOn(storage.local, "get");
  render(<Settings />);
  await screen.findByText("Panel + popup");
  expect(discoverAccounts).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalledWith(["githubRepos"]);
  click("Wallet and storage");
  await waitFor(() => expect(discoverAccounts).toHaveBeenCalledTimes(1));
  expect(get).toHaveBeenCalledWith(["githubRepos"]);
  click("Wallet and storage");
  expect(screen.queryByText("Wallet address")).toBeNull();
});

async function mountImport() {
  await startVault([alice]);
  const backup = await createVaultBackup();
  local.jwk = await protect("jwk", JSON.stringify(backup));
  const keys = await openVaultKeys(backup);
  const view = render(<Settings github={cloud}/>);
  click("Import and export");
  await waitFor(() => expect(button("Export encrypted JSON")).toBeEnabled());
  const file = JSON.stringify(await encryptLoginBackup(keys.key, [alice, bob]));
  const choose = (text: () => Promise<string>) => fireEvent.change(screen.getByLabelText("Select encrypted JSON"),
    { target: { files: [{ text }] } });
  return { view, choose, file };
}

it("rejects plain CSV, then accepts an encrypted backup and skips duplicate logins on retry", async () => {
  const { choose, file } = await mountImport();
  choose(async () => "username,password");
  await screen.findByText(/Choose an encrypted Keyvault JSON/);
  choose(async () => file);
  await screen.findByText("Imported 1. Skipped 1 duplicates.");
  choose(async () => file);
  await screen.findByText("Imported 0. Skipped 2 duplicates.");
  expect(await readPending()).toHaveLength(2);
  expect(document.body.textContent).not.toContain(bob.password);
});

it("rechecks the current vault if a login arrives while reading an import", async () => {
  const { choose, file } = await mountImport();
  let release!: (text: string) => void;
  choose(() => new Promise(resolve => { release = resolve; }));
  expect(button("Import from Chrome or Brave")).toBeDisabled();
  await act(async () => { await withCurrentLogins((_, append) => append(bob)); });
  release(file);
  await screen.findByText("Imported 0. Skipped 2 duplicates.");
  expect(await readPending()).toEqual([alice, bob]);
});

it("does not append logins if Settings closes during a file read", async () => {
  const { view, choose, file } = await mountImport();
  let release!: (text: string) => void;
  choose(() => new Promise(resolve => { release = resolve; }));
  view.unmount();
  await act(async () => { release(file); });
  expect(await readPending()).toEqual([alice]);
});

it("clears the vault key export confirmation when the backup section closes", async () => {
  await mountImport();
  click("Vault backup");
  click("Download vault backup");
  expect(button("Confirm download")).toBeEnabled();
  click("Vault backup");
  click("Vault backup");
  expect(screen.queryByText("Confirm download")).toBeNull();
  expect(button("Download vault backup")).toBeEnabled();
});

it("ignores a delayed initial read after a newer settings event", async () => {
  await startVault();
  const notify = vi.fn(), fail = vi.fn();
  let resolve!: (values: Record<string, unknown>) => void;
  vi.spyOn(storage.local, "get").mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const stop = watchStore("local", "passkeyMode", () => "automatic", value => value, notify, fail);
  await storage.local.set({ passkeyMode: JSON.stringify("manual") });
  resolve({ passkeyMode: JSON.stringify("disabled") });
  await Promise.resolve();
  stop();
  expect(notify.mock.calls).toEqual([["manual"]]);
  expect(fail).not.toHaveBeenCalled();
});

it("does not publish data after a storage subscription is disposed", async () => {
  await startVault();
  const notify = vi.fn(), fail = vi.fn();
  const stop = watchStore("local", "passkeyMode", () => "automatic", value => value, notify, fail);
  stop();
  await storage.local.set({ passkeyMode: JSON.stringify("manual") });
  expect(notify).not.toHaveBeenCalled();
  expect(fail).not.toHaveBeenCalled();
});

it("rejects an import begun before a lock even when the same vault has reopened", async () => {
  const { choose, file } = await mountImport();
  let release!: (text: string) => void;
  choose(() => new Promise(resolve => { release = resolve; }));
  expect(button("Import from Chrome or Brave")).toBeDisabled();
  closeVault();
  expect(await resumeVault()).toBe("open");
  release(file);
  await screen.findByText(/Could not import. Reopen the vault/);
  expect(await readPending()).toEqual([alice]);
  expect(document.body.textContent).not.toContain(bob.password);
});

it("exports encrypted JSON and restores it into empty storage with the original vault key", async () => {
  const savedKey = await createVaultBackup();
  const login = { ...alice, linkedSites: ["https://alternate.test"], password: '=test, "quoted"' };
  await startVault([login]);
  local.jwk = await protect("jwk", JSON.stringify(savedKey));
  const view = render(<Settings github={cloud}/>);
  click("Import and export");
  await waitFor(() => expect(button("Export encrypted JSON")).toBeEnabled());
  let blob!: Blob;
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(value: Blob) { blob = value; return "blob:fixture"; }
    static revokeObjectURL = revoke;
  });
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  click("Export encrypted JSON");
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(revoke).toHaveBeenCalledWith("blob:fixture");
  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
  expect(text).not.toMatch(/alice|quoted|alternate\.test|private memo/);
  view.unmount();
  closeVault();
  storage.local.clear();
  storage.session.clear();
  await startVault([]);
  local.jwk = await protect("jwk", JSON.stringify(savedKey));
  render(<Settings github={cloud}/>);
  click("Import and export");
  await waitFor(() => expect(button("Export encrypted JSON")).toBeEnabled());
  expect(await readPending()).toEqual([]);
  fireEvent.change(screen.getByLabelText("Select encrypted JSON"),
    { target: { files: [{ text: async () => text }] } });
  await screen.findByText("Imported 1. Skipped 0 duplicates.");
  expect(await readPending()).toMatchObject([{ username: login.username, password: login.password,
    description: login.description, linkedSites: login.linkedSites }]);
});
