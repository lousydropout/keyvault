import { local, storage } from "./vaultFixture";
import "./solidFixture";
import { alice, button, click, startVault } from "./panelFixture";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { base, astar } from "viem/chains";
import { Sync } from "@/side_panel/sync";
import { ENCRYPTEDS, PENDING_CREDS, PUBKEY } from "@/constants/hookVariables";
import { getDappUrlWithChain } from "@/constants/chains";
import { generateKey } from "@/utils/encryption";
import { protect } from "@/utils/localVault";
import * as index from "@/utils/loginIndex";
import { discoverAccounts } from "@/utils/discoverAccounts";
import { discoverGitHubRepos, pushEntriesToGitHub } from "@/utils/github";
import { publishToBrowser } from "@/sync/browserPublication";

vi.mock("@/utils/discoverAccounts", () => ({ discoverAccounts: vi.fn() }));
vi.mock("@/utils/github", async importOriginal => ({
  parseGitHubRepoUrl: (await importOriginal<typeof import("@/utils/github")>()).parseGitHubRepoUrl,
  discoverGitHubRepos: vi.fn(), pushEntriesToGitHub: vi.fn(),
}));
vi.mock("@/sync/browserPublication", () => ({ publishToBrowser: vi.fn() }));

const wallet = "0x" + "b".repeat(40);
const other = "0x" + "c".repeat(40);
const first = { name: "Personal", url: "https://github.com/owner/one", pat: "synthetic-one" };
const second = { name: "Archive", url: "https://github.com/owner/two", pat: "synthetic-two" };
const entry = { iv: "iv", ciphertext: "data" };
const pendingJob = { wallet, chainId: base.id, id: "saved", entries: ["encrypted"], startIndex: 8 };
const result = (numEntries: number) => ({
  accounts: [{ chainId: base.id, chainName: "Base", numEntries }], errors: [], allChains: [],
});
const chain = (id: number = base.id) => within(document.querySelector<HTMLElement>('[data-chain-id="' + id + '"]')!);
const repo = (url = first.url) => within(document.querySelector<HTMLElement>('[data-repo-url="' + url + '"]')!);
const push = { name: /^Push to / };
async function write(key: string, value: unknown) {
  await act(async () => { await storage.local.set({ [key]: JSON.stringify(value) }); });
}
async function secure(key: string, value: unknown) {
  const sealed = await protect(key, JSON.stringify(value));
  await act(async () => { await storage.local.set({ [key]: sealed }); });
}

beforeEach(() => {
  local[PUBKEY] = JSON.stringify(wallet);
  local.enabledChainIds = JSON.stringify([base.id]);
  local[ENCRYPTEDS] = JSON.stringify([entry]);
  vi.mocked(discoverAccounts).mockReset().mockResolvedValue(result(0));
  vi.mocked(discoverGitHubRepos).mockReset().mockImplementation(async rows =>
    rows.map(({ name, url }) => ({ name, url, numEntries: url === second.url ? 1 : 0 })));
  vi.mocked(pushEntriesToGitHub).mockReset().mockResolvedValue(undefined);
  vi.mocked(publishToBrowser).mockReset();
});

async function mount({ pending = false, repos = false, key = null }: {
  pending?: boolean; repos?: boolean; key?: CryptoKey | null;
} = {}) {
  if (repos) local.githubRepos = JSON.stringify([first, second]);
  await startVault(pending ? [alice] : []);
  const view = render(<Sync cryptoKey={key} />);
  await screen.findByText("Manual uploads");
  return view;
}

it("waits for local history and pending rows before checking a wallet", async () => {
  await mount({ pending: true });
  await screen.findByText("2 entries behind");
  expect(discoverAccounts).toHaveBeenCalledExactlyOnceWith(wallet, [base.id]);
  expect(button("Blockchain")).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByText("GitHub backups")).toBeNull();
  expect(discoverGitHubRepos).not.toHaveBeenCalled();
});

it("shows how to enable a chain without starting a query", async () => {
  local.enabledChainIds = "[]";
  await mount();
  await screen.findByText(/enable a chain in Settings/);
  expect(discoverAccounts).not.toHaveBeenCalled();
});

