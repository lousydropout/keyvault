import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { alice, bob, button, click, origin, passkey, startVault } from "./panelFixture";
import { local, session, storage } from "./vaultFixture";
import { changeField as change } from "./solidFixture";
import { AddCred, EditCred } from "@/side_panel/loginForm";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { CRED_TO_BE_EDITED, VIEW } from "@/constants/hookVariables";
import { protect } from "@/utils/localVault";
import { type PasswordAdditionCred } from "@/utils/credentials";
import { readPending } from "@/utils/loginIndex";
import { parseOtp } from "@/utils/otp";

vi.mock("@/hooks/useCurrentTab", () => ({ useCurrentTab: vi.fn() }));
beforeEach(() => { vi.mocked(useCurrentTab).mockReturnValue([{ id: 7, origin }, origin]); });

const seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const saved = () => waitFor(() => expect(session[VIEW]).toBe(JSON.stringify("Current Page")));
const password = () => screen.getByLabelText<HTMLInputElement>("Password");
async function edit(cred: PasswordAdditionCred, latest = cred) {
  await startVault([latest]);
  session[CRED_TO_BE_EDITED] = await protect(CRED_TO_BE_EDITED, JSON.stringify(cred));
  render(<EditCred />);
  await screen.findByRole("heading", { name: "Edit login" });
}

it("waits for the tab and starts with a masked password, then hides it again on blur", async () => {
  await startVault();
  vi.mocked(useCurrentTab).mockReturnValueOnce([undefined, null]);
  const view = render(<AddCred />);
  expect(screen.getByText(/Loading site/)).toBeVisible();
  view.rerender(<AddCred />);
  expect(screen.getByLabelText(/^Website/)).toHaveValue(origin);
  expect(password().value).toHaveLength(16);
  expect(password().type).toBe("password");
  click("Show password");
  expect(password().type).toBe("text");
  fireEvent.blur(window);
  expect(password().type).toBe("password");
  expect(button("Add credential")).toBeDisabled();
});

it("honors length and selected character sets and disables invalid generator configurations", async () => {
  await startVault();
  render(<AddCred />);
  click(/Generator options/);
  fireEvent.input(screen.getByRole("slider"), { target: { value: "24" } });
  change("Allowed symbols", "");
  expect(button("Generate")).toBeDisabled();
  for (const name of ["Lowercase", "Uppercase", "Symbols"]) fireEvent.click(screen.getByLabelText(name));
  click("Generate");
  expect(password().value).toMatch(/^\d{24}$/);
  fireEvent.click(screen.getByLabelText("Numbers"));
  expect(button("Generate")).toBeDisabled();
  click(/Generator options/);
  expect(screen.queryByRole("slider")).toBeNull();
});

it("allows an authenticator-only login but refuses a malformed secret or blank username", async () => {
  await startVault();
  render(<AddCred />);
  change("Password", "");
  change("Username", "   ");
  change("Authenticator", seed);
  expect(button("Add credential")).toBeDisabled();
  change("Username", "alice");
  change("Authenticator", "invalid!");
  expect(button("Add credential")).toBeDisabled();
  change("Authenticator", seed);
  click("Add credential");
  await saved();
  expect(await readPending()).toMatchObject([{ url: origin, username: "alice", password: "", otp: { secret: seed } }]);
  expect(JSON.stringify(local)).not.toContain(seed);
});

it("preserves edits on quota failure and saves exactly once on retry", async () => {
  await startVault();
  render(<AddCred />);
  change("Username", "alice");
  change("Notes", "private notes");
  const original = password().value;
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  click("Add credential");
  expect(await screen.findByRole("alert")).toHaveTextContent(/Could not save/);
  expect(password().value).toBe(original);
  expect(session[VIEW]).toBeUndefined();
  expect(await readPending()).toEqual([]);
  click("Add credential");
  await saved();
  expect(await readPending()).toMatchObject([{ username: "alice", description: "private notes", password: original }]);
  expect(JSON.stringify(local)).not.toContain(original);
});

it.each(["add", "edit"])("discards an interrupted %s before the pending queue is written", async mode => {
  await startVault([alice]);
  if (mode === "edit") session[CRED_TO_BE_EDITED] = await protect(CRED_TO_BE_EDITED, JSON.stringify(alice));
  const view = render(mode === "edit" ? <EditCred /> : <AddCred />);
  await screen.findByLabelText("Username");
  change("Username", "discarded-draft");
  // Let the editor prepare and seal the change, but hold the final vault lock.
  let resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  const lock = "keyvault:local-vault";
  const blocker = navigator.locks.request(lock, () => held);
  const requests = vi.spyOn(navigator.locks, "request");
  try {
    click(mode === "edit" ? "Update credential" : "Add credential");
    await waitFor(() => expect(requests).toHaveBeenCalledWith(lock, expect.any(Function)));
    view.unmount();
  } finally {
    resume();
    await blocker;
  }
  await navigator.locks.request("keyvault:storage:local:pendingCreds", () => {});
  expect(await readPending()).toEqual([alice]);
  expect(session[VIEW]).toBeUndefined();
});

