import "./vaultFixture";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { button, click, startVault } from "./panelFixture";
import { changeField } from "./solidFixture";
import { GitHubSetup } from "@/github/Setup";
import * as api from "@/github/api";
import * as objects from "@/storage/objects";
import * as storage from "@/github/storage";
import { CloudSetup } from "@/storage/CloudSetup";
import { createVaultBackup } from "@/sync/vaultKeys";
import { closeVault } from "@/utils/localVault";

const account = vi.fn(async () => "demo");
const request = vi.fn(async () => true);
const cancel = vi.fn();

beforeEach(async () => {
  await startVault();
  account.mockReset();
  request.mockReset();
  cancel.mockReset();
  vi.stubGlobal("chrome", { ...chrome, permissions: { request }, runtime: { getManifest: () => ({}) } });
  vi.spyOn(api, "github").mockImplementation(() => ({
    account, inspect: async () => ({ owner: "demo", name: "keyvault", branch: "main", id: 1 }),
    head: vi.fn(), publish: vi.fn(), create: vi.fn(), read: vi.fn(),
    verify: vi.fn(), write: vi.fn(), legacy: vi.fn(),
  }));
  vi.spyOn(storage, "install").mockResolvedValue(undefined);
});

function selectFile(label: string | RegExp, contents: string) {
  const file = { size: contents.length, text: async () => contents };
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
}

it("keeps the repository name across host updates but never reuses the creation token for restore", () => {
  const view = render(<GitHubSetup moving={false} cancel={cancel}/>);
  changeField("Repository name", " shared   vault ");
  view.rerender(<GitHubSetup moving={false} cancel={() => {}}/>);
  expect(screen.getByLabelText("Repository name")).toHaveValue("shared-vault");
  fireEvent.click(screen.getByText(/Advanced · Create via API/));
  click("Use a creation token");
  changeField("One-time setup token", "setup-token");
  click("Restore");
  expect(screen.getByLabelText("Repository token")).toHaveValue("");
  expect(button("Connect GitHub")).toBeDisabled();
});

it("ignores duplicate clicks and an account response after leaving GitHub restore", async () => {
  let resolve!: (user: string) => void;
  const pending = new Promise<string>(done => { resolve = done; });
  account.mockReturnValueOnce(pending);
  render(<GitHubSetup moving={false} cancel={cancel}/>);
  click("Restore");
  changeField("Repository token", "repo-token");
  click("Connect GitHub");
  click("Connecting…");
  expect(account).toHaveBeenCalledOnce();
  click("New vault");
  resolve("demo");
  await pending;
  click("Restore");
  expect(screen.getByLabelText("Repository token")).toHaveValue("");
  expect(screen.queryByText(/Connected as/)).toBeNull();
});

it("requires a valid key and a checkpoint decision before GitHub restore", async () => {
  render(<GitHubSetup moving={false} cancel={cancel}/>);
  click("Restore");
  changeField("Repository token", "repo-token");
  click("Connect GitHub");
  fireEvent.click(await screen.findByRole("button", { name: "Check repository" }));
  await screen.findByLabelText("Vault backup");
  selectFile("Vault backup", "{}");
  expect(await screen.findByRole("alert")).toHaveTextContent("original Keyvault backup");
  const key = await createVaultBackup();
  selectFile("Vault backup", JSON.stringify(key));
  await waitFor(() => expect(button("Restore from GitHub")).toBeDisabled());
  selectFile(/Checkpoint receipt/, "proof");
  click("Restore from GitHub");
  await waitFor(() => expect(storage.install).toHaveBeenCalledWith("restore",
    expect.objectContaining({ name: "keyvault" }), "repo-token", key, expect.any(Function), "proof"));
});

it("clears secrets when changing cloud provider or switching between create and restore", () => {
  render(<CloudSetup moving={false} cancel={cancel}/>);
  changeField("Secret access key", "secret");
  click("Restore");
  expect(screen.getByLabelText("Secret access key")).toHaveValue("");
  expect(button("Restore from S3")).toBeDisabled();
  click("Google Drive");
  changeField("Drive access token", "token");
  click("S3 compatible");
  click("Google Drive");
  expect(screen.getByLabelText("Drive access token")).toHaveValue("");
  expect(request).not.toHaveBeenCalled();
});

async function prepareS3() {
  const view = render(<CloudSetup moving={false} cancel={cancel}/>);
  click("Restore");
  selectFile("Vault backup", JSON.stringify(await createVaultBackup()));
  fireEvent.click(screen.getByLabelText(/Restore without a checkpoint/));
  changeField("Bucket URL with optional prefix", "https://bucket.test");
  changeField("Access key ID", "access");
  changeField("Secret access key", "secret");
  await waitFor(() => expect(button("Restore from S3")).toBeEnabled());
  return view;
}

it.each(["switch provider", "close", "lock", "change checkpoint"])(
  "drops the pending S3 request if the user chooses to %s during the host permission prompt", async action => {
    const location = vi.spyOn(objects, "location");
    let resolve!: (granted: boolean) => void;
    const permission = new Promise<boolean>(done => { resolve = done; });
    request.mockReturnValueOnce(permission);
    const view = await prepareS3();
    click("Restore from S3");
    expect(request).toHaveBeenCalledOnce();
    if (action === "switch provider") click("Google Drive");
    if (action === "close") view.unmount();
    if (action === "lock") closeVault();
    if (action === "change checkpoint") selectFile(/Signed checkpoint/, "new proof");
    resolve(true);
    if (action === "change checkpoint") expect(await screen.findByRole("alert")).toHaveTextContent("Setup changed");
    await permission;
    expect(location).not.toHaveBeenCalled();
    expect(storage.install).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

it("allows retry after a permission denial without resubmitting or retyping the key", async () => {
  request.mockResolvedValueOnce(false);
  await prepareS3();
  click("Restore from S3");
  expect(await screen.findByRole("alert")).toHaveTextContent("Allow access");
  expect(storage.install).not.toHaveBeenCalled();
  click("Restore from S3");
  await waitFor(() => expect(cancel).toHaveBeenCalledOnce());
  expect(storage.install).toHaveBeenCalledOnce();
});
