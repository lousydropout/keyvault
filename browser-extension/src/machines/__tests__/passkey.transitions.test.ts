import { expect, it } from "bun:test";
import { createActor, SimulatedClock } from "xstate";
import { passkeyApprovalMachine, passkeyPanelMachine } from "../passkey.machine";

const request = { kind: "get", rpId: "example.org", origin: "https://example.org",
  challenge: "A".repeat(43), ids: [] } as const;
const prompt = { id: "a".repeat(36), request: { ...request, ids: [] } };

function panel(automatic = true) {
  const clock = new SimulatedClock();
  const actor = createActor(passkeyPanelMachine, { clock, input: { automatic } }).start();
  return { clock, send: actor.send, state: () => actor.getSnapshot(), stop: () => actor.stop() };
}

it("requires manual activation and ignores requests before the handshake", () => {
  const { send, state, clock, stop } = panel(false);
  send({ type: "READY" });
  expect(state().matches("idle")).toBe(true);
  send({ type: "CONNECT" });
  send({ type: "REQUEST", prompt });
  expect(state().context.prompt).toBeUndefined();
  clock.increment(2999);
  expect(state().matches({ active: "connecting" })).toBe(true);
  clock.increment(1);
  send({ type: "READY" });
  expect(state().matches("idle")).toBe(true);
  expect(state().context.error).toContain("disconnected");
  send({ type: "CONNECT" });
  send({ type: "READY" });
  clock.increment(5000);
  expect(state().matches({ active: "ready" })).toBe(true);
  expect(state().context.error).toBeUndefined();
  stop();
});

it("accepts one request and binds completion to the original prompt even if an ID is reused", () => {
  const { send, state, stop } = panel();
  send({ type: "READY" });
  send({ type: "INVALID" });
  expect(state().context.error).toContain("could not verify");
  send({ type: "REQUEST", prompt });
  send({ type: "REQUEST", prompt: { ...prompt, id: "other" } });
  send({ type: "CANCEL", id: "other" });
  expect(state().context.prompt).toBe(prompt);
  expect(state().context.error).toBeUndefined();
  send({ type: "CANCEL", id: prompt.id });
  const next = { ...prompt };
  send({ type: "REQUEST", prompt: next });
  send({ type: "FINISHED", prompt });
  expect(state().context.prompt).toBe(next);
  expect(state().context.serial).toBe(2);
  send({ type: "FINISHED", prompt: next });
  expect(state().matches({ active: "ready" })).toBe(true);
  expect(state().context.prompt).toBeUndefined();
  stop();
});

for (const type of ["STOP", "DISCONNECTED"] as const) {
  it(type + " clears the request and rejects late completions", () => {
    const { send, state, stop } = panel();
    send({ type: "READY" });
    send({ type: "REQUEST", prompt });
    send({ type });
    send({ type: "FINISHED", prompt });
    expect(state().matches("idle")).toBe(true);
    expect(state().context.prompt).toBeUndefined();
    expect(!!state().context.error).toBe(type === "DISCONNECTED");
    stop();
  });
}

it("only allows a retry after verification fails", () => {
  const actor = createActor(passkeyApprovalMachine).start();
  actor.send({ type: "SUCCEEDED" });
  expect(actor.getSnapshot().matches("review")).toBe(true);
  actor.send({ type: "APPROVE" });
  for (const type of ["APPROVE", "DENY", "BROWSER"] as const)
    expect(actor.getSnapshot().can({ type })).toBe(false);
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().matches({ review: "retry" })).toBe(true);
  actor.send({ type: "APPROVE" });
  actor.send({ type: "SUCCEEDED" });
  expect(actor.getSnapshot().status).toBe("done");
  expect(actor.getSnapshot().value).toBe("approved");
});

for (const type of ["DENY", "BROWSER"] as const) {
  it(type + " is terminal and distinct from approval", () => {
    const actor = createActor(passkeyApprovalMachine).start();
    actor.send({ type });
    actor.send({ type: "APPROVE" });
    actor.send({ type: "SUCCEEDED" });
    expect(actor.getSnapshot().status).toBe("done");
    expect(actor.getSnapshot().value).toBe(type === "DENY" ? "denied" : "browser");
  });
}
