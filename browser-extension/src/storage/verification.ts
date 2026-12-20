import browser from "webextension-polyfill";
import type { Check, Report, Result } from "../../../shared/backupHealth";
import { verificationSnapshot, type Primary } from "../github/storage";
import { protectedStore } from "../sync/browserJournal";
import type { Keys } from "../sync/browserSync";
import { backupHealthField, reveal, sessionExpired, sessionId } from "../utils/localVault";
import { verifyBackups, type RecoveryFiles } from "./backupHealth";
import { connectionId } from "./connectionTransfer";
import { requireActive, StorageError } from "./types";

export const schedules = { off: 0, daily: 1, weekly: 7, monthly: 30 };
export type Schedule = keyof typeof schedules;
type Stamp = { verified?: number; deep?: number; needsDeep?: boolean; recovery?: number };
export type VerificationOutcome = { time: number; report: Report; deepWarnings: boolean[] };
export type VerificationState = {
  schedule?: Schedule;
  last?: { scope: string; time: number; report: Report };
  destinations?: Record<string, Stamp>;
  lastDeepAttempt?: number;
};
export const locations = (config: Primary) => [config, ...config.backups ?? []];
const identity = (config: Primary, repo: Primary["repo"]) => config.vault + "/" + connectionId(repo);
const scope = (config: Primary) => JSON.stringify(locations(config).map(({ repo, point, checked }) =>
  [identity(config, repo), point.digest, checked]));

export function due(state: VerificationState, now: number) {
  const days = schedules[state.schedule ?? "off"];
  return days > 0 && (!state.lastDeepAttempt || now - state.lastDeepAttempt >= days * 86400000);
}

export function currentReport(state: VerificationState, config: Primary, pending: number) {
  const last = state.last;
  return last && last.scope === scope(config) && last.report.pending === pending ? last : undefined;
}

export function lastCheck(state: VerificationState, config: Primary, repo: Primary["repo"]) {
  return state.destinations?.[identity(config, repo)];
}

export function problem(row?: Result) {
  return !!row && (row.degraded || (row.status !== "current" && row.status !== "primary"));
}

export function record(state: VerificationState, config: Primary, report: Report, time: number) {
  const destinations: Record<string, Stamp> = {};
  const full = report.mode !== "quick";
  for (const [i, { repo }] of locations(config).entries()) {
    const row = report.results[i];
    const prior = lastCheck(state, config, repo);
    const stamp = destinations[identity(config, repo)] = { ...prior };
    // Cached batches must never clear a failed full read. A healthy full
    // read can still be behind the primary, which is reported separately.
    const valid = !!row.counts && !row.degraded;
    if (full) {
      stamp.needsDeep = !valid;
      if (valid) stamp.deep = time;
      if (valid && report.mode === "recovery") stamp.recovery = time;
    }
    if (valid && !stamp.needsDeep) stamp.verified = time;
  }
  state.destinations = destinations;
  if (report.mode === "deep") state.lastDeepAttempt = time;
  state.last = { scope: scope(config), time, report };
}

// Serialize scans across panels. No provider write, repair or restore commit
// happens here. Only aggregate results and the schedule are saved locally.
export function runVerification(request: Check | "auto", keys: Keys, alive: () => boolean, files?: RecoveryFiles) {
  const session = sessionId(), requested = Date.now();
  const active = () => session === sessionId() && !sessionExpired() && alive();
  return navigator.locks.request("keyvault:verify-backups", async () => {
    requireActive(active);
    const { snapshot, unchanged } = await verificationSnapshot();
    const { config, rows } = snapshot;
    if (config.vault !== keys.scope.vault) throw new StorageError("Reopen the active vault.");
    let mode: Check;
    if (request === "auto") {
      if (!config.token || !config.backups?.length || rows.length !== (config.compact?.count ?? config.point.count)) return;
      const stored = await browser.storage.local.get([backupHealthField]);
      const raw = await reveal(backupHealthField, stored[backupHealthField]);
      const state: VerificationState = raw === undefined ? {} : JSON.parse(String(raw));
      if ((currentReport(state, config, 0)?.time ?? 0) >= requested) return;
      mode = due(state, requested) ? "deep" : "quick";
    } else mode = request;
    const report = await verifyBackups(mode, keys, snapshot, active, files);
    requireActive(active);
    if (!await unchanged()) throw new StorageError("The vault changed. Verify again after sync.");
    requireActive(active);
    const outcome = await protectedStore<VerificationState>(backupHealthField, {}).update(state => {
      requireActive(active);
      const time = Date.now();
      record(state, config, report, time);
      const deepWarnings = locations(config).map(({ repo }) => !!lastCheck(state, config, repo)?.needsDeep);
      return { report, time, deepWarnings } satisfies VerificationOutcome;
    });
    requireActive(active);
    return outcome;
  });
}
