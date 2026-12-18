import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { local, permission, storage } from "./vaultFixture";
import { VaultGate } from "@/side_panel/VaultGate";
import { HEADER } from "@/utils/localVault";

it("discards a screen lock permission grant that arrives after setup was interrupted", async () => {
  let finish!: (value: boolean) => void;
  const request = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  vi.stubGlobal("chrome", { ...chrome, permissions: { contains: permission, request, remove: vi.fn() }, storage });
  vi.stubGlobal("BroadcastChannel", class { close() {} postMessage() {} });
  render(<VaultGate><p>Open dashboard</p></VaultGate>);
  await screen.findByRole("heading", { name: "Protect this browser" });
  fireEvent.change(screen.getByLabelText("Ask for passphrase"), { target: { value: "screen" } });
  for (const label of ["New passphrase", "Confirm passphrase"]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: "mock passphrase for a test" } });
  }
  fireEvent.click(screen.getByLabelText("I saved my recovery code"));
  const submit = screen.getByRole("button", { name: "Encrypt local vault" });
  fireEvent.submit(submit.closest("form")!);
  expect(request).toHaveBeenCalledOnce();
  expect(submit).toBeDisabled();
  act(() => { window.dispatchEvent(new Event("keyvault-lock")); });
  await act(async () => finish(true));
  expect(local[HEADER]).toBeUndefined();
  expect(screen.queryByText("Open dashboard")).toBeNull();
  expect(submit).toBeEnabled();
});
