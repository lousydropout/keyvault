import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

for (const name of ["chrome", "firefox"]) {
  it(name + " binds publication replies to the top frame, origin and outstanding request", () => {
    const origin = "https://example.test";
    const publicationId = crypto.randomUUID();
    const hash = "0x" + "a".repeat(64);
    const responses: unknown[] = [];
    const posts: string[] = [];
    const listeners = new Set<(event: unknown) => void>();
    let receive!: (message: unknown, sender: unknown, reply: (value: unknown) => void) => unknown;
    const window = {
      get top() { return this; },
      addEventListener(name: string, listener: (event: unknown) => void) {
        if (name === "message") listeners.add(listener);
      },
      removeEventListener(_name: string, listener: (event: unknown) => void) { listeners.delete(listener); },
      postMessage(_data: unknown, target: string) { posts.push(target); },
    };
    const chrome = { runtime: { onMessage: { addListener(fn: typeof receive) { receive = fn; } } } };
    runInNewContext(readFileSync(new URL("./contentScript." + name + ".js", import.meta.url), "utf8"),
      { chrome, window, location: { origin }, setTimeout: () => 1, clearTimeout: () => {} });
    const send = (target: string, action?: string) => receive({
      type: "FROM_EXTENSION", origin: target, action, data: { publicationId },
    }, {}, value => responses.push(value));
    const reply = (type: string, source = window, from = origin, id = publicationId) =>
      listeners.forEach(listener => listener({ source, origin: from, data: { type, publicationId: id, hash } }));
    send("https://other.test");
    expect(posts).toHaveLength(0);
    expect(send(origin, "publicationProbe")).toBe(true);
    reply("KEYVAULT_READY");
    expect(send(origin)).toBe(true);
    reply("KEYVAULT_SUBMITTED", { ...window });
    reply("KEYVAULT_SUBMITTED", window, "https://other.test");
    reply("KEYVAULT_SUBMITTED", window, origin, crypto.randomUUID());
    expect(responses).toEqual([{ ready: true }]);
    reply("KEYVAULT_SUBMITTED");
    expect(posts).toEqual([origin, origin]);
    expect(responses).toEqual([{ ready: true }, { hash }]);
    expect(listeners.size).toBe(0);
  });
}
