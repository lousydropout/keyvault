import { appendFileSync, readFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { pathToFileURL } from "node:url";

const suites = {
  "browser-extension": "Extension unit tests",
  "extension-hooks": "Extension UI and integration",
  frontend: "Wallet frontend",
  contract: "Smart contracts",
  cache: "Sync cache",
  mobile: "Mobile TypeScript",
  chromium: "Chromium end to end",
};

// Only publish numeric results and validated package digests. Never interpolate test output into the summary.
export function results(suite, output, status) {
  const log = stripVTControlCharacters(output).replaceAll("\r", "");
  const row = { status, passed: 0, failed: 0, skipped: 0 };
  const number = pattern => Number(log.match(pattern)?.[1] ?? 0);
  if (suite === "frontend" || suite === "extension-hooks") {
    const line = log.match(/^ *Tests +(.+) \((\d+)\) *$/m);
    if (!line) return { status };
    const count = label => Number(line[1].match(new RegExp(`(\\d+) ${label}\\b`))?.[1] ?? 0);
    row.passed = count("passed");
    row.failed = count("failed");
    row.skipped = count("skipped") + count("todo");
    if (row.passed + row.failed + row.skipped !== Number(line[2])) return { status };
  } else if (suite === "contract") {
    if (!/^\d+ (passing|failing)\b/m.test(log)) return { status };
    row.passed = number(/^(\d+) passing\b/m);
    row.failed = number(/^(\d+) failing\b/m);
    row.skipped = number(/^(\d+) (?:pending|skipped)\b/m);
  } else if (suite === "mobile") {
    if (!/^[ℹ#] tests \d+/m.test(log)) return { status };
    row.passed = number(/^[ℹ#] pass (\d+)/m);
    row.failed = number(/^[ℹ#] fail (\d+)/m);
    row.skipped = number(/^[ℹ#] skipped (\d+)/m) + number(/^[ℹ#] todo (\d+)/m);
    if (row.passed + row.failed + row.skipped !== number(/^[ℹ#] tests (\d+)/m)) return { status };
  } else {
    if (!/^ *\d+ pass *$/m.test(log) || !/^ *\d+ fail *$/m.test(log)) return { status };
    row.passed = number(/^ *(\d+) pass *$/m);
    row.failed = number(/^ *(\d+) fail *$/m);
    row.skipped = number(/^ *(\d+) skip *$/m) + number(/^ *(\d+) todo *$/m);
    const coverage = log.match(/^All files +\| +[\d.]+ +\| +([\d.]+) +\|/m);
    if (coverage) row.lines = Number(coverage[1]);
  }
  return row;
}

const labels = { success: "✅ Passed", failure: "❌ Failed", cancelled: "⏹ Cancelled", skipped: "⏭ Skipped" };
const label = status => labels[status] ?? "⚠️ No report";
export function summary(reports) {
  const ids = Object.keys(suites);
  const ready = ids.filter(id => reports[id]?.status === "success").length;
  const tests = ids.filter(id => id !== "chromium");
  const lines = [
    `## Keyvault · ${ready} of ${ids.length} suites passed`, "",
    "| Test suite | Job | Passed | Failed | Skipped or todo |",
    "| --- | --- | ---: | ---: | ---: |",
  ];
  const counts = ["passed", "failed", "skipped"];
  for (const id of tests) {
    const row = reports[id];
    lines.push(`| ${suites[id]} (\`${id}\`) | ${label(row?.status)} | ${counts.map(k => row?.[k] ?? "—").join(" | ")} |`);
  }
  if (tests.every(id => reports[id]?.passed != null)) {
    const totals = counts.map(k => tests.reduce((n, id) => n + reports[id][k], 0));
    lines.push(`| **Total across six suites** | | **${totals.join("** | **")}** |`);
  } else lines.push("", "Totals withheld because at least one test count is unavailable.");
  lines.push("", `### Chromium end to end · ${label(reports.chromium?.status)}`, "",
    "Browser steps are reported separately from individual tests.", "");
  for (const [i, name] of [
    "ZIP extraction and comparison of all packaged runtime files with the build",
    "Installation, isolation, locking, fill and passkey approval",
    "Sync privacy, CSV imports, exports, panel navigation and recovery with local or simulated services",
    "Independent edits, authenticator enrollment and simulated GitHub device authorization (separate development build for authorization)",
  ].entries()) lines.push(`- ${label(reports.chromium?.steps?.[i])} · ${name}`);
  const digest = reports.chromium?.digest;
  if (reports.chromium?.steps?.[0] === "success" && typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest)) {
    lines.push("", "**CI-built extension ZIP SHA-256**", "", "`" + digest + "`");
  }
  const unit = reports["browser-extension"], ui = reports["extension-hooks"];
  const percent = value => Number.isFinite(value) ? value + "%" : "unavailable";
  lines.push("", "### Extension coverage", "",
    `- **Unit tests** · ${percent(unit?.lines)} lines across files reported by Bun`,
    `- **Mounted UI** · ${percent(ui?.lines)} lines and ${percent(ui?.branches)} branches across extension source`,
    "", "Coverage scopes overlap. Select a job under **All jobs** for its logs. Job status includes build and type checks where applicable.");
  return lines.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { SUITE, STATUS, RUNNER_TEMP, GITHUB_OUTPUT, REPORTS } = process.env;
  if (REPORTS) {
    const reports = Object.fromEntries(Object.entries(JSON.parse(REPORTS))
      .filter(([, value]) => value).map(([id, value]) => [id, JSON.parse(value)]));
    process.stdout.write(summary(reports));
  } else {
    const read = path => {
      try { return readFileSync(path, "utf8"); }
      catch (error) { if (error.code !== "ENOENT") throw error; return ""; }
    };
    const row = SUITE === "chromium"
      ? { status: STATUS, steps: process.env.BROWSER_STEPS.split(" "),
          digest: read(RUNNER_TEMP + "/keyvault.sha256").match(/^([a-f0-9]{64})  /)?.[1] }
      : results(SUITE, read(RUNNER_TEMP + "/suite.log"), STATUS);
    if (SUITE === "extension-hooks") {
      const coverage = read("browser-extension/coverage/hooks/coverage-summary.json");
      if (coverage) {
        const { lines, branches } = JSON.parse(coverage).total;
        Object.assign(row, { lines: lines.pct, branches: branches.pct });
      }
    }
    appendFileSync(GITHUB_OUTPUT, SUITE + "=" + JSON.stringify(row) + "\n");
  }
}
