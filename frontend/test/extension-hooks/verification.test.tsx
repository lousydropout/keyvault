import { local } from "./vaultFixture";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { click, startVault } from "./panelFixture";
import { GITHUB_DASHBOARD } from "@/constants/steps";
import { STEP, PENDING_CREDS } from "@/constants/hookVariables";
import { backupHealthField, protect, reveal } from "@/utils/localVault";
import { primaryField, type Primary } from "@/github/storage";
import { createVaultBackup, openVaultKeys } from "@/sync/vaultKeys";
import * as engine from "@/storage/backupHealth";
import { renderSolid } from "./solidFixture";
import { BackupChecks } from "@/storage/BackupChecks.solid";
import { currentReport, due, lastCheck, record, runVerification, type VerificationState } from "@/storage/verification";
import { VerificationResult } from "@/components/VerificationResult.solid";
import type { Report } from "../../../shared/backupHealth";

const point = { count: 73, digest: "signed-history", verified: {} };
const config: Primary = {
  repo: { name: "vault", branch: "main", owner: "demo", id: 1 },
  vault: "demo", point, checked: 5, token: "excluded-token", backups: [{
    repo: { name: "bucket.test", branch: "bucket", id: 0, owner: "s3",
      destination: { kind: "s3", url: "https://bucket.test", region: "us-east-1" } },
    access: { kind: "s3", id: "id", secret: "excluded-secret" }, point, checked: 5,
  }],
};
const counts = { Passwords: 32, Authenticators: 2, Passkeys: 3, Contacts: 1, "Secure notes": 0, "Site icons": 9 };
const deep: Report = { mode: "deep", localBehind: false, pending: 0, results: [
  { provider: "GitHub", revision: 73, status: "primary", counts },
  { provider: "S3", revision: 73, status: "current", counts },
] };
const failed: Report = { ...deep, results: [deep.results[0], { provider: "S3", status: "failed" }] };
const day = 86400000;
beforeEach(async () => { await startVault(); });

it.each([["daily", 1], ["weekly", 7], ["monthly", 30]] as const)("schedules %s relative to a full attempt", (schedule, days) => {
  expect(due({}, day * 365)).toBe(false);
  const state: VerificationState = { schedule };
  expect(due(state, day)).toBe(true);
  record(state, config, failed, day);
  record(state, config, { ...deep, mode: "quick" }, day + 200);
  expect(due(state, (1 + days) * day - 1)).toBe(false);
  expect(due(state, (1 + days) * day)).toBe(true);
});

it("protects verification times and requires a full reread after a deep failure", () => {
  const state: VerificationState = {};
  record(state, config, deep, 10);
  record(state, config, failed, 20);
  record(state, config, { ...deep, mode: "quick" }, 30);
  const backup = config.backups![0].repo;
  expect(lastCheck(state, config, backup)).toEqual({ deep: 10, verified: 10, needsDeep: true });
  expect(lastCheck(state, config, config.repo)).toEqual({ deep: 20, verified: 30, needsDeep: false });
  record(state, config, deep, 40);
  expect(lastCheck(state, config, backup)).toEqual({ deep: 40, verified: 40, needsDeep: false });
  expect(currentReport(state, config, 0)?.time).toBe(40);
  expect(currentReport(state, config, 1)).toBeUndefined();
  expect(currentReport(state, { ...config, backups: [] }, 0)).toBeUndefined();
  expect(currentReport(state, { ...config, point: { ...point, digest: "new" } }, 0)).toBeUndefined();
  expect(currentReport(state, { ...config, vault: "other" }, 0)).toBeUndefined();
  expect(JSON.stringify(state)).not.toContain("excluded");
});

it("persists automatic reports encrypted, skips unsynced edits and rejects a concurrent settings change", async () => {
  const keys = await openVaultKeys(await createVaultBackup());
  const live = { ...config, vault: keys.scope.vault };
  local[STEP] = JSON.stringify(GITHUB_DASHBOARD);
  local[primaryField] = await protect(primaryField, JSON.stringify(live));
  local[PENDING_CREDS] = await protect(PENDING_CREDS, JSON.stringify(Array(74).fill(null)));
  const verify = vi.spyOn(engine, "verifyBackups").mockResolvedValue(deep);
  await runVerification("auto", keys, () => true);
  expect(verify).not.toHaveBeenCalled();
  local[PENDING_CREDS] = await protect(PENDING_CREDS, JSON.stringify(Array(73).fill(null)));
  local[backupHealthField] = await protect(backupHealthField, JSON.stringify({ schedule: "daily" }));
  await runVerification("auto", keys, () => true);
  expect(verify.mock.calls[0][0]).toBe("deep");
  const stored = local[backupHealthField];
  expect(JSON.stringify(stored)).not.toContain("Passwords");
  expect(JSON.parse(String(await reveal(backupHealthField, stored))).last.report).toEqual(deep);
  verify.mockResolvedValueOnce(failed).mockResolvedValueOnce({ ...deep, mode: "quick" });
  await runVerification("deep", keys, () => true);
  const quick = await runVerification("quick", keys, () => true);
  expect(quick?.deepWarnings).toEqual([false, true]);
  renderSolid(() => VerificationResult(quick!));
  expect(screen.getByText("Needs attention")).toBeVisible();
  expect(screen.getByText(/S3 · Full check needed/)).toBeVisible();
  const lastSaved = local[backupHealthField];
  verify.mockImplementationOnce(async () => { delete local[primaryField]; return deep; });
  await expect(runVerification("deep", keys, () => true)).rejects.toThrow("vault changed");
  expect(local[backupHealthField]).toBe(lastSaved);
});

