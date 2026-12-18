// Locate only the public site name. Account data is absent until expansion.
export async function expandLogin(panel, site) {
  await panel.getByRole("button", { name: /^All sites \(/ }).click();
  const headings = panel.locator("article h2 button");
  const toggle = site ? headings.filter({ hasText: site }).first() : headings.first();
  await toggle.waitFor();
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
}
