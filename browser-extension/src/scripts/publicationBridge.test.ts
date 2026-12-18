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
    const chrome = { runtime: { id: "keyvault", onMessage: { addListener(fn: typeof receive) { receive = fn; } } } };
    runInNewContext(readFileSync(new URL("./contentScript." + name + ".js", import.meta.url), "utf8"),
      { chrome, window, location: { origin }, setTimeout: () => 1, clearTimeout: () => {} });
    const send = (target: string, action?: string) => receive({
      type: "FROM_EXTENSION", origin: target, action, data: { publicationId },
    }, { id: "keyvault" }, value => responses.push(value));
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

for (const name of ["chrome", "firefox"]) {
  it(name + " sends only public message-key fields to the selected wallet page", () => {
    const origin = "https://wallet.example.test";
    const location = { origin, pathname: "/other" };
    const posts: unknown[] = [];
    const window = {
      get top() { return this; },
      addEventListener() {},
      postMessage(message: unknown, target: string) { posts.push({ message, target }); },
    };
    let receive!: (message: unknown, sender: unknown, reply: (value: unknown) => void) => void;
    const chrome = { runtime: { id: "keyvault", onMessage: { addListener(fn: typeof receive) { receive = fn; } } } };
    runInNewContext(readFileSync(new URL("./contentScript." + name + ".js", import.meta.url), "utf8"),
      { chrome, window, location });
    const data = { address: "0xabc", pubkey: "synthetic", chainId: 8453 };
    const send = (origin: string) => receive({ origin, type: "FROM_EXTENSION", action: "sharePublicKey",
      data: { ...data, privateKey: "excluded" } }, { id: "keyvault" }, () => {});
    send(origin);
    location.pathname = "/updatePublicKey";
    send("https://other.example.test");
    expect(posts).toHaveLength(0);
    send(origin);
    expect(posts).toEqual([{ target: origin, message: { type: "FROM_EXTENSION", data } }]);
  });
}
