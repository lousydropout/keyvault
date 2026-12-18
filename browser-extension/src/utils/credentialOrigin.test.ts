import { contentScriptSource } from "../scripts/contentScriptFixture";
import { expect, it } from "bun:test";
import { credentialOrigin, groupLogins, loginMatch, validLinkedSites, vaultMatch } from "./credentialOrigin";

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

it("distinguishes exact HTTPS origins from hostname-only logins", () => {
  expect(loginMatch("https://browserbase.com/sign-in", "https://browserbase.com")).toBe("exact");
  expect(loginMatch("https://login.example.com:8443", "https://login.example.com:8443")).toBe("exact");
  expect(loginMatch("browserbase.com", "https://browserbase.com")).toBe("host");
  expect(loginMatch("login.example.com", "https://login.example.com")).toBe("host");
});

it("matches a base domain on a subdomain, with public and private suffixes", () => {
  for (const url of ["apple.com", "https://Apple.com/account"]) {
    expect(loginMatch(url, "https://account.apple.com")).toBe("host");
  }
  expect(loginMatch("example.co.uk", "https://accounts.example.co.uk")).toBe("host");
  expect(loginMatch("tenant.github.io", "https://login.tenant.github.io")).toBe("host");
});

it("limits additional websites to the saved HTTPS origin and port", () => {
  const sites = ["https://other.com", "https://login.example.org:8443"];
  for (const site of sites) expect(loginMatch("https://example.com", site, sites)).toBe("exact");
  for (const site of ["http://other.com", "https://child.other.com", "https://other.com.fake.test",
    "https://login.example.org", "https://login.example.org:9443"])
    expect(loginMatch("https://example.com", site, sites)).toBe("none");
});

it("accepts only nonempty lists of distinct canonical HTTPS origins", () => {
  const valid = "https://example.com";
  expect(validLinkedSites([valid, "https://login.example.com:8443"])).toBe(true);
  for (const value of [null, [], valid, [valid, valid], [true], ["http://example.com"], ["example.com"],
    ["https://user:password@example.com"], [valid + "/path"], [valid + "?private"], [valid + "#secret"]])
    expect(validLinkedSites(value)).toBe(false);
});

it("matches every parent of the AWS console within the same registrable domain", () => {
  const origin = "https://us-east-1.console.aws.amazon.com";
  for (const url of ["amazon.com", "aws.amazon.com", "https://AWS.amazon.com/login", "console.aws.amazon.com"])
    expect(loginMatch(url, origin)).toBe("host");
  expect(loginMatch("signin.aws.amazon.com", origin)).toBe("none");
  expect(loginMatch("aws.amazon.com", "https://us-east-1.signin.aws.amazon.com")).toBe("host");
  expect(loginMatch("account.apple.com", "https://child.account.apple.com")).toBe("host");
  expect(loginMatch("login.tenant.github.io", "https://eu.login.tenant.github.io")).toBe("host");
});

it("rejects parents, siblings, lookalikes, tenant boundaries and insecure sites", () => {
  for (const [url, origin] of [
    ["https://id.apple.com", "https://account.apple.com"],
    ["aws.amazon.com", "https://notaws.amazon.com"],
    ["aws.amazon.com", "https://aws.amazon.com.evil.com"],
    ["aws.amazon.com", "https://us-east-1.console.aws.amazon.com:8443"],
    ["https://aws.amazon.com:8443", "https://console.aws.amazon.com:8443"],
    ["amazonaws.com", "https://bucket.s3.amazonaws.com"],
    ["s3.amazonaws.com", "https://bucket.s3.amazonaws.com"],
    ["login.tenant.github.io", "https://login.other.github.io"],
    ["localhost", "https://sub.localhost"],
    ["unknown.test", "https://sub.unknown.test"],
    ["https://account.apple.com", "https://apple.com"],
    ["apple.com", "https://notapple.com"],
    ["apple.com", "https://apple.com.fake.test"],
    ["apple.com", "https://account.apple.com:444"],
    ["Apple", "https://account.apple.com"],
    ["github.io", "https://tenant.github.io"],
    ["foo.github.io", "https://bar.github.io"],
    ["co.uk", "https://example.co.uk"],
    ["http://apple.com", "https://apple.com"],
    ["https://apple.com", "http://apple.com"],
    ["https://apple.com:7777", "https://account.apple.com"],
    ["https://user@apple.com", "https://apple.com"],
    ["apple.com", "invalid"],
  ]) expect(loginMatch(url, origin)).toBe("none");
});

