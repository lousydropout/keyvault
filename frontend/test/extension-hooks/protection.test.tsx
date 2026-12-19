import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { local, permission } from "./vaultFixture";
import { renderSolid } from "./solidFixture";
import { createSignal, flush } from "solid-js";
import { ProtectionSettings } from "@/components/Protection";
import { ProtectionChoice, type ChoiceProps, releaseLockAccess, requestLockAccess } from "@/components/Protection.solid";
import { HEADER, newRecoveryCode, unlockVault, vaultFrequency } from "@/utils/localVault";
import { intervals } from "@/utils/unlockPolicy";

const button = (name: string) => screen.getByRole("button", { name });
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const password = "test vault passphrase";
function renderChoice(initial: ChoiceProps["value"], change: ChoiceProps["change"]) {
  const [value, update] = createSignal(initial);
  renderSolid(() => ProtectionChoice({ get value() { return value(); }, change, disabled: false }));
  return (next: ChoiceProps["value"]) => { update(next); flush(); };
}

function permissions() {
  const request = vi.fn(async () => false);
  const remove = vi.fn(async () => true);
  vi.stubGlobal("chrome", { permissions: { request, remove, contains: permission }, storage: {
    local: { get: async () => local },
  } });
  return { request, remove };
}

it("offers every supported interval in Chrome and explains persistence before opting in", () => {
  const onChange = vi.fn();
  const view = renderChoice("idle", onChange);
  expect(screen.getByLabelText("Ask for passphrase")).toHaveValue("idle");
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(Object.values(intervals));
  change("Ask for passphrase", "month");
  expect(onChange).toHaveBeenCalledWith("month");
  view("month");
  expect(screen.getByText(/saves a key on disk/)).toBeInTheDocument();
  view("screen");
  expect(screen.getByText(/idle permission/)).toBeInTheDocument();
});

it("requires explicit acknowledgment for automatically opening a vault", () => {
  renderChoice("device", vi.fn());
  expect(screen.getByText(/Anyone using this browser profile/)).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).toBeNull();
  const check = screen.getByRole("checkbox");
  expect(check).toBeRequired();
  expect(check).not.toBeChecked();
  expect(check).toBeInvalid();
  fireEvent.click(check);
  expect(check).toBeValid();
});

it("requests Chrome idle access only for lock detection and keeps it while in use", async () => {
  const { request, remove } = permissions();
  for (const choice of ["idle", "hour", "day", "week", "month", "device", "browser"] as const)
    expect(await requestLockAccess(choice)).toBe(true);
  expect(request).not.toHaveBeenCalled();
  expect(await requestLockAccess("screen")).toBe(false);
  expect(request).toHaveBeenCalledWith({ permissions: ["idle"] });
  local[HEADER] = { frequency: "screen" };
  await releaseLockAccess();
  expect(remove).not.toHaveBeenCalled();
  delete local[HEADER];
  await releaseLockAccess();
  expect(remove).toHaveBeenCalledWith({ permissions: ["idle"] });
});

it("leaves protection unchanged when the user denies the requested permission", async () => {
  const { request } = permissions();
  await unlockVault("create", password, newRecoveryCode(), "browser");
  const previous = structuredClone(local);
  render(<ProtectionSettings />);
  fireEvent.click(button("Change protection"));
  change("Ask for passphrase", "screen");
  change("Current passphrase", password);
  fireEvent.click(button("Save protection"));
  expect(await screen.findByRole("alert")).toHaveTextContent("choose a different interval");
  expect(request).toHaveBeenCalledTimes(1);
  expect(vaultFrequency()).toBe("browser");
  expect(local).toEqual(previous);
});

it("does not remove protection with an incorrect passphrase and clears the field on cancel", async () => {
  await unlockVault("create", password, newRecoveryCode());
  render(<ProtectionSettings />);
  fireEvent.click(button("Change protection"));
  expect(button("Save protection")).toBeDisabled();
  fireEvent.click(button("No passphrase"));
  fireEvent.click(screen.getByRole("checkbox"));
  change("Current passphrase", "incorrect");
  fireEvent.click(button("Remove passphrase"));
  expect(await screen.findByRole("alert", {}, { timeout: 5000 })).toHaveTextContent("Could not save");
  fireEvent.click(button("Cancel"));
  fireEvent.click(button("Change protection"));
  change("Ask for passphrase", "day");
  expect(screen.getByLabelText("Current passphrase")).toHaveValue("");
  expect(vaultFrequency()).toBe("idle");
});

it("validates matching passphrases and lets a device-only profile add protection", async () => {
  await unlockVault("create", "", "", "device");
  render(<ProtectionSettings />);
  fireEvent.click(button("Add passphrase"));
  expect(screen.getByLabelText("Ask for passphrase")).toHaveValue("idle");
  change("New passphrase", password);
  change("Confirm passphrase", password + " typo");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button("Save protection"));
  expect(screen.getByRole("alert")).toHaveTextContent("do not match");
  expect(vaultFrequency()).toBe("device");
  change("Confirm passphrase", password);
  change("Ask for passphrase", "day");
  fireEvent.click(button("Save protection"));
  await waitFor(() => expect(button("Change protection")).toBeVisible(), { timeout: 5000 });
  expect(vaultFrequency()).toBe("day");
  expect(screen.queryByLabelText("New passphrase")).toBeNull();
});

it("returns to idle locking after leaving automatic access and preserves an active choice", () => {
  const change = vi.fn();
  const view = renderChoice("device", change);
  fireEvent.click(button("Passphrase"));
  expect(change).toHaveBeenCalledWith("idle");
  view("week");
  fireEvent.click(button("Passphrase"));
  expect(change).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Ask for passphrase")).toHaveValue("week");
});

it("ignores a lock permission grant after leaving the protection form", async () => {
  const { request, remove } = permissions();
  let grant!: () => void;
  request.mockImplementationOnce(() => new Promise<boolean>(resolve => { grant = () => resolve(true); }));
  await unlockVault("create", password, newRecoveryCode(), "browser");
  const previous = structuredClone(local);
  const view = render(<ProtectionSettings />);
  fireEvent.click(button("Change protection"));
  change("Ask for passphrase", "screen");
  change("Current passphrase", password);
  fireEvent.click(button("Save protection"));
  expect(request).toHaveBeenCalledOnce();
  view.unmount();
  grant();
  await waitFor(() => expect(remove).toHaveBeenCalledWith({ permissions: ["idle"] }));
  expect(vaultFrequency()).toBe("browser");
  expect(local).toEqual(previous);
});