it("keeps localhost disabled outside developer mode", async () => {
  local.enabledChainIds = JSON.stringify([31337, base.id]);
  await mount();
  await screen.findByText("Base");
  expect(discoverAccounts).toHaveBeenCalledExactlyOnceWith(wallet, [base.id]);
});

it("marks a count match unverified and disables Open and Push", async () => {
  vi.mocked(discoverAccounts).mockResolvedValue(result(1));
  await mount();
  await screen.findByText("Count only · unverified");
  expect(button("Open wallet website for Base")).toBeDisabled();
  expect(button("Push to Base")).toBeDisabled();
});

it("isolates network failures from a reachable chain", async () => {
  local.enabledChainIds = JSON.stringify([base.id, astar.id]);
  vi.mocked(discoverAccounts).mockResolvedValue({ ...result(0),
    errors: [{ chainId: astar.id, chainName: "Astar", error: "offline" }] });
  await mount();
  await screen.findByText("Unavailable");
  expect(chain(astar.id).getByRole("button", push)).toBeDisabled();
  expect(chain().getByRole("button", push)).toBeEnabled();
});

it("opens the selected wallet page without publishing", async () => {
  const create = vi.fn();
  vi.stubGlobal("chrome", { ...chrome, tabs: { create } });
  await mount();
  await screen.findByText("1 entry behind");
  click("Open wallet website for Base");
  expect(create).toHaveBeenCalledExactlyOnceWith({ url: getDappUrlWithChain(base.id) });
  expect(publishToBrowser).not.toHaveBeenCalled();
});

it("publishes only the missing suffix and disables duplicate pushes", async () => {
  local[ENCRYPTEDS] = JSON.stringify([entry, { iv: "another", ciphertext: "piece" }]);
  vi.mocked(discoverAccounts).mockResolvedValue(result(1));
  vi.mocked(publishToBrowser).mockImplementation(() => new Promise(() => {}));
  await mount();
  await screen.findByText("1 entry behind");
  click("Push to Base");
  expect(await screen.findByRole("button", { name: "Pushing to Base" })).toBeDisabled();
  expect(button("Refresh status")).toBeDisabled();
  await waitFor(() => expect(publishToBrowser).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ wallet, chainId: base.id, startIndex: 1, entries: ["anotherpiece"] })));
});

it("does not ask for a signature if the local prefix is incomplete", async () => {
  local.enabledChainIds = JSON.stringify([base.id, astar.id]);
  vi.mocked(discoverAccounts).mockResolvedValue({ ...result(2), accounts: [
    ...result(2).accounts, { chainId: astar.id, chainName: "Astar", numEntries: 3 },
  ] });
  await mount();
  await screen.findByText("Base");
  fireEvent.click(chain().getByRole("button", push));
  await screen.findByText(/history is incomplete/);
  expect(publishToBrowser).not.toHaveBeenCalled();
});

