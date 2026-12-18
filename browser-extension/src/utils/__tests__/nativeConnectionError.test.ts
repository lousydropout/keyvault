import { expect, it } from "bun:test";
import { nativeConnectionError } from "../nativeConnectionError";

for (const [reason, advice] of [
  ["Specified native messaging host not found.", "install the helper"],
  ["Access to the specified native messaging host is forbidden.", "blocked the helper"],
  ["Failed to start native messaging host.", "Check Node.js"],
  ["Error when communicating with the native messaging host.", "helper response"],
  ["chrome.runtime.connectNative is not a function", "permission"],
] as const) {
  it("gives specific guidance for " + reason, () => {
    expect(nativeConnectionError(reason)).toContain(advice);
  });
}

it("never echoes arbitrary error text into the panel", () => {
  expect(nativeConnectionError("private information")).toBe(nativeConnectionError());
  expect(nativeConnectionError()).toContain("before sending a setup ID");
});
