import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { alice, bob, button, click, origin, passkey, startVault } from "./panelFixture";
import { local, session, storage } from "./vaultFixture";
import { changeField as change } from "./solidFixture";
import { Credentials } from "@/side_panel/credentials";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { getNumEntries } from "@/utils/getNumEntries";
import { CRED_TO_BE_EDITED, NUM_ENTRIES, PUBKEY, VIEW } from "@/constants/hookVariables";
import { withCurrentLogins } from "@/utils/loginStore";
import * as loginIndex from "@/utils/loginIndex";
import { updatePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";

vi.mock("@/side_panel/pageMessages", () => ({ Detection: () => null }));
vi.mock("@/hooks/useCurrentTab", () => ({ useCurrentTab: vi.fn() }));
vi.mock("@/utils/getNumEntries", () => ({ getNumEntries: vi.fn() }));
vi.mock("@/side_panel/chain", () => ({ useChainInfo: () => ({ chainId: 1 }) }));

const query = vi.fn(), reload = vi.fn(), sendMessage = vi.fn();
const tab = vi.mocked(useCurrentTab);
let fields: string | null;
beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  tab.mockReturnValue([{ id: 7, origin }, origin]);
  query.mockReset().mockResolvedValue([{ id: 7, url: origin }]);
  reload.mockReset();
  fields = "username";
  sendMessage.mockReset().mockImplementation(async (_, { action }) => {
    if (action === "readOrigin") return origin;
    if (action === "checkLoginFields") return fields;
    if (action === "fillCredentials") return { filled: true };
    throw Error("Unexpected message");
  });
  vi.stubGlobal("chrome", { ...chrome, permissions: { getAll: async () => ({ origins: ["https://*/*"] }) }, tabs: { query, reload, sendMessage } });
});

const fills = () => sendMessage.mock.calls.filter(([, msg]) => msg.action === "fillCredentials");
async function mount(rows: PasswordAdditionCred[] = [alice], github = true) {
  await startVault(rows);
  const view = render(<Credentials github={github} />);
  await screen.findByRole("button", { name: `All sites (${rows.length})` });
  return view;
}

it("opens on this site with other accounts and copy controls hidden", async () => {
  await mount([alice, bob]);
  expect(button("This site (1)")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("alice")).toBeVisible();
  expect(screen.queryByText("work.test")).toBeNull();
  click("All sites (2)");
  expect(screen.queryByText("bob")).toBeNull();
  expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  click("work.test");
  expect(screen.getByText("bob")).toBeVisible();
  expect(button("Copy password")).toBeEnabled();
  expect(screen.queryByText(bob.password)).toBeNull();
  click("work.test");
  expect(screen.queryByText("bob")).toBeNull();
});

it("orders the AWS console, its closest parents, then unrelated sites in both views and search", async () => {
  const host = "us-east-1.console.aws.amazon.com";
  const aws = "https://" + host;
  tab.mockReturnValue([{ id: 7, origin: aws }, aws]);
  const urls = ["amazon.com", "signin.aws.amazon.com", "aws.amazon.com",
    "https://console.aws.amazon.com/login", aws, "https://aws.amazon.com/other"];
  await mount(urls.map((url, id) => ({ ...alice, id: id + 1, username: "account" + id, url })));
  const sites = () => Array.from(document.querySelectorAll("h2 button bdi"), node => node.textContent);
  const ordered = [host, "console.aws.amazon.com", "aws.amazon.com", "amazon.com"];
  expect(button("This site (5)")).toHaveAttribute("aria-pressed", "true");
  expect(sites()).toEqual(ordered);
  expect(button(/aws\.amazon\.com\s*2 logins/)).toHaveAttribute("aria-expanded", "true");
  click("All sites (6)");
  expect(sites()).toEqual([...ordered, "signin.aws.amazon.com"]);
  change("Search credentials", "ama");
  expect(sites()).toEqual([...ordered, "signin.aws.amazon.com"]);
  click("This site (5)");
  expect(sites()).toEqual(ordered);
  expect(fills()).toHaveLength(0);
});

it("keeps passkey-only entries scoped to the saved origin on child hosts", async () => {
  const child = "https://child.login.example.com";
  tab.mockReturnValue([{ id: 7, origin: child }, child]);
  const row = { ...alice, url: "https://login.example.com", passkeys: [{ ...passkey, rpId: "login.example.com" }] };
  await mount([row, { ...row, id: bob.id, username: "other", password: "" }]);
  expect(button("This site (1)")).toHaveAttribute("aria-pressed", "true");
  expect(button("Fill on child.login.example.com")).toBeEnabled();
  expect(screen.queryByText("Fill username")).toBeNull();
  expect(screen.queryByText("other")).toBeNull();
});

