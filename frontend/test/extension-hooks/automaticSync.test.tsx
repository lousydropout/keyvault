import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { local } from "./vaultFixture";
import { alice, button, click, startVault } from "./panelFixture";
import { changeField } from "./solidFixture";
import { SolidScreen } from "@/components/SolidScreen";
import { mountAutomaticSync } from "@/components/AutomaticSync.solid";
import { syncBrowser, type Connection } from "@/sync/browserSync";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import { closeVault, protect } from "@/utils/localVault";

vi.mock("@/sync/browserSync", async importOriginal => ({
  ...await importOriginal<typeof import("@/sync/browserSync")>(),
  syncBrowser: vi.fn(),
}));

const wallet = "0x" + "a".repeat(40);
const endpoint = "https://example.test/sync";
const ok = { offline: false, conflicts: [], verified: true, count: undefined };
const page = () => Response.json({ records: [], more: false, cursor: null });

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(syncBrowser).mockReset();
});

async function setup(connected = false, mirror?: string) {
  await startVault();
  const keys = await openVaultKeys(await createVaultBackup());
  if (mirror) local.syncJournalV1 = await protect("syncJournalV1", JSON.stringify({ mirror, cursor: "previous" }));
  const connection: Connection | null = connected ? { wallet, endpoint, vault: keys.scope.vault } : null;
  const props = { keys, wallet, history: [], pending: { count: 1 }, chainId: null, connection,
    save: vi.fn(async () => {}), report: vi.fn(), refresh: vi.fn(async () => {}), visible: true };
  const element = (changes: Partial<typeof props>) => <SolidScreen mount={mountAutomaticSync} props={{ ...props, ...changes }} />;
  const view = render(element({}));
  click("Automatic sync");
  if (!connected) click("Set up automatic sync");
  return { ...view, props, update: (changes: Partial<typeof props>) => view.rerender(element(changes)) };
}

it("saves only after checking the selected server and permits retry", async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(page());
  vi.stubGlobal("fetch", request);
  const { props } = await setup();
  await screen.findByText("Existing server");
  click("Existing server");
  changeField("Sync server URL", "http://example.test/sync");
  click("Enable sync");
  await screen.findByText(/Use an HTTPS/);
  expect(request).not.toHaveBeenCalled();
  changeField("Sync server URL", endpoint);
  click("Enable sync");
  await screen.findByText(/Still off/);
  expect(props.save).not.toHaveBeenCalled();
  click("Enable sync");
  await waitFor(() => expect(props.save).toHaveBeenCalledWith({ endpoint, wallet, vault: props.keys.scope.vault }));
});

it.each(["collapse", "hide", "lock"])("discards a late server check on %s", async action => {
  let finish!: (value: Response) => void;
  const response = new Promise<Response>(resolve => { finish = resolve; });
  const request = vi.fn(() => response);
  vi.stubGlobal("fetch", request);
  const { props, update } = await setup();
  await screen.findByText("Existing server");
  click("Existing server");
  changeField("Sync server URL", endpoint);
  click("Enable sync");
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  if (action === "collapse") click("Automatic sync");
  if (action === "hide") update({ visible: false });
  if (action === "lock") closeVault();
  finish(page());
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(props.save).not.toHaveBeenCalled();
});

it("keeps a previously used destination pinned to its wallet", async () => {
  await setup(false, JSON.stringify([endpoint, "other-wallet", "personal"]));
  await screen.findByText(endpoint);
  expect(button("Enable sync")).toBeDisabled();
  expect(screen.queryByText("Existing server")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("original wallet");
});

it("fails closed if the saved destination cannot be parsed", async () => {
  await setup(false, "broken");
  await screen.findByText(/Could not read the saved sync destination/);
  expect(screen.queryByText("Enable sync")).toBeNull();
});

it("keeps polling across tabs, debounces same-count changes and stops when disconnected", async () => {
  vi.mocked(syncBrowser).mockResolvedValue(ok);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const { props, update } = await setup(true);
  await vi.advanceTimersByTimeAsync(200);
  update({ visible: false });
  await vi.advanceTimersByTimeAsync(100);
  expect(syncBrowser).toHaveBeenCalledOnce();
  update({ pending: { count: 1 } });
  await vi.advanceTimersByTimeAsync(500);
  const pending = { count: 1 };
  update({ pending });
  await vi.advanceTimersByTimeAsync(799);
  expect(syncBrowser).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(syncBrowser).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(60000);
  expect(syncBrowser).toHaveBeenCalledTimes(3);
  update({ pending, connection: null });
  await vi.advanceTimersByTimeAsync(61000);
  window.dispatchEvent(new Event("online"));
  expect(syncBrowser).toHaveBeenCalledTimes(3);
  expect(props.report).toHaveBeenLastCalledWith(false);
});

it("coalesces repeated wake events and ignores the result after disposal", async () => {
  let finish!: (value: typeof ok) => void;
  const running = new Promise<typeof ok>(resolve => { finish = resolve; });
  vi.mocked(syncBrowser).mockReturnValueOnce(running).mockResolvedValue(ok);
  const { unmount, props } = await setup(true);
  click("Sync now");
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("online"));
  expect(syncBrowser).toHaveBeenCalledOnce();
  finish(ok);
  await waitFor(() => expect(syncBrowser).toHaveBeenCalledTimes(2));
  expect(props.report).toHaveBeenLastCalledWith(false);
  const active = vi.mocked(syncBrowser).mock.calls[1][5];
  unmount();
  expect(active()).toBe(false);
  window.dispatchEvent(new Event("online"));
  expect(syncBrowser).toHaveBeenCalledTimes(2);
});

it("requires an explicit version choice before clearing the conflict", async () => {
  const conflict = { item: "one", heads: ["first", "second"], choices: [alice, { ...alice, username: "other" }] };
  vi.mocked(syncBrowser).mockResolvedValueOnce({ ...ok, conflicts: [conflict] }).mockResolvedValue(ok);
  const { props } = await setup(true);
  click("Sync now");
  await screen.findByText(/Conflicting edits/);
  expect(props.report).toHaveBeenLastCalledWith(true);
  expect(screen.queryByText(/mock-pass/)).toBeNull();
  screen.getAllByText("Keep this version")[1].click();
  await waitFor(() => expect(props.report).toHaveBeenLastCalledWith(false));
  expect(vi.mocked(syncBrowser).mock.calls[1][6]).toEqual({ conflict, index: 1 });
  click("Turn off");
  expect(props.save).toHaveBeenCalledWith(null);
});
