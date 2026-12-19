import { local, storage } from "./vaultFixture";
import { changeField } from "./solidFixture";
import { button, click, startVault } from "./panelFixture";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { Settings } from "@/side_panel/settings";
import { PUBKEY } from "@/constants/hookVariables";
import { discoverAccounts, type DiscoveryResult } from "@/utils/discoverAccounts";
import { reveal } from "@/utils/localVault";

vi.mock("@/utils/discoverAccounts", () => ({ discoverAccounts: vi.fn() }));
const wallet = "0x" + "a".repeat(40);
const repository = { name: "Archive", url: "https://github.com/owner/private", pat: "synthetic-key" };
const networks: DiscoveryResult = {
  accounts: [], errors: [], allChains: [
    { chainId: 8453, chainName: "Base", status: "found", numEntries: 1 },
    { chainId: 592, chainName: "Astar", status: "not_found", numEntries: 0 },
    { chainId: 31337, chainName: "Localhost", status: "found", numEntries: 3 },
  ],
};
const group = "Wallet and storage";
const add = "Add repository";
const save = "Save repository";
const token = "Personal access token";

beforeEach(() => {
  local[PUBKEY] = JSON.stringify(wallet);
  local.enabledChainIds = "[8453]";
  vi.mocked(discoverAccounts).mockReset().mockResolvedValue(networks);
});

async function open(actions = {}) {
  await startVault();
  const view = render(<Settings {...actions} />);
  click(group);
  await waitFor(() => expect(button(add)).toBeEnabled());
  return view;
}

async function savedRepos() {
  return JSON.parse(await reveal("githubRepos", local.githubRepos) as string);
}

it("shows the wallet with a copy action and chain switches for populated and empty networks", async () => {
  await open();
  expect(screen.getByText(wallet)).toBeVisible();
  expect(button("Copy wallet address")).toBeVisible();
  expect(screen.getAllByRole("switch", { name: / chain$/ })).toHaveLength(2);
  expect(screen.getByText("1 entry")).toBeVisible();
  expect(screen.getByText("No data on this chain")).toBeVisible();
  expect(screen.queryByText("Localhost")).toBeNull();
});

it("shows localhost and plural entry counts in developer mode", async () => {
  local.devMode = "true";
  await open();
  expect(await screen.findByRole("switch", { name: "Enable Localhost chain" })).toBeVisible();
  expect(screen.getByText("3 entries")).toBeVisible();
});

it.each([
  ["Base", true, []],
  ["Astar", false, [8453, 592]],
] as const)("persists the %s toggle", async (name, enabled, expected) => {
  await open();
  const toggle = screen.getByRole("switch", { name: "Enable " + name + " chain" });
  expect(toggle).toHaveAttribute("aria-checked", String(enabled));
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", String(!enabled)));
  expect(JSON.parse(local.enabledChainIds as string)).toEqual(expected);
});

it("distinguishes a failed network from an empty one", async () => {
  vi.mocked(discoverAccounts).mockResolvedValue({ ...networks, allChains: [
    { chainId: 592, chainName: "Astar", status: "error", numEntries: 0 },
  ] });
  await open();
  expect(screen.getByText(/Network unavailable/)).toBeVisible();
  expect(screen.queryByText("No data on this chain")).toBeNull();
});

it("skips discovery and hides the copy button without a wallet", async () => {
  delete local[PUBKEY];
  await open();
  expect(screen.getByText("No wallet connected")).toBeVisible();
  expect(screen.queryByLabelText("Copy wallet address")).toBeNull();
  expect(discoverAccounts).not.toHaveBeenCalled();
});

it("ignores a delayed discovery after the connected wallet changes", async () => {
  let finish!: (result: DiscoveryResult) => void;
  vi.mocked(discoverAccounts).mockImplementationOnce(() => new Promise(done => { finish = done; }));
  await open();
  expect(screen.getByText("Discovering chains...")).toBeVisible();
  await act(async () => { await storage.local.set({ [PUBKEY]: JSON.stringify("0x" + "b".repeat(40)) }); });
  await screen.findByText("Base");
  await act(async () => finish({ ...networks, allChains: [] }));
  expect(screen.getByText("Base")).toBeVisible();
});

it("retries network discovery on reopen", async () => {
  vi.mocked(discoverAccounts).mockRejectedValueOnce(new Error("offline"));
  await open();
  await screen.findByText(/Could not check networks/);
  click(group);
  click(group);
  await screen.findByText("Astar");
  expect(discoverAccounts).toHaveBeenCalledTimes(2);
});

it("keeps the repository form closed by default and validates the URL and token", async () => {
  await open();
  expect(screen.getByText(/Add a private repository/)).toBeVisible();
  expect(screen.queryByLabelText(token)).toBeNull();
  click(add);
  expect(button(save)).toBeDisabled();
  changeField("Repository URL", "https://example.com");
  expect(screen.getByRole("alert")).toHaveTextContent(/valid GitHub URL/);
  changeField("Repository URL", repository.url);
  expect(button(save)).toBeDisabled();
  changeField(token, repository.pat);
  expect(button(save)).toBeEnabled();
  expect(screen.getByLabelText(token)).toHaveAttribute("type", "password");
});

it.each(["Cancel", group])("discards an unsaved token on %s", async action => {
  await open();
  click(add);
  changeField(token, repository.pat);
  click(action);
  expect(screen.queryByLabelText(token)).toBeNull();
  if (action === group) click(group);
  await waitFor(() => expect(button(add)).toBeEnabled());
  click(add);
  expect(screen.getByLabelText(token)).toHaveValue("");
  expect(local.githubRepos).toBeUndefined();
});

it("encrypts a repository token, defaults the name, and replaces the same URL on update", async () => {
  await open();
  click(add);
  changeField("Repository URL", repository.url);
  changeField(token, repository.pat);
  click(save);
  await screen.findByText("owner/private");
  expect(local.githubRepos).not.toContain(repository.pat);
  expect(await savedRepos()).toEqual([{ ...repository, name: "owner/private" }]);
  click(add);
  changeField("Repository URL", repository.url);
  changeField(token, "next-token");
  changeField("Display name", repository.name);
  click(save);
  await screen.findByText(repository.name);
  expect(await savedRepos()).toEqual([{ ...repository, pat: "next-token" }]);
  expect(screen.queryByLabelText(token)).toBeNull();
});

it("disconnects only the selected repository after confirmation", async () => {
  const other = { ...repository, name: "Second", url: "https://github.com/owner/second" };
  local.githubRepos = JSON.stringify([repository, other]);
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  await open();
  expect(document.body.textContent).not.toContain(repository.pat);
  click("Remove repository Archive");
  expect(await savedRepos()).toEqual([repository, other]);
  click("Remove repository Archive");
  await waitFor(() => expect(screen.queryByText(repository.name)).toBeNull());
  expect(await savedRepos()).toEqual([other]);
  expect(button("Remove repository Second")).toBeVisible();
});

it("keeps move actions disabled until the current vault can switch", async () => {
  const callbacks = { onGitHub: vi.fn(), onCloud: vi.fn() };
  const view = await open(callbacks);
  expect(button("Move vault to GitHub")).toBeDisabled();
  expect(button("Move to S3 or Google Drive")).toBeDisabled();
  view.rerender(<Settings {...callbacks} canMove />);
  click("Move vault to GitHub");
  click("Move to S3 or Google Drive");
  expect(callbacks.onGitHub).toHaveBeenCalledTimes(1);
  expect(callbacks.onCloud).toHaveBeenCalledTimes(1);
});