it("groups multiple accounts and requires explicit expansion away from their site", async () => {
  await mount([bob, { ...bob, id: 23, username: "other" }]);
  click("Search all sites");
  expect(button(/work\.test\s*2 logins/)).toHaveAttribute("aria-expanded", "false");
  click(/work\.test\s*2 logins/);
  click("other");
  expect(button("Copy username")).toBeVisible();
  click(/work\.test\s*2 logins/);
  expect(screen.queryByText("other")).toBeNull();
});

it("matches private notes without displaying their contents and clears the filter", async () => {
  await mount([alice, { ...bob, description: "separate" }]);
  click("All sites (2)");
  change("Search credentials", "PRIVATE MEMO");
  expect(document.querySelector("#login-search-status[role=status]")).not.toHaveTextContent("0 matching logins");
  expect(screen.queryByText("No matching logins")).toBeNull();
  await screen.findByRole("button", { name: "example.test" });
  expect(document.querySelector("#login-search-status[role=status]")).toHaveTextContent("1 matching login");
  expect(screen.getByLabelText("Search credentials")).toHaveAccessibleDescription("1 matching login");
  expect(screen.queryByText("work.test")).toBeNull();
  expect(screen.queryByText("private memo")).toBeNull();
  change("Search credentials", "zebra");
  await screen.findByText("No matching logins");
  await waitFor(() => expect(document.querySelector("#login-search-status[role=status]")).toHaveTextContent("0 matching logins"));
  button("Clear search").focus();
  click("Clear search");
  expect(screen.getByLabelText("Search credentials")).toHaveFocus();
  expect(button("work.test")).toBeVisible();
});

it("keeps site matches available and reports an incomplete note search without private details", async () => {
  await mount();
  const notes = vi.spyOn(loginIndex, "matchingNotes").mockRejectedValue(Error("sensitive note detail"));
  try {
    change("Search credentials", "example");
    expect(await screen.findByRole("alert")).toHaveTextContent("Results may be incomplete");
    expect(screen.queryByText(/sensitive note detail/)).toBeNull();
    expect(button("example.test")).toBeVisible();
    expect(screen.getByLabelText("Search credentials")).toHaveAccessibleDescription(/1 matching login.*Results may be incomplete/);
    change("Search credentials", "unmatched");
    expect(await screen.findByText("No matches outside notes")).toBeVisible();
    expect(document.querySelector("#login-search-status[role=status]")).toBeEmptyDOMElement();
    expect(screen.getByLabelText("Search credentials")).toHaveAccessibleDescription(/Could not search login notes/);
    click("Clear search");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector("#login-search-status[role=status]")).toBeEmptyDOMElement();
  } finally {
    notes.mockRestore();
  }
});

it("resets filters and expanded rows when switching tabs", async () => {
  const view = await mount([alice, bob]);
  click("All sites (2)");
  change("Search credentials", "bob");
  click("work.test");
  tab.mockReturnValue([{ id: 9, origin }, origin]);
  view.rerender(<Credentials github />);
  expect(screen.getByLabelText("Search credentials")).toHaveValue("");
  expect(screen.queryByText("bob")).toBeNull();
  expect(button("This site (1)")).toHaveAttribute("aria-pressed", "true");
});

it("offers search without the refresh warning on browser pages", async () => {
  tab.mockReturnValue([{ id: 7 }, null]);
  await mount();
  expect(screen.queryByText(/connect to this tab/)).toBeNull();
  expect(screen.getByLabelText("Search credentials")).toBeDisabled();
  click("Search all sites");
  expect(screen.getByLabelText("Search credentials")).toBeEnabled();
  expect(screen.getByLabelText("Search credentials")).toHaveFocus();
  expect(screen.queryByText("alice")).toBeNull();
});

it("refreshes only the disconnected HTTPS tab", async () => {
  tab.mockReturnValue([{ id: 7, refreshOrigin: origin }, null]);
  await mount();
  click("Refresh page");
  await waitFor(() => expect(reload).toHaveBeenCalledWith(7));
  expect(fills()).toHaveLength(0);
});

