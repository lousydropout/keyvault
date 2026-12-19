import { flush } from "solid-js";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { alice, bob, button, change, click, origin, passkey, startVault } from "./panelFixture";
import { local, storage } from "./vaultFixture";
import { renderSolid } from "./solidFixture";
import { PasskeyDialog } from "@/side_panel/PasskeyDialog.solid";
import { PasskeyControl } from "@/side_panel/PasskeyControl.solid";
import { PasskeySettings } from "@/side_panel/passkeys";
import { type PasskeyRequest } from "@/utils/passkeys";
import { closeVault, resumeVault } from "@/utils/localVault";

const get: PasskeyRequest = { kind: "get", origin, rpId: passkey.rpId, challenge: "A".repeat(43), ids: [] };
const create: PasskeyRequest = { ...get, kind: "create", userHandle: "AQ", username: "alice", credProps: true };
const login = { ...alice, passkeys: [passkey] };
const approve = vi.fn(), cancel = vi.fn();

beforeEach(() => {
  approve.mockReset().mockResolvedValue(undefined);
  cancel.mockReset();
});

function prompt(request: PasskeyRequest) {
  return renderSolid(() => PasskeyDialog({ request, approve, cancel }));
}

it("only suggests same-origin logins for registration and preselects a matching name", async () => {
  await startVault([alice, bob]);
  prompt(create);
  expect(await screen.findByRole("combobox")).toHaveValue(String(alice.id));
  expect(screen.queryByRole("option", { name: "bob" })).toBeNull();
  expect(approve).not.toHaveBeenCalled();
  click("Save passkey");
  expect(approve).toHaveBeenCalledWith("", String(alice.id), expect.objectContaining({ id: alice.id }));
  expect(approve.mock.calls[0][2]).not.toHaveProperty("password");
});

it("can save separately instead of attaching to an existing login", async () => {
  await startVault([alice]);
  prompt(create);
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "new" } });
  click("Save passkey");
  expect(approve).toHaveBeenCalledWith("", "new", undefined);
});

it("refuses registration for an excluded credential", async () => {
  await startVault([login]);
  prompt({ ...create, ids: [passkey.id] });
  expect(await screen.findByRole("alert")).toHaveTextContent("already registered");
  expect(screen.queryByText("Save passkey")).toBeNull();
});

it("keeps unrelated accounts out of a constrained sign-in request", async () => {
  await startVault([login]);
  prompt({ ...get, ids: ["different"] });
  expect(await screen.findByRole("alert")).toHaveTextContent("No matching passkeys");
  expect(screen.queryByText("Sign in")).toBeNull();
  click("Use browser instead");
  expect(cancel).toHaveBeenCalledWith(true);
});

it("lets the owner select an account and blocks repeat submissions", async () => {
  const other = { ...passkey, id: "B".repeat(42) + "A", username: "other" };
  await startVault([{ ...login, passkeys: [passkey, other] }]);
  prompt(get);
  const account = await screen.findByRole("combobox");
  expect(screen.getByText(origin)).toBeVisible();
  fireEvent.change(account, { target: { value: other.id } });
  click("Sign in");
  expect(approve).toHaveBeenCalledWith("", other.id, undefined);
  expect(account).toBeDisabled();
  expect(button("Deny")).toBeDisabled();
  expect(button("Verifying…")).toBeDisabled();
});

it("keeps denial distinct from handing off to the browser", async () => {
  await startVault([login]);
  prompt(get);
  await screen.findByText("Sign in");
  click("Deny");
  expect(cancel).toHaveBeenCalledWith(false);
  expect(approve).not.toHaveBeenCalled();
});

it("does not present approval without a passphrase if verification is required", async () => {
  await startVault([login]);
  prompt({ ...get, requireVerification: true });
  expect(await screen.findByRole("alert")).toHaveTextContent("requires verification");
  expect(screen.queryByText("Sign in")).toBeNull();
  expect(button("Use browser instead")).toBeEnabled();
});

