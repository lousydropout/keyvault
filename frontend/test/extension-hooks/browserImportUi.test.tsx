import { StrictMode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { alice, button, click, startVault } from "./panelFixture";
import BrowserImport from "@/components/BrowserImport";

beforeEach(async () => {
  await startVault([alice]);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

function upload(text: string) {
  const file = { size: text.length, arrayBuffer: async () => new TextEncoder().encode(text).buffer };
  fireEvent.change(screen.getByLabelText("Browser password CSV"), { target: { files: [file] } });
}

it("preserves the selected update across sync changes and back navigation", async () => {
  const props = { readLogins: async () => [alice], close: vi.fn() };
  const view = render(<StrictMode><BrowserImport {...props} /></StrictMode>);
  upload("url,username,password\nhttps://example.test,alice,new-value");
  const action = await screen.findByLabelText("Action for line 2");
  expect(button("Review changes")).toBeDisabled();
  fireEvent.change(action, { target: { value: String(alice.id) } });
  await waitFor(() => expect(button("Review changes")).toBeEnabled());
  view.rerender(<StrictMode><BrowserImport {...props} github={{ repo: "test/example", status: "Syncing" }}/></StrictMode>);
  click("Review changes");
  await screen.findByText("GitHub · test/example");
  click("Back to preview");
  expect(await screen.findByLabelText("Action for line 2")).toHaveValue(String(alice.id));
  expect(view.container.textContent).not.toContain("new-value");
  click("Show from file details");
  await screen.findByText("new-value");
  fireEvent.blur(window);
  await waitFor(() => expect(view.container.textContent).not.toContain("new-value"));
  click("Cancel import");
  expect(props.close).toHaveBeenCalledOnce();
});

it("filters and deselects only matching rows across pages", async () => {
  render(<BrowserImport readLogins={async () => []} close={vi.fn()} />);
  const rows = Array.from({ length: 12 }, (_, i) => "https://test.example,user" + i + ",fake");
  upload(["url,username,password", ...rows].join("\n"));
  await screen.findByText("1 / 2");
  click("Next");
  await screen.findByText("2 / 2");
  fireEvent.input(screen.getByLabelText("Search preview"), { target: { value: "user11" } });
  await screen.findByText("Deselect all (1)");
  click("Deselect all (1)");
  await screen.findByText("11 to add · 0 to update");
  expect(screen.getByLabelText("Import line 13")).not.toBeChecked();
  fireEvent.input(screen.getByLabelText("Search preview"), { target: { value: "" } });
  await screen.findByText("1 / 2");
  expect(screen.getByLabelText("Import line 2")).toBeChecked();
});

it("stops before comparing logins when a pending file read finishes after unmount", async () => {
  const read = vi.fn(async () => [alice]);
  const view = render(<BrowserImport readLogins={read} close={vi.fn()} />);
  let finish!: (data: ArrayBuffer) => void;
  const pending = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  const file = { size: 90, arrayBuffer: () => pending };
  fireEvent.change(screen.getByLabelText("Browser password CSV"), { target: { files: [file] } });
  await waitFor(() => expect(button("Choose CSV")).toHaveAttribute("aria-disabled", "true"));
  expect(button("Choose CSV")).toHaveTextContent("Reading…");
  expect(screen.getAllByRole("status").some(status => status.textContent === "Reading…")).toBe(true);
  const reopen = vi.spyOn(screen.getByLabelText("Browser password CSV"), "click");
  click("Choose CSV");
  expect(reopen).not.toHaveBeenCalled();
  view.unmount();
  expect(read).not.toHaveBeenCalled();
  const csv = new TextEncoder().encode("url,username,password\nhttps://example.test,alice,late");
  finish(csv.buffer);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryByText("Preview logins")).toBeNull();
});