it("refuses refresh if the tab navigated", async () => {
  tab.mockReturnValue([{ id: 7, refreshOrigin: origin }, null]);
  query.mockResolvedValue([{ id: 7, url: bob.url }]);
  await mount();
  click("Refresh page");
  expect(await screen.findByRole("alert")).toHaveTextContent("Check the active page");
  expect(reload).not.toHaveBeenCalled();
});

it("opens a new login from an empty vault", async () => {
  await mount([]);
  expect(await screen.findByText("Your vault is empty")).toBeVisible();
  click("New login");
  await waitFor(() => expect(session[VIEW]).toBe(JSON.stringify("New Credential")));
});

it("hands off only an encrypted edit payload", async () => {
  await mount();
  click("example.test");
  click("Edit login");
  await waitFor(() => expect(session[VIEW]).toBe(JSON.stringify("Edit Credential")));
  expect(session[CRED_TO_BE_EDITED]).toBeTruthy();
  expect(JSON.stringify(session)).not.toContain(alice.password);
});

it("warns before removing a passkey and discards confirmation on collapse", async () => {
  await mount([{ ...alice, passkeys: [passkey] }]);
  click(/example.test/);
  click("Delete login");
  expect(button("Cancel")).toHaveFocus();
  fireEvent.keyDown(button("Cancel"), { key: "Escape" });
  expect(button("Delete login")).toHaveFocus();
  expect(screen.queryByText("Confirm delete")).toBeNull();
  click("Delete login");
  expect(screen.getByText(/also removes saved passkeys for this login/)).toBeVisible();
  expect(button("Cancel")).toHaveAccessibleDescription(/also removes saved passkeys/);
  expect(button("Confirm delete")).toHaveAccessibleDescription(/another way to sign in/);
  click(/example.test/);
  click(/example.test/);
  expect(screen.queryByText("Confirm delete")).toBeNull();
  click("Delete login");
  click("Confirm delete");
  await screen.findByText("Your vault is empty");
});

it("keeps the login available when saving a deletion fails", async () => {
  await mount();
  click("example.test");
  click("Delete login");
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(Error("quota"));
  click("Confirm delete");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not delete");
  click("Cancel");
  expect(button("Delete login")).toHaveFocus();
  expect(button("Fill")).toBeEnabled();
});

it.each([true, false])("sends only the username for passkey fill (password stored: %s)", async hasPassword => {
  await mount([{ ...alice, password: hasPassword ? alice.password : "", passkeys: [passkey] }]);
  expect(!!screen.queryByRole("button", { name: "Fill login" })).toBe(hasPassword);
  expect(fills()).toHaveLength(0);
  click("Fill username");
  await screen.findByText(/Username filled/);
  expect(fills()).toEqual([[7, { action: "fillCredentials", expectedOrigin: origin, type: "FROM_EXTENSION",
    username: "alice", usernameOnly: true }, { frameId: 0 }]]);
});

it("does not offer passkey fill on linked password sites", async () => {
  await mount([{ ...bob, linkedSites: [origin], passkeys: [{ ...passkey, rpId: "work.test" }] }]);
  expect(button("Fill on example.test")).toBeEnabled();
  expect(screen.queryByText("Fill username")).toBeNull();
});

it("does not downgrade a passkey request to password fill", async () => {
  fields = "password";
  await mount([{ ...alice, passkeys: [passkey] }]);
  click("Fill username");
  expect(await screen.findByRole("alert")).toHaveTextContent("No clear username");
  expect(fills()).toHaveLength(0);
});

it("aborts if the active tab changes during field detection", async () => {
  query.mockResolvedValueOnce([{ id: 7 }]).mockResolvedValue([{ id: 8 }]);
  await mount();
  click("Fill");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not fill");
  expect(fills()).toHaveLength(0);
});

it("sends a password only on the password step", async () => {
  await mount();
  click("Fill");
  await waitFor(() => expect(fills()).toHaveLength(1));
  expect(fills()[0][1]).not.toHaveProperty("password");
  fields = "password";
  click("Fill");
  await waitFor(() => expect(fills()).toHaveLength(2));
  expect(fills()[1][1].password).toBe(alice.password);
});

it("reports chain failure and allows a successful retry", async () => {
  local[PUBKEY] = JSON.stringify("0x1234");
  vi.mocked(getNumEntries).mockRejectedValueOnce(Error()).mockResolvedValueOnce(9);
  await mount([alice], false);
  click("Refresh from chain");
  await screen.findByText(/Could not check the chain/);
  click("Refresh from chain");
  await screen.findByText("Chain checked");
  expect(local[NUM_ENTRIES]).toBe("9");
});

