import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { astar, base } from "viem/chains";
import { local, storage } from "./vaultFixture";
import { click, button, startVault } from "./panelFixture";
import { changeField } from "./solidFixture";
import { SolidScreen } from "@/components/SolidScreen";
import { mountWalletSetup } from "@/side_panel/walletSetup.solid";
import { DASHBOARD, SETUP_ENCRYPTION_KEY, WELCOME } from "@/constants/steps";
import { createVaultBackup } from "@/sync/vaultKeys";
import { closeVault, protect, reveal } from "@/utils/localVault";
import { discoverAccounts, type ChainAccountInfo } from "@/utils/discoverAccounts";

vi.mock("@/utils/discoverAccounts", () => ({ discoverAccounts: vi.fn() }));

const wallet = "0x" + "a".repeat(40);
const networks = [
  { chainName: "Base", chainId: base.id, numEntries: 14 },
  { chainName: "Astar", chainId: astar.id, numEntries: 4 },
];
const found = (accounts: ChainAccountInfo[]) => ({
  accounts, allChains: accounts.map(row => ({ ...row, status: "found" as const })), errors: [],
});

async function setup(step = SETUP_ENCRYPTION_KEY) {
  await startVault();
  local.step = JSON.stringify(step);
  if (step !== WELCOME) local.pubkey = JSON.stringify(wallet);
  const props = { step, onCloud: vi.fn(), onGitHub: vi.fn(), onRestore: vi.fn() };
  return { ...render(<SolidScreen mount={mountWalletSetup} props={props} />), props };
}

it("offers each storage path, validates a wallet and supports canceling confirmation", async () => {
  const { props } = await setup(WELCOME);
  await screen.findByText("Choose your storage");
  click("Use GitHub");
  click("Use S3");
  click("Restore from connections file");
  for (const action of [props.onCloud, props.onGitHub, props.onRestore]) expect(action).toHaveBeenCalledOnce();
  changeField("Wallet address", "bad");
  click("Confirm");
  expect(screen.getByRole("alert").textContent).toContain("valid wallet");
  changeField("Wallet address", " " + wallet + " ");
  click("Confirm");
  await screen.findByText(wallet);
  click("Cancel");
  await screen.findByText("Choose your storage");
  changeField("Wallet address", wallet);
  click("Confirm");
  await screen.findByText(wallet);
  click("Continue");
  await waitFor(() => expect(local.step).toBe(JSON.stringify(SETUP_ENCRYPTION_KEY)));
  expect(local.pubkey).toBe(JSON.stringify(wallet));
});

it("imports into the selected network even when a disabled network has more entries", async () => {
  vi.mocked(discoverAccounts).mockResolvedValueOnce(found(networks));
  await setup();
  await screen.findByText("Enable Chains");
  fireEvent.click(screen.getByLabelText(/Base/));
  fireEvent.click(screen.getByLabelText(/Astar/));
  expect(button("Continue")).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Astar/));
  click("Continue");
  expect(screen.getByText("Using Astar")).toBeTruthy();
  click("Import vault backup");
  changeField(/Or paste/, "{");
  click("Import key");
  await screen.findByText("Invalid JSON format");
  expect(local.enabledChainIds).toBeUndefined();
  expect(local.jwk).toBeUndefined();
  const key = await createVaultBackup();
  changeField(/Or paste/, JSON.stringify(key));
  click("Import key");
  await waitFor(() => expect(local.step).toBe(JSON.stringify(DASHBOARD)));
  expect(local.chainId).toBe(String(astar.id));
  expect(local.numEntries).toBe("4");
  expect(local.enabledChainIds).toBe(JSON.stringify([astar.id]));
  expect(await reveal("jwk", local.jwk)).toBe(JSON.stringify(key));
});

