import "./vaultFixture";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderSolid } from "./solidFixture";
import { GitHubLink, GitHubTokenGuide } from "@/github/GitHubLink.solid";

afterEach(() => { vi.unstubAllGlobals(); });

it("carries the repository name to GitHub as a single parameter and defaults to private", () => {
  renderSolid(() => GitHubLink({ page: "repository", name: "vault & notes" }));
  const link = screen.getByRole("link") as HTMLAnchorElement;
  const url = new URL(link.href);
  expect(url.origin + url.pathname).toBe("https://github.com/new");
  expect(url.searchParams.get("name")).toBe("vault & notes");
  expect(url.searchParams.get("visibility")).toBe("private");
  expect(link.rel).toContain("noopener");
});

it("explains the two repository permissions and never preselects broad token access", () => {
  renderSolid(() => GitHubTokenGuide({ name: "project-vault" }));
  const guide = screen.getByRole("list", { name: "GitHub token setup" });
  expect(guide).toHaveTextContent("Only select repositories");
  expect(guide).toHaveTextContent("project-vault");
  const access = screen.getByRole("group", { name: "Expected GitHub permissions" });
  expect(access).toHaveTextContent(/Contents\s*Read and write/);
  expect(access).toHaveTextContent(/Metadata\s*Read-only/);
  const url = new URL((screen.getByRole("link") as HTMLAnchorElement).href);
  expect(url.origin + url.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
  expect([...url.searchParams.keys()].sort()).toEqual(["description", "name"]);
});

it("keeps manual instructions visible even if Chrome claims it opened a tab", () => {
  const create = vi.fn().mockResolvedValue({});
  vi.stubGlobal("chrome", { tabs: { create } });
  renderSolid(() => GitHubLink({ page: "repository", name: "keyvault" }));
  const link = screen.getByRole("link") as HTMLAnchorElement;
  expect(screen.getByText(/New repository/)).not.toBeVisible();
  fireEvent.click(link);
  expect(create).toHaveBeenCalledWith({ url: link.href, active: true });
  expect(screen.getByText(/New repository/)).toBeVisible();
  expect(screen.getByText(link.href)).toBeVisible();
});

it("gives a copyable token link and the manual path when Chrome rejects opening a tab", async () => {
  vi.stubGlobal("chrome", { tabs: { create: vi.fn().mockRejectedValue(new Error("blocked")) } });
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  renderSolid(() => GitHubLink({ page: "sync" }));
  const link = screen.getByRole("link") as HTMLAnchorElement;
  fireEvent.click(link);
  expect(await screen.findByText(/couldn’t open a new tab/)).toBeVisible();
  expect(screen.getByText(/Developer settings .* Fine-grained tokens/)).toBeVisible();
  const copy = screen.getByRole("button", { name: "Copy token link" });
  fireEvent.click(copy);
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(link.href);
});