it.each(["webauthn.io", "Passkey label"])("recognizes a WebAuthn.io login saved as %s", async url => {
  const active = "https://webauthn.io";
  tab.mockReturnValue([{ id: 7, origin: active }, active]);
  await mount([{ ...alice, url, password: "", passkeys: [{ ...passkey, rpId: "webauthn.io" }] }]);
  expect(button("This site (1)")).toHaveAttribute("aria-pressed", "true");
  change("Search credentials", "webauth");
  expect(button("Fill username")).toBeEnabled();
  expect(screen.queryByText("Fill login")).toBeNull();
  expect(fills()).toHaveLength(0);
});

it("offers no password action for a passkey-only match on a mixed login", async () => {
  await mount([{ ...bob, passkeys: [passkey] }]);
  expect(button("Fill username")).toBeEnabled();
  expect(screen.queryByText("Fill login")).toBeNull();
  expect(screen.queryByText("Fill")).toBeNull();
});

it("keeps a disconnected HTTPS tab visible in All sites and blocks passkey linking", async () => {
  tab.mockReturnValue([{ id: 7, refreshOrigin: origin }, null]);
  await mount([{ ...alice, password: "", passkeys: [passkey] }]);
  click("All sites (1)");
  click(/^example\.test/);
  expect(button("Refresh page")).toBeEnabled();
  expect(screen.queryByText("Add this site")).toBeNull();
  expect(screen.queryByText("Fill username")).toBeNull();
});

it("keeps the expanded group but cancels deletion when another panel updates the login", async () => {
  await mount();
  click("example.test");
  click("Delete login");
  expect(button("Confirm delete")).toBeEnabled();
  await act(async () => {
    await withCurrentLogins((_, append) => append(updatePasswordCred(alice, { username: "changed" }), alice));
  });
  await screen.findByText("changed");
  expect(button("example.test")).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByText("Confirm delete")).toBeNull();
});

it("stops a pending username fill when another panel changes the account", async () => {
  await mount();
  let finish!: (fields: string) => void;
  sendMessage.mockImplementation(async (_, { action }) => {
    if (action === "readOrigin") return origin;
    if (action === "checkLoginFields") return new Promise(resolve => { finish = resolve; });
    throw Error("Unexpected message");
  });
  click("Fill");
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => {
    await withCurrentLogins((_, append) => append(updatePasswordCred(alice, { username: "changed" }), alice));
  });
  await screen.findByText("changed");
  finish("username");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not fill");
  expect(fills()).toHaveLength(0);
});

it("navigates the site action menu by keyboard and returns focus to its trigger", async () => {
  await mount([bob]);
  click("All sites (1)");
  const trigger = button("Login actions");
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  const items = screen.getAllByRole("menuitem");
  expect(items[0]).toHaveFocus();
  fireEvent.keyDown(items[0], { key: "ArrowDown" });
  expect(items[1]).toHaveFocus();
  fireEvent.keyDown(items[1], { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(trigger).toHaveFocus();
});

it("disconnects manual passkeys when leaving This site", async () => {
  local.passkeyMode = JSON.stringify("manual");
  const disconnect = vi.fn();
  const connect = vi.fn(() => ({ disconnect, postMessage: vi.fn(),
    onMessage: { addListener: vi.fn() }, onDisconnect: { addListener: vi.fn() } }));
  vi.stubGlobal("chrome", { ...chrome, permissions: { getAll: async () => ({ origins: ["https://*/*"] }) }, tabs: { query, sendMessage, connect } });
  await mount();
  await screen.findByText("Use passkeys on this tab");
  click("Use passkeys on this tab");
  expect(connect).toHaveBeenCalledTimes(1);
  click("All sites (1)");
  expect(disconnect).toHaveBeenCalledTimes(1);
  click("This site (1)");
  expect(button("Use passkeys on this tab")).toBeEnabled();
  expect(connect).toHaveBeenCalledTimes(1);
});

it("withholds credentials when a stale Fill button survives site access removal", async () => {
  await mount();
  vi.stubGlobal("chrome", { ...chrome, permissions: { getAll: async () => ({ origins: [] }) },
    scripting: { executeScript: async () => { throw Error("Access withheld"); } } });
  click("Fill");
  await screen.findByRole("alert");
  expect(fills()).toHaveLength(0);
});