it("shows revision and inventory side by side with provider roles and no terminal instructions", () => {
  renderSolid(() => VerificationResult({ report: deep, time: 10 }));
  expect(screen.getByText("All backups match")).toBeVisible();
  const table = within(screen.getByRole("table"));
  expect(table.getByRole("columnheader", { name: /GitHub Primary/ })).toBeVisible();
  expect(table.getByRole("columnheader", { name: /S3 Backup/ })).toBeVisible();
  expect(table.getAllByText("73")).toHaveLength(2);
  expect(table.getAllByText("32")).toHaveLength(2);
  expect(screen.queryByText(/terminal/i)).toBeNull();
});

it("offers a separate write only for a lagging backup and distinguishes missing counts from zero", () => {
  const retry = vi.fn();
  const lagging: Report = { ...deep, results: [deep.results[0], { ...deep.results[1], status: "behind", revision: 70 }] };
  let view = renderSolid(() => VerificationResult({ report: lagging, time: 10, retry }));
  expect(screen.getByText(/3 revisions behind/)).toBeVisible();
  expect(retry).not.toHaveBeenCalled();
  click("Back up now");
  expect(retry).toHaveBeenCalledWith(1);
  for (const status of ["different", "ahead", "rollback", "failed"] as const) {
    view.unmount();
    view = renderSolid(() => VerificationResult({ report: { ...failed, results: [deep.results[0], { provider: "S3", status }] }, time: 20, retry }));
    expect(screen.queryByText("Back up now")).toBeNull();
    expect(screen.getByText(/dash means/)).toBeVisible();
  }
});

it("identifies each retry by the same backup number as the table, status and destination", () => {
  const lagging = { ...deep.results[1], status: "behind" as const, revision: 70 };
  const report = { ...deep, results: [deep.results[0], lagging, lagging] };
  const names = ["demo/vault", "objects.test/first", "objects.test/second"];
  const retry = vi.fn();
  renderSolid(() => VerificationResult({ report, names, time: 10, retry }));
  const buttons = screen.getAllByRole("button", { name: "Back up now" });
  expect(buttons).toHaveLength(2);
  buttons.forEach((button, i) => {
    const label = "S3 Backup " + (i + 1);
    expect(screen.getByRole("columnheader", { name: label })).toBeVisible();
    expect(button).toHaveAccessibleDescription(label + " · 3 revisions behind " + names[i + 1]);
  });
  fireEvent.click(buttons[1]);
  expect(retry).toHaveBeenCalledExactlyOnceWith(2);
});

it("keeps the browser-only check collapsed and requires both recovery exports", async () => {
  const keys = await openVaultKeys(await createVaultBackup());
  const save = vi.fn(async () => {});
  renderSolid(() => BackupChecks({ config, keys, pending: 0, ready: true, canUpdate: true, state: {}, save, error: "" }));
  expect(screen.queryByText("Run quick check")).toBeNull();
  click("Verify backups");
  expect(screen.getByLabelText("Scheduled deep verification")).toHaveValue("off");
  fireEvent.change(screen.getByLabelText("Scheduled deep verification"), { target: { value: "weekly" } });
  expect(save).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText("Check type"), { target: { value: "recovery" } });
  const keyFile = screen.getByLabelText("Vault key file");
  const exportFile = screen.getByLabelText("Encrypted sync connections");
  fireEvent.change(keyFile, { target: { files: [new File(["key"], "key.json")] } });
  fireEvent.change(exportFile, { target: { files: [new File(["connections"], "connections.json")] } });
  fireEvent.change(screen.getByLabelText("Check type"), { target: { value: "quick" } });
  expect(keyFile).not.toBeInTheDocument();
  expect(exportFile).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Check type"), { target: { value: "recovery" } });
  click("Run recovery rehearsal");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Select the vault key"));
  click("Verify backups");
  expect(screen.queryByLabelText("Vault key file")).toBeNull();
});