it("recovers from an approval failure without displaying a raw error", async () => {
  approve.mockRejectedValueOnce(Error("sensitive detail"));
  await startVault([login]);
  prompt(get);
  await screen.findByText("Sign in");
  click("Sign in");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not verify");
  expect(screen.queryByText(/sensitive detail/)).toBeNull();
  expect(screen.getByRole("combobox")).toHaveAccessibleDescription(/Check the selected account/);
  expect(screen.getByRole("alert")).not.toHaveTextContent(/passphrase/i);
  click("Sign in");
  expect(approve).toHaveBeenCalledTimes(2);
});

it("starts with popups on and remembers the panel-only preference after reopening", async () => {
  await startVault();
  const view = render(<PasskeySettings />);
  await screen.findByText("Panel + popup");
  expect(button("Passkeys")).toHaveAttribute("aria-expanded", "false");
  click("Passkeys");
  expect(screen.getByRole("switch")).toBeChecked();
  fireEvent.click(screen.getByRole("switch"));
  await waitFor(() => expect(local.passkeyPopup).toBe("false"));
  view.unmount();
  render(<PasskeySettings />);
  await screen.findByText("Panel only");
  click("Passkeys");
  expect(screen.getByRole("switch")).not.toBeChecked();
});

it("removes popup controls in manual and disabled modes", async () => {
  await startVault();
  render(<PasskeySettings />);
  await screen.findByText("Panel + popup");
  click("Passkeys");
  change(/Passkey prompts/, "manual");
  await screen.findByText(/Switching tabs/);
  expect(screen.queryByRole("switch")).toBeNull();
  change(/Passkey prompts/, "disabled");
  await screen.findByText(/Your browser handles passkeys/);
  expect(local.passkeyMode).toBe(JSON.stringify("disabled"));
});

it("reports a failed preference write", async () => {
  await startVault();
  render(<PasskeySettings />);
  await screen.findByText("Panel + popup");
  click("Passkeys");
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(Error("quota"));
  change(/Passkey prompts/, "disabled");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
});

async function connectPanel(active = vi.fn().mockResolvedValue(origin)) {
  local.passkeyMode = JSON.stringify("manual");
  const addListener = vi.fn(), disconnect = vi.fn();
  const postMessage = vi.fn();
  const connect = vi.fn(() => ({ postMessage, onMessage: { addListener }, onDisconnect: { addListener: vi.fn() }, disconnect }));
  vi.stubGlobal("chrome", { ...chrome, permissions: { getAll: async () => ({ origins: ["https://*/*"] }) }, tabs: { connect, query: async () => [{ id: 7 }], sendMessage: active } });
  renderSolid(() => PasskeyControl({ tabId: 7, origin, automatic: false }));
  await screen.findByText("Use passkeys on this tab");
  expect(connect).not.toHaveBeenCalled();
  click("Use passkeys on this tab");
  expect(connect).toHaveBeenCalledWith(7, { name: "keyvault-passkeys", frameId: 0 });
  const message = addListener.mock.calls[0][0];
  const send = (payload: object) => act(() => { message(payload); flush(); });
  send({ type: "ready", origin: bob.url });
  expect(screen.getByText("Connecting…")).toBeVisible();
  send({ type: "ready", origin });
  expect(screen.getByText(/Ready\. Create/)).toBeVisible();
  return { postMessage, disconnect, send };
}

it("manual mode requires a click, validates the ready origin and disconnects on Stop", async () => {
  await startVault();
  const { disconnect } = await connectPanel();
  click("Stop");
  expect(disconnect).toHaveBeenCalledOnce();
});


const id = "a".repeat(36);
const registration = { type: "request", id, options: { ...create, es256: true } };

it("refuses a request for a different relying party before opening a dialog", async () => {
  await startVault();
  const port = await connectPanel();
  port.send({ ...registration, options: { ...registration.options, rpId: "other.test" } });
  expect(screen.getByRole("alert")).toHaveTextContent("could not verify");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(port.postMessage).toHaveBeenCalledWith({ id });
});

it("dismisses only the cancelled request and never sends a cancelled approval", async () => {
  await startVault();
  const port = await connectPanel();
  port.send(registration);
  await screen.findByText("Save passkey");
  port.send({ type: "cancel", id: "b".repeat(36) });
  expect(button("Save passkey")).toBeVisible();
  port.send({ type: "cancel", id });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(port.postMessage).not.toHaveBeenCalled();
});