import { runInNewContext } from "node:vm";

for (const browser of ["chrome", "firefox"]) {
  it(browser + " checks the live origin again before touching the page", async () => {
    const source = await contentScriptSource(browser);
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

it("groups HTTPS paths and bare hosts in first-match order without merging accounts", () => {
  const logins = ["https://EXAMPLE.com:443/login", "https://other.example", "example.COM", "https://example.com/b"]
    .map((url, id) => ({ id, url }));
  expect([...groupLogins(logins).values()]).toEqual([
    { site: "example.com", accounts: [logins[0], logins[2], logins[3]] },
    { site: "other.example", accounts: [logins[1]] },
  ]);
  expect(groupLogins([]).size).toBe(0);
});

it("keeps subdomains, nonstandard ports, unsafe URLs and arbitrary labels separate", () => {
  const urls = ["example.com", "https://www.example.com", "https://example.com:8443",
    "http://example.com", "https://foo@example.com", "Example", "__proto__", ""];
  expect(groupLogins(urls.map(url => ({ url }))).size).toBe(urls.length);
});

it("groups by saved site even when an additional site matches only one account", () => {
  const linked = { url: "example.com", linkedSites: ["https://other.example"] };
  const second = { url: "example.com" };
  const groups = groupLogins([linked, second, { url: "https://other.example" }]);
  expect([...groups.values()].map(group => group.accounts.length)).toEqual([2, 1]);
  expect(loginMatch(second.url, linked.linkedSites[0])).toBe("none");
});

const passkeyLogin = { url: "webauthn.io", hasPassword: false, passkeys: [{ rpId: "webauthn.io" }] };

it.each(["webauthn.io", "https://webauthn.io/login", "Label", "https://login.webauthn.io"])(
  "recognizes the exact passkey domain for %s", url => {
    expect(vaultMatch({ ...passkeyLogin, url }, "https://webauthn.io")).toMatchObject({
      rank: "exact", passkeySite: true, passwordMatch: "none", canAdd: false,
    });
  });

it("requires a saved or linked address for subdomains and nonstandard ports", () => {
  for (const origin of ["https://signin.webauthn.io", "https://webauthn.io:8443"]) {
    expect(vaultMatch(passkeyLogin, origin)).toMatchObject({ rank: "none", canAdd: true });
    const linked = { ...passkeyLogin, linkedSites: [origin] };
    expect(vaultMatch(linked, origin)).toMatchObject({ rank: "exact", passkeySite: true, canAdd: false });
    expect(vaultMatch(linked, "https://child.signin.webauthn.io").rank).toBe("none");
  }
  expect(vaultMatch({ ...passkeyLogin, url: "https://webauthn.io:8443" }, "https://webauthn.io").rank).toBe("none");
});

it.each([null, "http://webauthn.io", "https://evilwebauthn.io", "https://webauthn.io.example.com"])(
  "rejects unrelated or unverified passkey targets including existing links on %s", origin => {
    const login = { ...passkeyLogin, linkedSites: origin ? [origin] : [] };
    expect(vaultMatch(login, origin)).toMatchObject({ rank: "none", passkeySite: false, canAdd: false });
  });

it("never uses a passkey domain to authorize a password fill", () => {
  const mixed = { ...passkeyLogin, url: "https://other.test", hasPassword: true };
  expect(vaultMatch(mixed, "https://webauthn.io")).toMatchObject({ rank: "exact", passwordMatch: "none" });
  const tenant = { ...passkeyLogin, passkeys: [{ rpId: "github.io" }] };
  expect(vaultMatch(tenant, "https://tenant.github.io").canAdd).toBe(false);
});