it("prevents a second submission if returning to Vault fails after saving", async () => {
  await startVault();
  render(<AddCred />);
  change("Username", "alice");
  vi.spyOn(storage.session, "set").mockRejectedValueOnce(new Error("session unavailable"));
  click("Add credential");
  expect(await screen.findByRole("alert")).toHaveTextContent(/Saved. Open Vault/);
  expect(button(/Saving/)).toBeDisabled();
  expect(await readPending()).toHaveLength(1);
});

it("adds the current HTTPS site from Edit without replacing the primary or saving before Update", async () => {
  await edit(bob);
  click("Add this site");
  expect(screen.getByLabelText(/^Website/)).toHaveValue(bob.url);
  expect(screen.queryByRole("button", { name: "Add this site" })).toBeNull();
  expect(await readPending()).toHaveLength(1);
  click("Remove " + origin);
  click("Add this site");
  click("Update credential");
  await saved();
  expect((await readPending())[1]).toMatchObject({ url: bob.url, linkedSites: [origin] });
});

it("shows that the current AWS console is covered without adding a redundant address", async () => {
  const consoleSite = "https://us-east-1.console.aws.amazon.com";
  vi.mocked(useCurrentTab).mockReturnValue([{ id: 7, origin: consoleSite }, consoleSite]);
  await edit({ ...bob, url: "aws.amazon.com" });
  expect(screen.getByText(/already matches the current site/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add this site" })).toBeNull();
  expect(screen.getByLabelText(/^Website/)).toHaveValue("aws.amazon.com");
});

it("keeps HOTP state and a password-only account while changing the primary and linked sites", async () => {
  const otp = parseOtp(seed, "hotp", "18");
  const linked = "https://linked.test";
  await edit({ ...bob, username: "", otp, linkedSites: [linked] });
  expect(screen.getByLabelText("Authenticator")).toHaveValue("");
  expect(document.body.innerHTML).not.toContain(seed);
  click("Remove " + linked);
  click(/Replace website with/);
  expect(screen.getByLabelText(/^Website/)).toHaveValue(origin);
  click("Update credential");
  await saved();
  const rows = await readPending();
  expect(rows[1]).toMatchObject({ id: bob.id, url: origin, username: "", password: bob.password, otp });
  expect(rows[1]).not.toHaveProperty("linkedSites");
});

it("lets the user undo passkey removal and prevents saving an empty login", async () => {
  const key = { id: "one", rpId: "example.test", createdAt: 1, username: "alice",
    privateKey: "synthetic-private", userHandle: "synthetic-handle" };
  await edit({ ...alice, password: "", passkeys: [key] });
  expect(document.body.innerHTML).not.toContain(key.privateKey);
  click("Remove");
  expect(button("Update credential")).toBeDisabled();
  click("Undo");
  expect(button("Update credential")).toBeEnabled();
  click("Cancel");
  await saved();
  expect(await readPending()).toHaveLength(1);
});

it("preserves a newer login when the editor was opened on an earlier revision", async () => {
  const newer = { ...alice, timestamp: 2, username: "other-panel" };
  await edit(alice, newer);
  change("Username", "mine");
  click("Update credential");
  expect(await screen.findByRole("alert")).toHaveTextContent(/newer changes/);
  expect(await readPending()).toEqual([newer]);
  expect(screen.getByLabelText("Username")).toHaveValue("mine");
});

it("does not offer an empty edit form for a missing session record", async () => {
  await startVault();
  render(<EditCred />);
  expect(await screen.findByRole("alert")).toHaveTextContent(/Open this login again/);
  expect(screen.queryByLabelText("Password")).toBeNull();
});

it("offers the latest exact-origin template with empty values and guards changes to its destination", async () => {
  await startVault([{ ...alice, formFields: [
    { role: "text", label: "Tenant", value: "private-tenant", target: { name: "org" }, fill: true },
  ] }]);
  render(<AddCred />);
  fireEvent.click(await screen.findByRole("button", { name: "Use site mapping" }));
  expect(screen.getByLabelText("Field value")).toHaveValue("");
  expect(screen.getByLabelText("Target for Tenant")).toHaveValue("org");
  expect(screen.queryByDisplayValue("private-tenant")).toBeNull();
  change("Username", "bob");
  expect(button("Add credential")).toBeDisabled();
  change("Field value", "different");
  expect(button("Add credential")).toBeEnabled();
  change(/^Website/, origin + ":8443");
  expect(button("Add credential")).toBeDisabled();
  click(/Move fields to/);
  click("Add credential");
  await saved();
  expect((await readPending()).at(-1)).toMatchObject({
    url: origin + ":8443", username: "bob", formFields: [{ value: "different", target: { name: "org" } }],
  });
});

it("saves copy-only values without a target and removes unused mappings", async () => {
  await startVault();
  render(<AddCred />);
  change("Username", "test");
  click("Additional fields");
  click("Add field");
  change("Field label", "Reference");
  change("Field value", "copy me");
  change("Match by", "name");
  expect(button("Add credential")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Include when filling"));
  expect(screen.queryByLabelText("Target for Reference")).toBeNull();
  click("Advanced field mappings");
  click("Map password");
  expect(button("Add credential")).toBeDisabled();
  click("Remove Password");
  click("Add credential");
  await saved();
  expect((await readPending()).at(-1)).toMatchObject({
    formFields: [{ label: "Reference", value: "copy me", fill: false, target: {} }],
  });
});

it("links a passkey account to a sign-in subdomain without changing the saved site or RP", async () => {
  const child = "https://signin.example.test";
  vi.mocked(useCurrentTab).mockReturnValue([{ id: 7, origin: child }, child]);
  await edit({ ...alice, password: "", passkeys: [passkey] });
  click("Add this site");
  click("Update credential");
  await saved();
  expect((await readPending())[1]).toMatchObject({ url: origin, linkedSites: [child], passkeys: [passkey] });
});

it("explains why an unrelated site cannot be added for a passkey", async () => {
  await edit({ ...bob, password: "", passkeys: [{ ...passkey, rpId: "work.test" }] });
  expect(screen.queryByText("Add this site")).toBeNull();
  expect(screen.getByText(/outside the passkey’s domain/)).toBeVisible();
});

it("keeps a draft tied to its original revision if the edit session changes", async () => {
  const newer = { ...alice, timestamp: 2, username: "other-panel" };
  await edit(alice, newer);
  change("Username", "draft");
  await act(async () => {
    await storage.session.set({ [CRED_TO_BE_EDITED]: await protect(CRED_TO_BE_EDITED, JSON.stringify(newer)) });
  });
  expect(screen.getByLabelText("Username")).toHaveValue("draft");
  click("Update credential");
  expect(await screen.findByRole("alert")).toHaveTextContent(/newer changes/);
  expect(await readPending()).toEqual([newer]);
});

it("does not expose a second masked value after removing a revealed field", async () => {
  await edit({ ...alice, formFields: [
    { role: "hidden", label: "First", value: "first-value", target: {}, fill: false },
    { role: "hidden", label: "Second", value: "second-value", target: {}, fill: false },
  ] });
  click(/Additional fields/);
  fireEvent.click(screen.getAllByRole("button", { name: "Show field value" })[0]);
  expect(screen.getAllByLabelText("Field value")[0]).toHaveAttribute("type", "text");
  click("Remove First");
  expect(screen.getByLabelText("Field value")).toHaveAttribute("type", "password");
  expect(screen.getByLabelText("Field value")).toHaveValue("second-value");
});

it("preserves a field preview across dashboard updates but drops it on tab changes", async () => {
  await startVault();
  vi.stubGlobal("chrome", { ...chrome, permissions: { getAll: async () => ({ origins: ["https://*/*"] }) }, tabs: {
    query: async () => [{ id: 7, url: origin }],
    sendMessage: async (_: number, { action }: { action: string }) =>
      action === "readOrigin" ? origin : [{ role: "text", label: "Tenant", target: { id: "tenant" } }],
  } });
  const view = render(<AddCred />);
  change("Username", "draft");
  click("Additional fields");
  click("Detect fields on this page");
  await screen.findByText("Choose additional fields");
  view.rerender(<AddCred />);
  expect(screen.getByText("Choose additional fields")).toBeVisible();
  vi.mocked(useCurrentTab).mockReturnValue([{ id: 8, origin }, origin]);
  view.rerender(<AddCred />);
  expect(screen.queryByText("Choose additional fields")).toBeNull();
  expect(screen.getByLabelText("Username")).toHaveValue("draft");
});
