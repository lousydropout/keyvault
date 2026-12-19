import assert from "node:assert/strict";
import test from "node:test";
import { results, summary } from "./ci-summary.mjs";

const success = (suite, output) => results(suite, output, "success");

test("counts each runner once and keeps browser steps outside the total", () => {
  const report = summary({
    "browser-extension": success("browser-extension", "All files | 93.19 | 95.32 |\n 848 pass\n 0 fail"),
    "extension-hooks": success("extension-hooks", " Test Files 32 passed (32)\n Tests 358 passed (358)"),
    frontend: success("frontend", "\x1b[32m Tests 204 passed (204)\x1b[0m"),
    cache: success("cache", "13 pass\n0 fail"),
    contract: success("contract", "37 passing (37 nodejs)"),
    mobile: success("mobile", "ℹ tests 84\nℹ pass 84\nℹ fail 0"),
    chromium: { status: "success", steps: Array(4).fill("success") },
  });
  assert.match(report, /7 of 7 suites passed/);
  assert.match(report, /\*\*1544\*\*/);
  assert.match(report, /95.32% lines/);
  assert.match(report, /simulated GitHub device authorization \(separate development build for authorization\)/);
});

test("accounts for failures, skips and incomplete runs", () => {
  for (const [id, log] of [
    ["extension-hooks", " Tests 1 failed | 2 passed | 3 skipped | 1 todo (7)"],
    ["mobile", "# tests 7\n# pass 2\n# fail 1\n# skipped 4"],
    ["contract", "2 passing (2 nodejs)\n1 failing\n4 pending"],
    ["cache", " 2 pass\n 4 skip\n 1 fail"],
  ]) {
    assert.deepEqual(results(id, log, "failure"), { status: "failure", passed: 2, failed: 1, skipped: 4 });
  }
  const report = summary({
    frontend: results("frontend", "build failed", "failure"),
    chromium: { status: "failure", steps: ["success", "failure", "skipped", "skipped"] },
  });
  assert.match(report, /Totals withheld/);
  assert.match(report, /Failed · Installation/);
  assert.match(report, /Skipped · Sync/);
  assert.match(report, /No report/);
  assert.doesNotMatch(report, /build failed/);
});

test("shows the CI ZIP digest only after a successful package comparison", () => {
  const hash = "a1".repeat(32);
  const report = (digest, step) => summary({ chromium: { status: "failure", steps: [step], digest } });
  assert.ok(report(hash, "success").includes(hash));
  assert.ok(!report(hash, "failure").includes(hash));
  assert.ok(!report(hash + "\n# private log", "success").includes(hash));
  assert.doesNotMatch(report(undefined, "success"), /SHA-256|messaging/);
});
