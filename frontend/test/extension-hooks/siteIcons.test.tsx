import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { SiteIcons, SiteIconSettings, useLoginIcon } from "@/side_panel/siteIcons";
import { iconId } from "@/utils/cloudItems";
import type { ReactNode } from "react";

vi.mock("webextension-polyfill", () => ({ default: {} }));
vi.mock("@/hooks/useBrowserStore", async () => {
  const { useState } = await import("react");
  return { useBrowserStoreLocal: (_key: string, initial: string) => [...useState(initial), true, null] };
});

function browserAccess() {
  const request = vi.fn(async () => true);
  const remove = vi.fn(async () => true);
  const contains = vi.fn(async () => true);
  const fetch = vi.fn(async () => { throw new Error("Cache unavailable"); });
  vi.stubGlobal("chrome", {
    permissions: { request, remove, contains },
    runtime: { getURL: (path: string) => "chrome-extension://test/" + path },
  });
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("crypto", webcrypto);
  return { request, remove, contains, fetch };
}

afterEach(() => vi.unstubAllGlobals());

const site = "https://example.test";
function EditIcon({ active = site, url = site }: { active?: string; url?: string }) {
  return useLoginIcon(url, false, active).editor;
}

function editIcon(active = site, url = site) {
  return render(<SiteIcons.Provider value={{ icons: new Map(), auto: false, removed: new Set() }}>
    <EditIcon active={active} url={url} />
  </SiteIcons.Provider>);
}

it("offers a manual cache action without expanding Site icon or requesting permission on open", async () => {
  const { request, fetch, remove } = browserAccess();
  request.mockResolvedValue(false);
  editIcon();
  expect(request).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Site icon" })).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(screen.getByRole("button", { name: "Cache favicon" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("denied");
  expect(fetch).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it("uses the saved host unless the matching subdomain is explicitly chosen and releases manual access", async () => {
  const { fetch, remove } = browserAccess();
  editIcon("https://us-east-1.console.aws.amazon.com", "aws.amazon.com");
  fireEvent.click(screen.getByRole("button", { name: "Cache favicon" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No cached favicon for aws.amazon.com");
  fireEvent.click(screen.getByRole("button", { name: "Site icon" }));
  fireEvent.click(screen.getByRole("button", { name: "Use favicon from us-east-1.console.aws.amazon.com" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No cached favicon for us-east-1.console.aws.amazon.com");
  expect(remove).toHaveBeenCalledTimes(2);
  expect(vi.mocked(globalThis.fetch).mock.calls.map(([url]) => (url as URL).searchParams.get("pageUrl")))
    .toEqual(["https://aws.amazon.com/", "https://no-icon.invalid/",
      "https://us-east-1.console.aws.amazon.com/", "https://no-icon.invalid/"]);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it.each(["https://aws.amazon.com", "https://evilaws.amazon.com", "https://aws.amazon.com.evil.test", "http://console.aws.amazon.com"])(
  "does not offer a second icon source for %s", active => {
    editIcon(active, "aws.amazon.com");
    fireEvent.click(screen.getByRole("button", { name: "Site icon" }));
    expect(screen.queryByRole("button", { name: /Use favicon from/ })).toBeNull();
  });

function editor(creating: boolean, active = site, removed = new Set<number>()) {
  const value = { icons: new Map(), auto: true, removed };
  return renderHook(() => useLoginIcon(site, creating, active), {
    wrapper: ({ children }: { children: ReactNode }) => <SiteIcons.Provider value={value}>{children}</SiteIcons.Provider>,
  });
}

it("starts with saved icons only and handles denied access without changing modes", async () => {
  const { request, fetch } = browserAccess();
  request.mockResolvedValue(false);
  render(<SiteIconSettings />);
  fireEvent.click(screen.getByRole("button", { name: "Site icons" }));
  expect(screen.getByRole("switch", { name: "Show site icons" })).toBeChecked();
  const auto = screen.getByRole("switch", { name: /Auto-save/ });
  expect(auto).not.toBeChecked();
  fireEvent.click(auto);
  expect(await screen.findByRole("alert")).toHaveTextContent("denied");
  expect(request).toHaveBeenCalledWith({ permissions: ["favicon"] });
  expect(auto).not.toBeChecked();
  expect(fetch).not.toHaveBeenCalled();
});

it("stops collection when icons are hidden and keeps it off after showing them again", async () => {
  const { remove, fetch } = browserAccess();
  render(<SiteIconSettings />);
  fireEvent.click(screen.getByRole("button", { name: "Site icons" }));
  const display = screen.getByRole("switch", { name: "Show site icons" });
  const auto = screen.getByRole("switch", { name: /Auto-save/ });
  fireEvent.click(auto);
  await waitFor(() => expect(auto).toBeChecked());
  fireEvent.click(display);
  await waitFor(() => expect(remove).toHaveBeenCalledWith({ permissions: ["favicon"] }));
  expect(auto).toBeDisabled();
  fireEvent.click(display);
  await waitFor(() => expect(auto).toBeEnabled());
  expect(auto).not.toBeChecked();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([[false, site], [true, "https://sub.example.test"], [true, ""]] as const)(
  "skips automatic capture when creating=%s on %s", async (creating, active) => {
    const { contains, fetch } = browserAccess();
    expect(await editor(creating, active).result.current.prepare()).toBeUndefined();
    expect(contains).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

it("keeps a removed icon absent when creating another login for the same site", async () => {
  const { fetch } = browserAccess();
  const removed = new Set([await iconId("host:example.test")]);
  expect(await editor(true, site, removed).result.current.prepare()).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it("only looks up cached icons on submission and tolerates a failed cache", async () => {
  const { request, fetch } = browserAccess();
  const { result } = editor(true);
  expect(fetch).not.toHaveBeenCalled();
  expect(await result.current.prepare()).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({
    protocol: "chrome-extension:", pathname: "/_favicon/", hostname: "test",
  }), expect.objectContaining({ redirect: "error" }));
});
