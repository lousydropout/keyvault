import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { local, storage } from "./vaultFixture";
import { indexLogin } from "@/utils/loginIndex";
import { renderSolid, changeField as change } from "./solidFixture";
import { AuthenticatorCode } from "@/side_panel/otp.solid";
import { Editor } from "./otpFixture.solid";
import { createSignal, flush } from "solid-js";
import { basePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { closeVault, resumeVault, reveal, unlockVault } from "@/utils/localVault";
import { parseOtp } from "@/utils/otp";

const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const login = { ...basePasswordCred, id: 1, timestamp: 1, username: "demo", otp: parseOtp(secret, "hotp") };
const button = (name: string) => screen.getByRole("button", { name });
function showCode(initial: Awaited<ReturnType<typeof indexLogin>>) {
  const [cred, setCred] = createSignal(initial);
  const view = renderSolid(() => AuthenticatorCode({ get cred() { return cred(); } }));
  return { ...view, update(next: typeof initial) { setCred(next); flush(); } };
}

it("keeps a saved setup key out of the form and supports removal and undo", () => {
  const view = renderSolid(() => Editor(login.otp));
  expect(view.container.innerHTML).not.toContain(secret);
  expect(screen.getByLabelText("Authenticator")).toHaveValue("");
  fireEvent.click(button("Remove"));
  expect(screen.queryByLabelText("Authenticator")).toBeNull();
  expect(button("Save without code")).toBeEnabled();
  fireEvent.click(button("Undo"));
  expect(screen.getByText(/Next counter 0/)).toBeVisible();
  expect(button("Save code")).toBeEnabled();
});

it("rejects invalid replacement keys without exposing them and restores the original on clear", () => {
  renderSolid(() => Editor(login.otp));
  change("Authenticator", "invalid!");
  expect(screen.getByRole("alert")).not.toHaveTextContent("invalid!");
  expect(screen.getByLabelText("Authenticator")).toHaveAccessibleDescription(/valid Base32/);
  expect(button("Save code")).toBeDisabled();
  change("Authenticator", "");
  expect(screen.getByLabelText("Authenticator")).not.toHaveAttribute("aria-describedby");
  expect(button("Save code")).toBeEnabled();
  expect(screen.getByText(/Next counter 0/)).toBeVisible();
});

it("validates HOTP counters and switches to the URI settings for pasted links", () => {
  renderSolid(() => Editor());
  change("Authenticator", secret);
  change("Code type", "hotp");
  change("Next counter", "-1");
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByLabelText("Next counter")).toHaveAccessibleDescription(/counter/i);
  change("Next counter", "9007199254740993");
  expect(screen.getByLabelText("Next counter")).not.toHaveAttribute("aria-describedby");
  expect(screen.getByText(/Next counter 9007199254740993/)).toBeVisible();
  change("Authenticator", "otpauth://totp/test?secret=" + secret + "&period=60");
  expect(screen.queryByLabelText("Next counter")).toBeNull();
  expect(screen.queryByLabelText("Code type")).toBeNull();
  expect(screen.getByText(/TOTP .* 60 seconds/)).toBeVisible();
});

