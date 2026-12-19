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

// The panel allows long domains to break anywhere. Check plain text action
// labels separately so a word split over two lines cannot pass a width check.
export async function checkReviewAction(panel, label) {
  const button = panel.getByRole("button", { name: label, exact: true });
  assert(await button.evaluate(action => {
    const box = action.getBoundingClientRect();
    const text = action.firstChild;
    const range = document.createRange();
    for (const word of text.textContent.matchAll(/\S+/g)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      if (range.getClientRects().length !== 1) return false;
    }
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight &&
      action.scrollWidth <= action.clientWidth &&
      action.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  }), label + " must stay readable and reachable at " + panel.viewportSize().width + " CSS px");
}

export async function checkDeleteReview(panel, label) {
  const previous = panel.viewportSize();
  const trigger = panel.getByRole("button", { name: label, exact: true });
  const cancel = panel.getByRole("button", { name: "Cancel", exact: true });
  for (const width of [240, 320]) {
    await panel.setViewportSize({ width, height: 410 });
    await trigger.press("Enter");
    await cancel.waitFor();
    assert(await cancel.evaluate(el => document.activeElement === el), "Focus Cancel before deletion");
    await checkReviewAction(panel, "Cancel");
    await checkReviewAction(panel, "Confirm delete");
    if (width === 240) await panel.keyboard.press("Escape");
    else await cancel.press("Enter");
    assert(await trigger.evaluate(el => document.activeElement === el), "Restore focus after cancelling " + label);
    assert.equal(await cancel.count(), 0);
  }
  await panel.setViewportSize(previous);
}
