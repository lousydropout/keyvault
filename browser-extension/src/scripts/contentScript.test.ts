import { contentScriptSource } from "../scripts/contentScriptFixture";
import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

for (const browser of ["chrome", "firefox"]) {
  const source = await contentScriptSource(browser);

  it(browser + " tolerates a missing extension runtime at injection", () => {
    for (const chrome of [undefined, {}, { runtime: {} }]) {
      expect(() => runInNewContext(source, { chrome, window: {} })).not.toThrow();
    }
  });

  it(browser + " keeps one listener on cached navigation and handles extension reload", () => {
    type Message = (message: object, sender: object, reply: (value: string) => void) => void;
    const listeners = new Set<Message>();
    const runtime = {
      id: "keyvault",
      onMessage: {
        addListener: (fn: Message) => listeners.add(fn),
        removeListener: (fn: Message) => listeners.delete(fn),
      },
    };
    const chrome: { runtime?: typeof runtime } = { runtime };
    const events = new Map<string, (event: { persisted: boolean }) => void>();
    const window = {
      get top() { return this; },
      addEventListener(name: string, fn: (event: { persisted: boolean }) => void) { events.set(name, fn); },
    };
    const location = new URL("https://example.test/login");
    const context = { chrome, window, location, URL };
    runInNewContext(source, context);
    if (browser === "chrome") runInNewContext(source, context);
    expect(listeners.size).toBe(1);
    const [receive] = listeners;
    events.get("pagehide")?.({ persisted: true });
    events.get("pageshow")?.({ persisted: true });
    expect([...listeners]).toEqual([receive]);

    const replies: string[] = [];
    const readOrigin = () => receive({ type: "FROM_EXTENSION", action: "readOrigin" },
      { id: "keyvault" }, value => replies.push(value));
    readOrigin();
    expect(replies).toEqual(browser === "chrome" ? [location.origin] : []);
    replies.length = 0;
    delete chrome.runtime;
    events.get("pagehide")?.({ persisted: true });
    events.get("pageshow")?.({ persisted: true });
    readOrigin();
    expect(replies).toEqual([]);
  });
}

it("leaves HTTPS pages alone when the passkey bridge has no runtime", () => {
  const source = readFileSync(new URL("../../public/passkeyBridge.js", import.meta.url), "utf8");
  const window = {};
  expect(() => runInNewContext(source, {
    chrome: {}, window, top: window, location: { protocol: "https:" }, isSecureContext: true,
  })).not.toThrow();
});
