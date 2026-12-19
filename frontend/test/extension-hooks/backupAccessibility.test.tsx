import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startVault } from "./panelFixture";
import { renderSolid } from "./solidFixture";
import * as storage from "@/github/storage";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import Backups from "@/storage/Backups.solid";

const point = { count: 3, digest: "same", verified: {} };
function copy(branch: string): storage.BackupCopy {
  const url = "https://objects.example.test/bucket/" + branch;
  return {
    repo: { branch, owner: "s3", name: url, id: 0, destination: { kind: "s3", url, region: "us-east-1" } },
    point, checked: 1, access: { kind: "s3", id: "fixture", secret: "excluded-secret" },
  };
}

async function setup(ready = true) {
  const keys = await openVaultKeys(await createVaultBackup());
  const [config, update] = createSignal<storage.Primary>({
    repo: { branch: "main", owner: "demo", name: "vault", id: 1 }, token: "fixture",
    vault: keys.scope.vault, point, checked: 1, backups: [copy("first"), copy("second")],
  });
  renderSolid(() => Backups({ keys, ready, flagged: new Set(["second"]), get config() { return config(); } }));
  return (backups: storage.BackupCopy[]) => { update(previous => ({ ...previous, backups })); flush(); };
}

beforeEach(async () => { await startVault(); });
afterEach(() => { vi.restoreAllMocks(); });

it("keeps destination and current status on each action as copies change order", async () => {
  const replace = await setup();
  const first = within(screen.getByRole("article", { name: "S3 Backup 1" }));
  expect(first.getByRole("button", { name: "Back up now" })).toHaveAccessibleDescription(/S3 Backup 1 .*first Up to date/);
  const second = within(screen.getByRole("article", { name: "S3 Backup 2" }));
  const manage = second.getByText("Manage backup");
  fireEvent.click(manage);
  for (const control of [manage, ...second.getAllByRole("button")])
    expect(control).toHaveAccessibleDescription(/S3 Backup 2 .*second Needs attention/);
  replace([copy("second"), copy("first")]);
  expect(manage).toHaveAccessibleDescription(/S3 Backup 1 .*second Needs attention/);
  replace([copy("second")]);
  expect(manage).toHaveAccessibleDescription(/S3 Backup https:.*second Needs attention/);
  expect(document.body.textContent).not.toContain("excluded-secret");
});

it("starts on Cancel, associates the warning and returns to the same open disclosure", async () => {
  await setup();
  const remove = vi.spyOn(storage, "removeCopy").mockResolvedValue();
  const card = within(screen.getAllByRole("article")[1]);
  fireEvent.click(card.getByText("Manage backup"));
  const trigger = () => card.getByRole("button", { name: "Remove backup" });
  for (const escape of [true, false]) {
    fireEvent.click(trigger());
    const cancel = card.getByRole("button", { name: "Cancel" });
    const confirm = card.getByRole("button", { name: "Stop backing up" });
    expect(cancel).toHaveFocus();
    for (const button of [cancel, confirm])
      expect(button).toHaveAccessibleDescription(/S3 Backup 2 .*second Needs attention .*Files already uploaded stay in place/);
    if (escape) {
      confirm.focus();
      fireEvent.keyDown(confirm, { key: "Escape" });
    } else fireEvent.click(cancel);
    expect(trigger()).toHaveFocus();
    expect(trigger().closest("details")?.open).toBe(true);
  }
  expect(remove).not.toHaveBeenCalled();
});

it.each([false, true])("restores focus after removal unless the user moved on (%s)", async moved => {
  const replace = await setup();
  let finish!: () => void;
  const remove = vi.spyOn(storage, "removeCopy").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const card = within(screen.getAllByRole("article")[0]);
  fireEvent.click(card.getByText("Manage backup"));
  fireEvent.click(card.getByText("Remove backup"));
  fireEvent.click(card.getByText("Stop backing up"));
  const next = screen.getByRole("button", { name: moved ? "Back up now" : "Add S3 backup" });
  if (moved) next.focus();
  replace([copy("second")]);
  finish();
  await waitFor(() => expect(next).toHaveFocus());
  expect(remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), "first", expect.any(Function));
});

it("uses the section introduction when removal completes with Add disabled", async () => {
  const replace = await setup(false);
  vi.spyOn(storage, "removeCopy").mockImplementation(async () => { replace([copy("second")]); });
  const card = within(screen.getAllByRole("article")[0]);
  fireEvent.click(card.getByText("Manage backup"));
  fireEvent.click(card.getByText("Remove backup"));
  fireEvent.click(card.getByText("Stop backing up"));
  expect(screen.getByRole("button", { name: "Add S3 backup" })).toBeDisabled();
  await waitFor(() => expect(screen.getByText(/stays primary/)).toHaveFocus());
});

it("restores the removal trigger after a failed write without affecting the other copy", async () => {
  await setup();
  vi.spyOn(storage, "removeCopy").mockRejectedValue(new Error("fixture failure"));
  const card = within(screen.getAllByRole("article")[1]);
  fireEvent.click(card.getByText("Manage backup"));
  fireEvent.click(card.getByText("Remove backup"));
  fireEvent.click(card.getByText("Stop backing up"));
  await card.findByRole("alert");
  expect(card.getByRole("button", { name: "Remove backup" })).toHaveFocus();
  expect(screen.getAllByRole("article")).toHaveLength(2);
});