it("retries failed discovery and lets the user change wallets without modifying chain settings", async () => {
  vi.mocked(discoverAccounts).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(found(networks.slice(0, 1)));
  await setup();
  await screen.findByText("Retry");
  click("Retry");
  await screen.findByText("Using Base");
  click("Import vault backup");
  click(/Back/);
  click(/Use a different wallet/);
  await waitFor(() => expect(local.step).toBe(JSON.stringify(WELCOME)));
  expect(local.pubkey).toBe('""');
  expect(local.chainId).toBeUndefined();
});

it("resets the count and switches the source only on completion", async () => {
  vi.mocked(discoverAccounts).mockResolvedValueOnce(found(networks.slice(0, 1)));
  await setup();
  await screen.findByText("Using Base");
  click("Reset account");
  click("Generate new vault key");
  await screen.findByText("Done with setup");
  expect(local.chainId).toBeUndefined();
  click("Done with setup");
  await waitFor(() => expect(local.step).toBe(JSON.stringify(DASHBOARD)));
  expect(local.chainId).toBe(String(base.id));
  expect(local.numEntries).toBe("0");
  expect(await reveal("credentials", local.credentials)).toBe("[]");
});

it.each(["close", "lock", "wallet change"])("ignores a pending import after %s", async reason => {
  vi.mocked(discoverAccounts).mockResolvedValueOnce(found([]));
  const { unmount } = await setup();
  await screen.findByText("Import existing backup");
  click("Import existing backup");
  const key = await createVaultBackup();
  let finish!: (value: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  const file = { size: 100, text: vi.fn(() => pending) };
  fireEvent.change(screen.getByLabelText(/Select your vault backup/), { target: { files: [file] } });
  expect(file.text).toHaveBeenCalledOnce();
  if (reason === "close") unmount();
  if (reason === "lock") closeVault();
  if (reason === "wallet change") await storage.local.set({ pubkey: JSON.stringify("0x" + "b".repeat(40)) });
  finish(JSON.stringify(key));
  await new Promise(resolve => setTimeout(resolve, 25));
  expect(local.jwk).toBeUndefined();
  expect(local.step).toBe(JSON.stringify(SETUP_ENCRYPTION_KEY));
});

it("keeps a key saved in another panel while the selected file was opening", async () => {
  vi.mocked(discoverAccounts).mockResolvedValueOnce(found([]));
  const { unmount } = await setup();
  await screen.findByText("Import existing backup");
  click("Import existing backup");
  const candidate = await createVaultBackup();
  const other = await createVaultBackup();
  const file = { size: 100, text: async () => {
    await storage.local.set({ jwk: await protect("jwk", JSON.stringify(other)) });
    return JSON.stringify(candidate);
  } };
  fireEvent.change(screen.getByLabelText(/Select your vault backup/), { target: { files: [file] } });
  await screen.findByText(/Setup changed in another panel/);
  unmount();
  expect(await reveal("jwk", local.jwk)).toBe(JSON.stringify(other));
  expect(local.step).toBe(JSON.stringify(SETUP_ENCRYPTION_KEY));
});

it.each([false, true])("does not treat failed discovery as an empty wallet (partial = %s)", async partial => {
  vi.mocked(discoverAccounts).mockReset();
  const unavailable = { ...networks[0], numEntries: 0, error: "offline" };
  vi.mocked(discoverAccounts).mockResolvedValueOnce({
    accounts: [], errors: [unavailable],
    allChains: [
      { ...unavailable, status: "error" },
      ...(partial ? [{ ...networks[1], status: "not_found" as const, numEntries: 0 }] : []),
    ],
  }).mockResolvedValueOnce(found(networks.slice(0, 1)));
  await setup();
  await screen.findByText(/networks were unavailable/);
  expect(screen.queryByText("No account was detected")).toBeNull();
  expect(screen.queryByText("Generate new vault key")).toBeNull();
  expect(button("Import existing backup")).toBeEnabled();
  click("Retry");
  await screen.findByText("Using Base");
  expect(local.jwk).toBeUndefined();
});
