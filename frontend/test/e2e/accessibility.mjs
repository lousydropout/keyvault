import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

// Optional axe-core 4.10.3 from a separate test install. Never bundled with Keyvault.
export async function checkAccessibility(panel, label) {
  if (!process.env.KEYVAULT_AXE_SOURCE) return;
  assert.match(panel.url(), /^chrome-extension:\/\/[a-p]{32}\//);
  if (!await panel.evaluate(() => Boolean(window.axe))) {
    const source = await readFile(process.env.KEYVAULT_AXE_SOURCE, "utf8");
    assert.equal(createHash("sha256").update(source).digest("hex"),
      "880970c081707360e64f34cea25ff91892f5bc95675b0776925b9709dd8a68bb", "Expected axe-core 4.10.3 axe.min.js");
    await panel.evaluate(source);
  }
  const findings = await panel.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    // Keep form values and page contents out of diagnostics.
    return ["violations", "incomplete"].flatMap(kind =>
      report[kind].map(rule => ({ kind, rule: rule.id, count: rule.nodes.length })));
  });
  console.log("Accessibility", label, panel.viewportSize().width, findings);
  assert.deepEqual(findings, [], label);
}
