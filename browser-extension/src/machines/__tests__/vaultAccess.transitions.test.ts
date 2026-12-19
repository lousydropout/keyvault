import { expect, it } from "bun:test";
import { createActor, SimulatedClock } from "xstate";
import { vaultAccessMachine } from "../vaultAccess.machine";

function start() {
  const clock = new SimulatedClock();
  const actor = createActor(vaultAccessMachine, { clock }).start();
  return { clock, send: actor.send, state: () => actor.getSnapshot(), stop: () => actor.stop() };
}

it("can only open from an active resume or submit attempt", () => {
  const { state, send, stop } = start();
  send({ type: "OPENED" });
  expect(state().matches("loading")).toBe(true);
  send({ type: "LOCK" });
  send({ type: "RESUMED" });
  send({ type: "OPENED" });
  expect(state().matches("editing")).toBe(true);
  send({ type: "SUBMIT" });
  const attempt = state();
  send({ type: "SUBMIT" });
  send({ type: "RECOVER" });
  expect(state()).toBe(attempt);
  send({ type: "OPEN_FAILED" });
  expect(state().context.error).toContain("Could not open");
  send({ type: "SUBMIT" });
  expect(state()).not.toBe(attempt);
  expect(state().context.error).toBe("");
  send({ type: "OPENED" });
  expect(state().matches("open")).toBe(true);
  stop();
});

it("handles setup permission denial and a lock while the permission dialog is open", () => {
  const { state, send, stop } = start();
  send({ type: "SETUP", loggedOut: false });
  send({ type: "CHOOSE", frequency: "screen" });
  send({ type: "SUBMIT" });
  send({ type: "DENIED" });
  expect(state().context).toMatchObject({ form: "create", frequency: "screen" });
  expect(state().context.error).toContain("Allow computer lock detection");
  send({ type: "SUBMIT" });
  send({ type: "LOCK" });
  send({ type: "OPENED" });
  expect(state().matches("editing")).toBe(true);
  expect(state().context.form).toBe("create");
  send({ type: "REPLACED" });
  expect(state().context.form).toBe("unlock");
  stop();
});

it("limits recovery to a locked vault and discards a stale success after relocking", () => {
  const { state, send, stop } = start();
  send({ type: "RESUMED" });
  send({ type: "RECOVER" });
  expect(state().matches("open")).toBe(true);
  send({ type: "LOCK" });
  send({ type: "RECOVER" });
  send({ type: "MISMATCH" });
  expect(state().context.form).toBe("recover");
  expect(state().context.error).toContain("match");
  send({ type: "BACK" });
  expect(state().context).toMatchObject({ form: "unlock", error: "" });
  send({ type: "RECOVER" });
  send({ type: "SUBMIT" });
  send({ type: "LOCK" });
  send({ type: "OPENED" });
  expect(state().matches("editing")).toBe(true);
  expect(state().context.form).toBe("unlock");
  stop();
});

it("keeps storage failures closed until a new load", () => {
  const { state, send, stop } = start();
  send({ type: "LOAD_FAILED" });
  send({ type: "RESUMED" });
  send({ type: "SUBMIT" });
  expect(state().matches("failed")).toBe(true);
  send({ type: "RELOAD" });
  send({ type: "RESUMED" });
  expect(state().matches("open")).toBe(true);
  stop();
});

it("remounts after protection changes and cancels the notice timer on lock", () => {
  const { clock, send, state, stop } = start();
  send({ type: "RESUMED" });
  const initial = state().context.generation;
  send({ type: "PROTECTION_CHANGED" });
  expect(state().context.generation).toBe(initial + 1);
  clock.increment(3999);
  expect(state().matches({ open: "updated" })).toBe(true);
  clock.increment(1);
  expect(state().matches({ open: "ready" })).toBe(true);
  send({ type: "PROTECTION_CHANGED" });
  send({ type: "LOCK" });
  clock.increment(5000);
  expect(state().matches("editing")).toBe(true);
  stop();
});

it("dismisses a stale success on the next protection edit without remounting the form", () => {
  const { clock, send, state, stop } = start();
  send({ type: "RESUMED" });
  send({ type: "PROTECTION_CHANGED" });
  const generation = state().context.generation;
  clock.increment(1000);
  expect(state().matches({ open: "updated" })).toBe(true);
  send({ type: "EDIT_PROTECTION" });
  expect(state().matches({ open: "ready" })).toBe(true);
  expect(state().context.generation).toBe(generation);
  send({ type: "PROTECTION_CHANGED" });
  clock.increment(3000);
  expect(state().matches({ open: "updated" })).toBe(true);
  clock.increment(1000);
  expect(state().matches({ open: "ready" })).toBe(true);
  stop();
});

it("keeps the dashboard unmounted until storage clears and ignores late failures", () => {
  const { state, send, stop } = start();
  send({ type: "RESUMED" });
  send({ type: "LOGOUT" });
  send({ type: "LOCK" });
  send({ type: "OPENED" });
  expect(state().matches("clearing")).toBe(true);
  send({ type: "SETUP", loggedOut: true });
  send({ type: "CLEAR_FAILED" });
  expect(state().context).toMatchObject({ loggedOut: true, form: "create", error: "" });
  stop();
});

it("requires unlock on a failed clear", () => {
  const { state, send, stop } = start();
  send({ type: "RESUMED" });
  send({ type: "LOGOUT" });
  send({ type: "CLEAR_FAILED" });
  expect(state().matches("editing")).toBe(true);
  expect(state().context.form).toBe("unlock");
  expect(state().context.error).toContain("Could not clear");
  stop();
});
