import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { button, click, startVault } from "./panelFixture";
import { local, storage } from "./vaultFixture";
import "./solidFixture";
import { Notes } from "@/side_panel/notes";
import { closeVault } from "@/utils/localVault";
import { readPending } from "@/utils/loginIndex";
import { appendItem } from "@/utils/cloudItems";
import { PENDING_CREDS } from "@/constants/hookVariables";
import type { CloudItem, Cred } from "@/utils/credentials";
import { protectedStore } from "@/sync/browserJournal";

const note: CloudItem = { id: 1, version: 1, type: 4, timestamp: 1, isDeleted: false,
  title: "Backups", body: "secret location" };

function change(label: string, value: string) {
  fireEvent.input(screen.getByLabelText(label), { target: { value } });
}

async function edit() {
  await startVault([note]);
  render(<Notes />);
  fireEvent.click(await screen.findByText(note.title));
  await screen.findByRole("heading", { name: "Edit note" });
}

it("requires a title and body, saves encrypted text and leaves the body out of the list", async () => {
  await startVault();
  render(<Notes />);
  await screen.findByText("No notes yet");
  click("New note");
  expect(button("Save note")).toBeDisabled();
  change("Title", " Backups ");
  change("Note", "   ");
  expect(button("Save note")).toBeDisabled();
  change("Note", note.body);
  click("Save note");
  await screen.findByText("Backups");
  expect(document.body.innerHTML).not.toContain(note.body);
  expect(JSON.stringify(local)).not.toContain(note.body);
  expect(await readPending()).toMatchObject([{ title: "Backups", body: note.body }]);
});

it("lists live titles newest first and searches titles without leaking body matches", async () => {
  await startVault([note, { ...note, id: 2, title: "Accounts", timestamp: 2 },
    { ...note, id: 3, title: "Removed" }, { ...note, id: 3, isDeleted: true, timestamp: 3, title: "", body: "" }]);
  render(<Notes />);
  await screen.findByText("Backups");
  expect(screen.getAllByRole("button").slice(1).map(b => b.textContent)).toEqual([
    expect.stringMatching(/^Accounts/), expect.stringMatching(/^Backups/),
  ]);
  change("Search note titles", "  BaCk ");
  expect(screen.queryByText("Accounts")).toBeNull();
  change("Search note titles", "secret");
  expect(screen.getByText("No matching notes.")).toBeVisible();
});

it("discards a draft on Back and requires confirmation to remove a note", async () => {
  await edit();
  expect(button("Save note")).toBeDisabled();
  change("Note", "draft only");
  click("All notes");
  click(/Backups/);
  expect(await screen.findByLabelText("Note")).toHaveValue(note.body);
  click("Delete note");
  expect(button("Cancel")).toHaveFocus();
  expect(button("Cancel")).toHaveAccessibleDescription(/encrypted history/);
  expect(button("Confirm delete")).toHaveAccessibleDescription(/encrypted history/);
  fireEvent.keyDown(button("Confirm delete"), { key: "Escape" });
  expect(button("Delete note")).toHaveFocus();
  click("Delete note");
  click("Cancel");
  expect(button("Delete note")).toHaveFocus();
  expect(await readPending()).toEqual([note]);
  click("Delete note");
  click("Confirm delete");
  await screen.findByText("No notes yet");
  expect(await readPending()).toMatchObject([note, { id: 1, isDeleted: true, title: "", body: "" }]);
});

it.each(["save", "delete"])("blocks stale %s after an update from a second panel", async action => {
  await edit();
  change("Note", "unsaved");
  await act(async () => {
    await protectedStore<Cred[]>(PENDING_CREDS, []).update(rows =>
      appendItem(rows, 4, note, { title: note.title, body: "other panel" }));
  });
  if (action === "delete") { click("Delete note"); click("Confirm delete"); }
  else click("Save note");
  expect(await screen.findByRole("alert")).toHaveTextContent(/newer version/);
  expect(screen.getByLabelText("Note")).toHaveValue("unsaved");
  expect(await readPending()).toMatchObject([note, { body: "other panel", isDeleted: false }]);
});

it("allows retry after a storage failure without duplicating the edit", async () => {
  await edit();
  change("Note", "new body");
  vi.spyOn(storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  click("Save note");
  await screen.findByRole("alert");
  expect(await readPending()).toEqual([note]);
  click("Save note");
  await screen.findByText("Backups");
  expect(await readPending()).toMatchObject([note, { id: note.id, body: "new body" }]);
});

it("refuses to open a note after the session ends", async () => {
  await startVault([note]);
  render(<Notes />);
  await screen.findByText("Backups");
  closeVault();
  click(/Backups/);
  expect(await screen.findByRole("alert")).toHaveTextContent(/read the note/);
  expect(document.body.innerHTML).not.toContain(note.body);
});

it("blocks creation when the encrypted list cannot be read", async () => {
  await startVault([note]);
  local[PENDING_CREDS] = { sealed: 1, data: "corrupt" };
  render(<Notes />);
  await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
  expect(button("New note")).toBeDisabled();
});