it("unblocks chain discovery after a failed lookup", async () => {
  vi.mocked(discoverAccounts).mockRejectedValueOnce(new Error("Lookup failed"));
  await mount();
  await screen.findByText("Lookup failed");
  click("Retry");
  await screen.findByText("1 entry behind");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("discards an old lookup when the wallet changes during discovery", async () => {
  let resolve!: (value: ReturnType<typeof result>) => void;
  vi.mocked(discoverAccounts).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await mount();
  await screen.findByText("Checking chains…");
  expect(button("Refresh status")).toBeDisabled();
  await write(PUBKEY, other);
  await screen.findByText("1 entry behind");
  await act(async () => resolve(result(1)));
  expect(discoverAccounts).toHaveBeenLastCalledWith(other, [base.id]);
  expect(button("Push to Base")).toBeEnabled();
});

it("refreshes both groups even with GitHub collapsed", async () => {
  await mount({ repos: true });
  await screen.findByText("1 entry behind");
  expect(await screen.findByRole("button", { name: "GitHub backups" })).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(first.name)).toBeNull();
  click("Refresh status");
  await waitFor(() => expect(discoverGitHubRepos).toHaveBeenCalledTimes(2));
  expect(discoverAccounts).toHaveBeenCalledTimes(2);
});

it("shows one row per backup with a file count and no wallet action", async () => {
  await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("1 file on GitHub");
  expect(repo().getByText(first.name)).toBeVisible();
  expect(repo().getByText("0 files on GitHub")).toBeVisible();
  expect(repo().getByRole("button", { name: "Push to GitHub backup Personal (owner/one)" })).toBeEnabled();
  expect(repo().queryByRole("button", { name: /^Open wallet website/ })).toBeNull();
  expect(repo(second.url).getByRole("button", { name: "Push to GitHub backup Archive (owner/two)" })).toBeDisabled();
  expect(document.body.textContent).not.toContain(first.pat);
});

it("disables unavailable repositories", async () => {
  vi.mocked(discoverGitHubRepos).mockResolvedValue([]);
  await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  expect(repo().getByText("Unavailable")).toBeVisible();
  expect(repo().getByRole("button", push)).toBeDisabled();
});

it("shows discovery progress without enabling uploads", async () => {
  vi.mocked(discoverGitHubRepos).mockImplementation(() => new Promise(() => {}));
  await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  expect(await screen.findByText(/Discovering repository/)).toBeVisible();
  expect(repo().getByRole("button", push)).toBeDisabled();
});

it("sends the selected repo an encrypted batch without retiring pending changes or advancing the chain", async () => {
  await mount({ repos: true, pending: true, key: await generateKey() });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("1 file on GitHub");
  fireEvent.click(repo(second.url).getByRole("button", push));
  await screen.findByText("Push complete");
  expect(pushEntriesToGitHub).toHaveBeenCalledExactlyOnceWith(second, [entry],
    [expect.objectContaining({ iv: expect.any(String), ciphertext: expect.any(String) })]);
  expect(repo(second.url).getByRole("button", push)).toBeDisabled();
  expect(repo().getByRole("button", push)).toBeEnabled();
  expect(await index.readPending()).toEqual([alice]);
  expect(JSON.parse(local[ENCRYPTEDS] as string)).toEqual([entry]);
});

it("keeps other pushes disabled while the selected repository is being written", async () => {
  vi.mocked(pushEntriesToGitHub).mockImplementation(() => new Promise(() => {}));
  await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("0 files on GitHub");
  fireEvent.click(repo().getByRole("button", push));
  expect(await screen.findByRole("button", { name: "Pushing to GitHub backup Personal (owner/one)" })).toBeDisabled();
  expect(repo(second.url).getByRole("button", push)).toBeDisabled();
});

it("explains a GitHub conflict and clears it on successful retry", async () => {
  vi.mocked(pushEntriesToGitHub).mockRejectedValueOnce(new Error("409 Conflict"));
  await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("0 files on GitHub");
  fireEvent.click(repo().getByRole("button", push));
  await screen.findByText("409 Conflict");
  click("Retry");
  await waitFor(() => expect(repo().getByRole("button", push)).toBeEnabled());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(pushEntriesToGitHub).toHaveBeenCalledTimes(1);
});

it("requires a vault key before a backup with pending edits", async () => {
  await mount({ repos: true, pending: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("0 files on GitHub");
  fireEvent.click(repo().getByRole("button", push));
  await screen.findByText(/Could not encrypt pending changes/);
  expect(pushEntriesToGitHub).not.toHaveBeenCalled();
});

it.each(["remove", "replace", "unmount", "key change"])("cancels a prepared backup on %s", async action => {
  let finish!: (rows: typeof entry[]) => void;
  vi.spyOn(index, "preparePending").mockImplementationOnce(() => new Promise(done => { finish = done; }));
  const view = await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("0 files on GitHub");
  fireEvent.click(repo().getByRole("button", push));
  if (action === "unmount") view.unmount();
  if (action === "key change") view.rerender(<Sync cryptoKey={await generateKey()} />);
  if (action === "remove") {
    await secure("githubRepos", []);
    await waitFor(() => expect(screen.queryByText("GitHub backups")).toBeNull());
  }
  if (action === "replace") {
    await secure("githubRepos", [{ ...first, name: "New", pat: "changed" }]);
    await screen.findByText("New");
  }
  await act(async () => finish([entry]));
  expect(pushEntriesToGitHub).not.toHaveBeenCalled();
});

it("restricts an unfinished publication to its wallet", async () => {
  local.publicationV1 = JSON.stringify({ pending: { ...pendingJob, wallet: other } });
  await mount();
  await screen.findByText(/Switch back to the original wallet/);
  expect(screen.queryByText("Resume")).toBeNull();
  await write(PUBKEY, other);
  await screen.findByText("1 entry starting at index 8");
  click("Resume");
  await waitFor(() => expect(publishToBrowser).toHaveBeenCalledExactlyOnceWith({ ...pendingJob, wallet: other }, undefined));
});

it("checks a saved hash without asking to open a website", async () => {
  local.publicationV1 = JSON.stringify({ pending: { ...pendingJob, hash: "0x01" } });
  await mount();
  await screen.findByText("Check confirmation");
  expect(screen.queryByText("Open website")).toBeNull();
  vi.mocked(publishToBrowser).mockRejectedValueOnce(new Error("Still waiting"));
  click("Check confirmation");
  await screen.findByText("Still waiting");
  expect(button("Check confirmation")).toBeEnabled();
});

it("does not offer to resume a damaged saved publication", async () => {
  await mount();
  await act(async () => { await storage.local.set({ publicationV1: "damaged" }); });
  await screen.findByText("Unable to open the saved publication.");
  expect(screen.queryByText("Resume")).toBeNull();
});

it("defers refresh until an in-flight backup finishes", async () => {
  let finish!: () => void;
  vi.mocked(pushEntriesToGitHub).mockImplementationOnce(() => new Promise(done => { finish = done; }));
  await mount({ repos: true });
  await screen.findByText("GitHub backups");
  click("GitHub backups");
  await screen.findByText("0 files on GitHub");
  fireEvent.click(repo().getByRole("button", push));
  await screen.findByText("Pushing...");
  click("Refresh status");
  await waitFor(() => expect(discoverAccounts).toHaveBeenCalledTimes(2));
  expect(discoverGitHubRepos).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await waitFor(() => expect(discoverGitHubRepos).toHaveBeenCalledTimes(2));
});

it("does not publish to a different wallet after encryption starts", async () => {
  let finish!: (rows: typeof entry[]) => void;
  vi.spyOn(index, "preparePending").mockImplementationOnce(() => new Promise(done => { finish = done; }));
  await mount();
  await screen.findByText("1 entry behind");
  click("Push to Base");
  await write(PUBKEY, other);
  await waitFor(() => expect(discoverAccounts).toHaveBeenLastCalledWith(other, [base.id]));
  await act(async () => finish([entry]));
  expect(publishToBrowser).not.toHaveBeenCalled();
});

it("fails closed when pending data cannot be authenticated", async () => {
  await mount();
  await screen.findByText("1 entry behind");
  await act(async () => { await storage.local.set({ pendingCreds: "damaged" }); });
  await screen.findByText("Unable to load sync data.");
  expect(screen.queryByText("Push")).toBeNull();
});

it("keeps a failed receipt visible when another edit arrived during the wallet request", async () => {
  let reject!: (error: Error) => void;
  const request = new Promise<void>((_, fail) => { reject = fail; });
  vi.mocked(publishToBrowser).mockReturnValueOnce(request);
  await mount({ pending: true, key: await generateKey() });
  await screen.findByText("2 entries behind");
  click("Push to Base");
  await screen.findByText("Pushing...");
  await secure(PENDING_CREDS, [alice, { ...alice, username: "later", timestamp: 2 }]);
  await screen.findByText("2 changes awaiting blockchain confirmation");
  await act(async () => reject(Error("Receipt mismatch")));
  await waitFor(() => expect(screen.queryByText("Pushing...")).toBeNull());
  expect(screen.getByRole("alert")).toHaveTextContent("Receipt mismatch");
  expect(await index.readPending()).toHaveLength(2);
  expect(publishToBrowser).toHaveBeenCalledTimes(1);
});
