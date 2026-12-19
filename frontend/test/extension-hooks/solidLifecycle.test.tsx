import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

it.each([false, true])("returns camera focus after denial unless focus moved (%s)", async moved => {
  const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  const foreground = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  let deny!: () => void;
  const getUserMedia = () => new Promise((_, reject) => { deny = () => reject(new DOMException("Denied", "NotAllowedError")); });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  const next = document.body.appendChild(document.createElement("button"));
  try {
    renderSolid(() => QrScanner({ onRead: vi.fn() }));
    button("Camera").focus();
    click("Camera");
    if (moved) next.focus();
    deny();
    expect(await screen.findByRole("alert")).toHaveTextContent("Scan stopped");
    await waitFor(() => expect(moved ? next : button("Camera")).toHaveFocus());
  } finally {
    next.remove();
    foreground.mockRestore();
    if (original) Object.defineProperty(navigator, "mediaDevices", original);
    else Reflect.deleteProperty(navigator, "mediaDevices");
  }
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

it("stops every capture track on timeout and discards a late media grant after retry", async () => {
  const onRead = vi.fn(), stop = vi.fn(), stopSecond = vi.fn(), lateStop = vi.fn();
  const track = Object.assign(new EventTarget(), { stop });
  const stream = { getTracks: () => [track, { stop: stopSecond }], getVideoTracks: () => [track] };
  const getDisplayMedia = vi.fn().mockResolvedValue(stream);
  let grant!: () => void;
  const getUserMedia = () => new Promise(resolve => {
    grant = () => resolve({ getTracks: () => [{ stop: lateStop }] });
  });
  Object.assign(navigator, { mediaDevices: { getDisplayMedia, getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => new Promise(() => {}));
  const view = renderSolid(() => QrScanner({ onRead }));
  const video = view.container.querySelector("video")!;
  vi.useFakeTimers();
  try {
    click("Camera");
    click("Cancel scan");
    click("Scan tab");
    await act(async () => grant());
    expect(lateStop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBe(stream);
    await act(async () => vi.advanceTimersByTimeAsync(45000));
    expect(stop).toHaveBeenCalledOnce();
    expect(stopSecond).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Scan stopped");
    expect(onRead).not.toHaveBeenCalled();
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

it.each(["cancel", "unmount"])("releases an image decoded after %s without delivering a QR", async action => {
  let finish!: () => void;
  const close = vi.fn(), onRead = vi.fn();
  const decode = vi.fn(() => new Promise(resolve => { finish = () => resolve({ close }); }));
  vi.stubGlobal("createImageBitmap", decode);
  const view = renderSolid(() => QrScanner({ onRead }));
  const file = new File(["synthetic"], "setup.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Choose QR image"), { target: { files: [file] } });
  expect(decode).toHaveBeenCalledWith(file);
  if (action === "cancel") click("Cancel scan");
  else view.unmount();
  await act(async () => finish());
  expect(close).toHaveBeenCalledOnce();
  expect(onRead).not.toHaveBeenCalled();
});
