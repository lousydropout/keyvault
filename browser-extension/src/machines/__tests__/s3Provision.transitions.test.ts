import { expect, it } from "bun:test";
import { createActor, SimulatedClock } from "xstate";
import { s3ProvisionMachine } from "../s3Provision.machine";

const path = ["START", "LISTENING", "OFFER", "REVIEW", "SAVE", "SAVED"] as const;

it("resumes a local draft without a live host and still waits for approval", () => {
  const clock = new SimulatedClock();
  const actor = createActor(s3ProvisionMachine, { clock }).start();
  actor.send({ type: "RESUME" });
  clock.increment(86_400_000);
  expect(actor.getSnapshot().value).toBe("review");
  expect(actor.getSnapshot().can({ type: "START" })).toBe(false);
  expect(actor.getSnapshot().can({ type: "SAVE" })).toBe(true);
  actor.stop();
});

it("requires a reviewed encrypted offer and one save before acknowledgement", () => {
  const actor = createActor(s3ProvisionMachine).start();
  for (const step of path) {
    const state = actor.getSnapshot();
    expect(path.filter(type => state.can({ type }))).toEqual([step]);
    expect(state.context).toEqual({});
    actor.send({ type: step });
  }
  expect(actor.getSnapshot().status).toBe("done");
});

it("can retry a refused bucket grant without accepting another key", () => {
  const actor = createActor(s3ProvisionMachine).start();
  for (const type of path.slice(0, -1)) actor.send({ type });
  actor.send({ type: "RETRY" });
  expect(actor.getSnapshot().value).toBe("review");
  expect(actor.getSnapshot().can({ type: "OFFER" })).toBe(false);
  expect(actor.getSnapshot().can({ type: "SAVE" })).toBe(true);
  actor.stop();
});

it("ignores pending events after cancellation from every setup phase", () => {
  for (let i = 1; i < path.length; i++) {
    const actor = createActor(s3ProvisionMachine).start();
    for (const type of path.slice(0, i)) actor.send({ type });
    actor.send({ type: "STOP" });
    for (const type of path.slice(i)) actor.send({ type });
    expect(actor.getSnapshot().value).toBe("idle");
    actor.stop();
  }
});

it("does not accept a late native connection", () => {
  const clock = new SimulatedClock();
  const actor = createActor(s3ProvisionMachine, { clock }).start();
  actor.send({ type: "START" });
  clock.increment(30_000);
  actor.send({ type: "LISTENING" });
  expect(actor.getSnapshot().value).toBe("idle");
  actor.stop();
});
