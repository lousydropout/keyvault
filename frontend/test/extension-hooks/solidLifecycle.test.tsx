import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { button, click, startVault } from "./panelFixture";
import { renderSolid } from "./solidFixture";
import { SensitiveExport } from "@/components/SensitiveExport";
import { QrScanner } from "@/components/QrScanner.solid";

it.each(["cancel", "unmount"])("discards a prepared download after %s", async action => {
  await startVault();
  const release = vi.fn();
  let finish!: () => void;
  const prepare = vi.fn(() => new Promise<() => void>(resolve => { finish = () => resolve(release); }));
  const view = render(<SensitiveExport prepare={prepare} />);
  click("Download vault backup");
  click("Confirm download");
  expect(prepare).toHaveBeenCalledOnce();
  expect(button("Checking…")).toBeDisabled();
  if (action === "cancel") click("Cancel export");
  else view.unmount();
  await act(async () => finish());
  expect(release).not.toHaveBeenCalled();
  if (action === "cancel") expect(button("Download vault backup")).toBeEnabled();
});

it("keeps one confirmation open across updates and uses the latest download handler", async () => {
  await startVault();
  const previous = vi.fn(), current = vi.fn();
  const view = render(<SensitiveExport download={previous} />);
  click("Download vault backup");
  const confirm = button("Confirm download");
  view.rerender(<SensitiveExport download={current} />);
  expect(button("Confirm download")).toBe(confirm);
  click("Confirm download");
  await waitFor(() => expect(current).toHaveBeenCalledOnce());
  expect(previous).not.toHaveBeenCalled();
  expect(await screen.findByRole("button", { name: "Download vault backup" })).toBeEnabled();
});

it.each(["cancel", "unmount"])("stops a camera stream granted after %s", async action => {
  const stop = vi.fn(), onRead = vi.fn();
  let grant!: () => void;
  const getUserMedia = vi.fn(() => new Promise(resolve => {
    grant = () => resolve({ getTracks: () => [{ stop }] });
  }));
  const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  try {
    const view = renderSolid(() => QrScanner({ onRead }));
    click("Camera");
    expect(getUserMedia).toHaveBeenCalledOnce();
    if (action === "cancel") click("Cancel scan");
    else view.unmount();
    await act(async () => grant());
    expect(stop).toHaveBeenCalledOnce();
    expect(onRead).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(navigator, "mediaDevices", original);
    else Reflect.deleteProperty(navigator, "mediaDevices");
  }
});
