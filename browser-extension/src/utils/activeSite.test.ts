import { expect, test } from "bun:test";
import { hasSiteAccess } from "./siteAccess";
import { activeSite, refreshableOrigin } from "./activeSite";

test.each([
  undefined, "", "chrome://extensions/", "brave://settings/", "about:blank",
  "chrome-extension://abc/side_panel/index.html", "file:///tmp/index.html",
  "http://example.test/login", "https://user:pass@example.test/",
  "https://chromewebstore.google.com/detail/item", "https://chrome.google.com/webstore/detail/item",
])("does not offer a site reload for %s", url => {
  expect(refreshableOrigin({ url })).toBeUndefined();
});

test("only offers refresh on a settled HTTPS tab and drops the path and query", () => {
  const url = "https://example.test:8443/sign-in?code=sample";
  expect(refreshableOrigin({ url, status: "loading" })).toBeUndefined();
  expect(refreshableOrigin({ url, pendingUrl: "chrome://settings" })).toBeUndefined();
  expect(refreshableOrigin({ url, status: "complete" })).toBe("https://example.test:8443");
});

async function withTab(run: () => Promise<void>, url: string | undefined, replies: unknown[], inject: () => void) {
  const previous = globalThis.chrome;
  const tabs = {
    query: async () => [{ id: 7, url, status: "complete" }],
    sendMessage: async () => {
      const reply = replies.shift();
      if (reply === undefined) throw new Error("No receiver");
      return reply;
    },
  };
  try {
    globalThis.chrome = { tabs, permissions: { getAll: async () => ({ origins: ["https://*/*"] }) }, scripting: { executeScript: inject } } as unknown as typeof chrome;
    await run();
  } finally {
    if (previous) globalThis.chrome = previous;
    else Reflect.deleteProperty(globalThis, "chrome");
  }
}

test("only a verified top-frame response can make a login fillable", async () => {
  let attempts = 0;
  await withTab(async () => {
    expect(await activeSite()).toEqual({ id: 7, origin: undefined });
    expect(attempts).toBe(0);
    expect(await activeSite(true)).toEqual({ id: 7, refreshOrigin: "https://example.test" });
    expect(attempts).toBe(1);
  }, "https://example.test/login", [], () => { attempts++; throw new Error("Access withheld"); });
});

test("never offers a reload when the browser hides the URL", async () => {
  let attempts = 0;
  await withTab(async () => {
    expect(await activeSite(true)).toEqual({ id: 7 });
    expect(attempts).toBe(0);
  }, undefined, [], () => { attempts++; });
});

test("checks the site again after repairing a stale content script", async () => {
  let attempts = 0;
  await withTab(async () => {
    expect(await activeSite(true)).toEqual({ id: 7, origin: "https://example.test" });
    expect(await activeSite(true)).toEqual({ id: 7 });
    expect(attempts).toBe(2);
  }, "https://example.test/", [undefined, "https://example.test", undefined, "https://other.test"], () => { attempts++; });
});

test("a retained listener cannot authorize fill after site access is revoked", async () => {
  await withTab(async () => {
    chrome.permissions = { getAll: async () => ({ origins: [] }) } as unknown as typeof chrome.permissions;
    expect((await activeSite()).origin).toBeUndefined();
    expect((await activeSite(true)).origin).toBeUndefined();
  }, undefined, ["https://example.test", "https://example.test"], () => { throw new Error("Access withheld"); });
});

test("temporary grants must confirm the listener origin in the active top frame", async () => {
  const origin = "https://example.test";
  let current = origin;
  await withTab(async () => {
    chrome.permissions = { getAll: async () => ({ origins: [] }) } as unknown as typeof chrome.permissions;
    expect(await activeSite()).toEqual({ id: 7, origin });
    current = "https://different.test";
    expect(await activeSite()).toEqual({ id: 7 });
  }, origin, [origin, origin], async () => [{ result: current }]);
});

test("restricted passkey popups require the original document even when a replacement has the same origin", async () => {
  const origin = "https://example.test";
  await withTab(async () => {
    chrome.permissions = { getAll: async () => ({ origins: [] }) } as unknown as typeof chrome.permissions;
    expect(await hasSiteAccess(7, origin, "original")).toBe(true);
    expect(await hasSiteAccess(7, origin, "replacement")).toBe(false);
    expect(await hasSiteAccess(7, "https://other.test", "original")).toBe(false);
  }, origin, [], async () => [{ result: origin, documentId: "original" }]);
});