it("copies the current TOTP at the step boundary even before the next display tick", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(29_999);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  await unlockVault("create", "", "", "device");
  showCode(await indexLogin({ ...login, otp: parseOtp(secret) }));
  expect(await screen.findByText("755224")).toBeVisible();
  expect(screen.getByText("TOTP · 1s")).toBeVisible();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  now.mockReturnValue(30_000);
  fireEvent.click(button("Copy one-time code"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Copied"));
  expect(button("Copy one-time code")).toHaveAccessibleDescription("Copied · One-time code");
  expect(screen.getByRole("status")).not.toHaveTextContent(/\d/);
  expect(writeText).toHaveBeenCalledWith("287082");
  fireEvent(document, new Event("visibilitychange"));
  expect(await screen.findByText("287082")).toBeVisible();
  expect(screen.getByText("TOTP · 30s")).toBeVisible();
});

it("does not show an HOTP if reserving its next counter fails", async () => {
  local.pendingCreds = JSON.stringify([login]);
  await unlockVault("create", "", "", "device");
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  showCode(await indexLogin(login));
  fireEvent.click(button("Generate code"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not advance");
  expect(screen.queryByLabelText("Copy one-time code")).toBeNull();
  expect(await reveal("pendingCreds", local.pendingCreds)).toBe(JSON.stringify([login]));
});

it("shows an issued HOTP only for its saved revision and never advances on copy", async () => {
  local.pendingCreds = JSON.stringify([login]);
  await unlockVault("create", "", "", "device");
  const writeText = vi.fn().mockRejectedValueOnce(new Error("clipboard denied")).mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  const view = showCode(await indexLogin(login));
  fireEvent.click(button("Generate code"));
  expect(button("Saving…")).toBeDisabled();
  await screen.findByRole("button", { name: "Generate code" });
  const saved = local.pendingCreds;
  const rows: PasswordAdditionCred[] = JSON.parse(String(await reveal("pendingCreds", saved)));
  expect(rows).toHaveLength(2);
  expect(rows[1].otp).toMatchObject({ counter: "1" });
  expect(screen.queryByLabelText("Copy one-time code")).toBeNull();
  view.update(await indexLogin(rows[1]));
  expect(screen.getByText("755224")).toBeVisible();
  fireEvent.click(button("Copy one-time code"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Copy failed"));
  fireEvent.click(button("Copy one-time code"));
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenLastCalledWith("755224");
  expect(local.pendingCreds).toEqual(saved);
  view.update(await indexLogin({ ...rows[1], timestamp: rows[1].timestamp + 1 }));
  expect(screen.queryByLabelText("Copy one-time code")).toBeNull();
});

it("removes the previous TOTP when generation fails and retries at the next interval", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(29_999);
  await unlockVault("create", "", "", "device");
  showCode(await indexLogin({ ...login, otp: parseOtp(secret) }));
  expect(await screen.findByText("755224")).toBeVisible();
  vi.spyOn(crypto.subtle, "sign").mockRejectedValueOnce(new Error("unavailable"));
  now.mockReturnValue(30_000);
  fireEvent(document, new Event("visibilitychange"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Code unavailable");
  expect(screen.queryByText("755224")).toBeNull();
  expect(screen.queryByLabelText("Copy one-time code")).toBeNull();
  now.mockReturnValue(60_000);
  fireEvent(document, new Event("visibilitychange"));
  expect(await screen.findByText("359152")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["lock", "unmount"])("cancels a delayed code copy after %s", async action => {
  const writeText = vi.fn();
  Object.assign(navigator, { clipboard: { writeText } });
  await unlockVault("create", "", "", "device");
  const view = showCode(await indexLogin({ ...login, otp: parseOtp(secret) }));
  const copy = await screen.findByRole("button", { name: "Copy one-time code" });
  let signal!: () => void;
  let finish!: (signature: ArrayBuffer) => void;
  const started = new Promise<void>(resolve => { signal = resolve; });
  const signature = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  vi.spyOn(crypto.subtle, "sign").mockImplementationOnce(() => {
    signal();
    return signature;
  });
  fireEvent.click(copy);
  await started;
  if (action === "lock") closeVault();
  else view.unmount();
  finish(new ArrayBuffer(20));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(writeText).not.toHaveBeenCalled();
});

it("reserves an HOTP only once when two panels issue from the same revision", async () => {
  local.pendingCreds = JSON.stringify([login]);
  await unlockVault("create", "", "", "device");
  const summary = await indexLogin(login);
  const panels = [showCode(summary), showCode(summary)];
  for (const panel of panels) fireEvent.click(panel.getByRole("button", { name: "Generate code" }));
  await screen.findByRole("alert");
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Generate code" })).toHaveLength(2));
  const rows: PasswordAdditionCred[] = JSON.parse(String(await reveal("pendingCreds", local.pendingCreds)));
  expect(rows).toHaveLength(2);
  expect(rows[1].otp).toMatchObject({ type: "hotp", counter: "1" });
  const saved = await indexLogin(rows[1]);
  for (const panel of panels) panel.update(saved);
  expect(screen.getAllByText("755224")).toHaveLength(1);
  expect(screen.getAllByLabelText("Copy one-time code")).toHaveLength(1);
  expect(screen.getByRole("alert")).toHaveTextContent("Could not advance");
});

it.each(["unmount", "lock and unlock"])("discards an unfinished HOTP before reserving a counter after %s", async action => {
  local.pendingCreds = JSON.stringify([login]);
  await unlockVault("create", "", "", "device");
  const view = showCode(await indexLogin(login));
  const before = local.pendingCreds;
  let finish!: (signature: ArrayBuffer) => void;
  const signing = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  const sign = vi.spyOn(crypto.subtle, "sign").mockReturnValueOnce(signing);
  fireEvent.click(button("Generate code"));
  await waitFor(() => expect(sign).toHaveBeenCalledOnce());
  if (action === "unmount") view.unmount();
  else {
    closeVault();
    expect(await resumeVault()).toBe("open");
  }
  const writes = vi.spyOn(storage.local, "set");
  finish(new ArrayBuffer(20));
  await new Promise(resolve => setTimeout(resolve, 0));
  // Drain the same storage lock used for reserving the next counter.
  await navigator.locks.request("keyvault:storage:local:credsByUrl", async () => {});
  expect(writes).not.toHaveBeenCalled();
  expect(local.pendingCreds).toEqual(before);
  expect(screen.queryByLabelText("Copy one-time code")).toBeNull();
});