it("discards a late tab check when a canceled request ID has been reused", async () => {
  await startVault();
  let finish!: (site: string) => void;
  const active = vi.fn().mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }))
    .mockResolvedValue(origin);
  const port = await connectPanel(active);
  port.send(registration);
  await screen.findByText("Save passkey");
  click("Save passkey");
  await waitFor(() => expect(active).toHaveBeenCalledOnce());
  port.send({ type: "cancel", id });
  port.send(registration);
  await act(async () => finish(origin));
  expect(await screen.findByRole("button", { name: "Save passkey" })).toBeEnabled();
  expect(port.postMessage).not.toHaveBeenCalled();
  click("Deny");
  expect(port.postMessage).toHaveBeenCalledWith({ id, native: false });
});

it("rechecks the tab after key generation and before saving", async () => {
  await startVault();
  const active = vi.fn().mockResolvedValueOnce(origin).mockResolvedValue(bob.url);
  const port = await connectPanel(active);
  port.send(registration);
  await screen.findByText("Save passkey");
  click("Save passkey");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not verify");
  expect(active).toHaveBeenCalledTimes(2);
  expect(port.postMessage).not.toHaveBeenCalled();
  click("Deny");
  expect(port.postMessage).toHaveBeenCalledWith({ id, native: false });
  port.send({ type: "request", id: "c".repeat(36), options: get });
  expect(await screen.findByRole("alert")).toHaveTextContent("No matching passkeys");
});

it.each([true, false])("registers and signs through the panel (existing login: %s)", async attach => {
  await startVault(attach ? [alice] : []);
  const port = await connectPanel();
  port.send(registration);
  await screen.findByText("Save passkey");
  click("Save passkey");
  await waitFor(() => expect(port.postMessage).toHaveBeenCalledOnce());
  const saved = port.postMessage.mock.calls[0][0];
  expect(saved.id).toBe(id);
  expect(saved.response.id).toHaveLength(43);
  const next = "d".repeat(36);
  port.send({ type: "request", id: next, options: { ...get, ids: [saved.response.id] } });
  await screen.findByText("Sign in");
  expect(screen.getByRole("combobox")).toHaveValue(saved.response.id);
  click("Sign in");
  await waitFor(() => expect(port.postMessage).toHaveBeenCalledTimes(2));
  const signed = port.postMessage.mock.calls[1][0];
  expect(signed.id).toBe(next);
  expect(signed.response.id).toBe(saved.response.id);
  expect(signed.response.signature).toBeTruthy();
  expect(JSON.stringify(port.postMessage.mock.calls)).not.toMatch(/privateKey|mock-pass/);
});

it.each(["abort", "lock", "switch site"])("withholds an assertion if interrupted during signing by %s", async interruption => {
  await startVault([alice]);
  const active = vi.fn().mockResolvedValue(origin);
  const port = await connectPanel(active);
  port.send(registration);
  await screen.findByText("Save passkey");
  click("Save passkey");
  await waitFor(() => expect(port.postMessage).toHaveBeenCalledOnce());
  const key = port.postMessage.mock.calls[0][0].response.id;
  port.postMessage.mockClear();
  const request = { type: "request", id, options: { ...get, ids: [key] } };
  port.send(request);
  await screen.findByText("Sign in");
  const sign = crypto.subtle.sign.bind(crypto.subtle);
  let finish!: () => void;
  const deferred = new Promise<void>(resolve => { finish = resolve; });
  const signing = vi.spyOn(crypto.subtle, "sign").mockImplementationOnce(async (algorithm, key, data) => {
    const signature = await sign(algorithm, key, data);
    await deferred;
    return signature;
  });
  click("Sign in");
  await waitFor(() => expect(signing).toHaveBeenCalledOnce());
  if (interruption === "lock") {
    closeVault();
    expect(await resumeVault()).toBe("open");
  } else if (interruption === "abort") {
    port.send({ type: "cancel", id });
    port.send(request);
  } else {
    active.mockResolvedValue(bob.url);
  }
  finish();
  if (interruption === "abort") {
    await waitFor(() => expect(button("Sign in")).toBeEnabled());
  } else {
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not verify");
  }
  expect(port.postMessage).not.toHaveBeenCalled();
  click("Deny");
  expect(port.postMessage.mock.calls).toEqual([[{ id, native: false }]]);
});
