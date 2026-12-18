import { expect, it } from "bun:test";
import { createActor } from "xstate";
import { browserImportMachine } from "../browserImport.machine";

const counts = { added: 0, updated: 1, skipped: 2 };
function start() {
  const actor = createActor(browserImportMachine).start();
  actor.send({ type: "LOAD" });
  return { send: actor.send, state: () => actor.getSnapshot() };
}

it("ignores duplicate reads and clears a parse error on retry", () => {
  const { state, send } = start();
  expect(state().can({ type: "LOAD" })).toBe(false);
  send({ type: "INVALID", message: "Invalid file" });
  expect(state().context.error).toBe("Invalid file");
  send({ type: "LOAD" });
  expect(state().context.error).toBeUndefined();
  send({ type: "PARSED" });
  expect(state().value).toBe("preview");
});

it("requires changes and a review before saving, and forgets counts when going back", () => {
  const { state, send } = start();
  send({ type: "PARSED" });
  send({ type: "REVIEW", counts: { ...counts, updated: 0 } });
  send({ type: "SAVE" });
  expect(state().value).toBe("preview");
  send({ type: "REVIEW", counts });
  expect(state().context.counts).toEqual(counts);
  send({ type: "BACK" });
  expect(state().context.counts).toBeUndefined();
  expect(state().value).toBe("preview");
});

it("allows a failed write to retry once at a time and ignores duplicate submissions", () => {
  const { state, send } = start();
  send({ type: "PARSED" });
  send({ type: "REVIEW", counts });
  send({ type: "SAVE" });
  expect(state().can({ type: "SAVE" })).toBe(false);
  send({ type: "BACK" });
  send({ type: "FAILED" });
  expect(state().context.error).toBeTruthy();
  expect(state().context.counts).toEqual(counts);
  send({ type: "SAVE" });
  expect(state().context.error).toBeUndefined();
  send({ type: "SAVED" });
  expect(state().status).toBe("done");
});

it("requires a fresh review if vault contents changed", () => {
  const { state, send } = start();
  send({ type: "PARSED" });
  send({ type: "REVIEW", counts });
  send({ type: "SAVE" });
  send({ type: "STALE" });
  send({ type: "SAVE" });
  expect(state().value).toBe("choose");
  expect(state().context.counts).toBeUndefined();
  expect(state().context.error).toContain("vault changed");
});
