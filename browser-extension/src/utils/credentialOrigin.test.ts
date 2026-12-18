import { expect, it } from "bun:test";
import { credentialOrigin } from "./credentialOrigin";

it("keeps the full origin across shared domains, ports and IP addresses", () => {
  expect(credentialOrigin("https://Bank.co.uk/login")).toBe("https://bank.co.uk");
  expect(credentialOrigin("https://a.github.io")).not.toBe(credentialOrigin("https://b.github.io"));
  expect(credentialOrigin("https://127.0.0.1:8443/path")).toBe("https://127.0.0.1:8443");
  expect(credentialOrigin("https://example.com:443")).toBe("https://example.com");
});
it("refuses ambiguous legacy hosts and untrusted schemes", () => {
  for (const url of ["co.uk", "example.com", "http://example.com", "https://a@b", "file:///a", "https://"]) {
    expect(credentialOrigin(url)).toBeNull();
  }
});

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

for (const browser of ["chrome", "firefox"]) {
  it(browser + " checks the live origin again before touching the page", () => {
    const source = readFileSync(new URL("../scripts/contentScript." + browser + ".js", import.meta.url), "utf8");
    let receive!: (message: object, sender: { id: string }, reply: (value: unknown) => void) => void;
    const sender = { id: "keyvault" };
    let queries = 0;
    const page = { addEventListener() {}, top: null as unknown };
    page.top = page;
    const location = { origin: "https://other.example", protocol: "https:" };
    runInNewContext(source, {
      window: page, location,
      document: { querySelectorAll() { queries++; return []; } },
      chrome: { runtime: { id: sender.id, onMessage: { addListener(fn: typeof receive) { receive = fn; } } } },
    });
    const message = { type: "FROM_EXTENSION", action: "fillCredentials",
      username: "synthetic", password: "synthetic", expectedOrigin: "https://bank.example" };
    receive(message, sender, () => {});
    expect(queries).toBe(0);
    location.origin = message.expectedOrigin;
    receive(message, { id: "other" }, () => {});
    expect(queries).toBe(0);
    receive({ ...message, expectedOrigin: undefined }, sender, () => {});
    expect(queries).toBe(0);
    receive(message, sender, () => {});
    expect(queries).toBeGreaterThan(0);
  });
}
