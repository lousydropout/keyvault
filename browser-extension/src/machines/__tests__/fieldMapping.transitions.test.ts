import { expect, it } from "bun:test";
import { createActor } from "xstate";
import { fieldMappingMachine } from "../fieldMapping.machine";

const fields = [
  { role: "text", label: "Account", target: { name: "account" } },
  { role: "username", label: "User", target: { name: "user" } },
  { role: "password", label: "Password", target: { name: "pwd" } },
] as const;

it("opts into extras, preserves standard targets and drops old test results on changes", () => {
  const actor = createActor(fieldMappingMachine).start();
  const selected = () => actor.getSnapshot().context.preview?.map(field => field.selected);
  actor.send({ type: "DETECT" });
  actor.send({ type: "DETECTED", fields: fields.map(row => ({ ...row, value: "ignored" })) });
  expect(JSON.stringify(actor.getSnapshot().context)).not.toContain("ignored");
  expect(selected()).toEqual([false, true, true]);
  actor.send({ type: "TOGGLE", index: 0 });
  actor.send({ type: "TOGGLE", index: 1 });
  expect(selected()).toEqual([true, true, true]);
  actor.send({ type: "TEST" });
  actor.send({ type: "TOGGLE", index: 0 });
  actor.send({ type: "TESTED", matches: ["Account", null, "Password"] });
  expect(actor.getSnapshot().value).toBe("reviewing");
  expect(selected()).toEqual([true, true, true]);
  expect(actor.getSnapshot().context.matches).toHaveLength(3);
  actor.send({ type: "TOGGLE", index: 0 });
  expect(actor.getSnapshot().context.matches).toBeUndefined();
  actor.stop();
});

it("ignores overlaps and late replies after a tab change or cancellation", () => {
  for (const type of ["TEST", "PICK", "DETECT"] as const) {
    const actor = createActor(fieldMappingMachine).start();
    actor.send({ type });
    for (const next of ["DETECT", "PICK", "TEST"] as const)
      expect(actor.getSnapshot().can({ type: next })).toBe(false);
    actor.send({ type: "RESET" });
    actor.send({ type: "DETECTED", fields: [...fields] });
    actor.send({ type: "TESTED", matches: ["old"] });
    actor.send({ type: "FAILED", error: "old" });
    expect(actor.getSnapshot().value).toBe("editing");
    expect(JSON.stringify(actor.getSnapshot().context)).toBe("{}");
    actor.stop();
  }
});

it("keeps selections for retry after a failed test and clears errors on success", () => {
  const actor = createActor(fieldMappingMachine).start();
  actor.send({ type: "DETECT" });
  actor.send({ type: "DETECTED", fields: [...fields] });
  actor.send({ type: "TOGGLE", index: 0 });
  actor.send({ type: "TEST" });
  actor.send({ type: "FAILED", error: "Offline" });
  expect(actor.getSnapshot().context.preview?.[0].selected).toBe(true);
  actor.send({ type: "TEST" });
  actor.send({ type: "TESTED", matches: ["Account"] });
  expect(actor.getSnapshot().context.error).toBeUndefined();
  actor.send({ type: "RESET" });
  actor.send({ type: "TEST" });
  actor.send({ type: "TESTED", matches: [null] });
  expect(actor.getSnapshot().value).toBe("editing");
  actor.stop();
});
