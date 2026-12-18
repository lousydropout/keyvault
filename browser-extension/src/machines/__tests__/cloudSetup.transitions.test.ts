import { expect, it } from "bun:test";
import { createActor } from "xstate";
import { cloudSetupMachine } from "../cloudSetup.machine";

function start(moving = false) {
  const actor = createActor(cloudSetupMachine, { input: { moving } }).start();
  const state = () => actor.getSnapshot();
  return { state, send: actor.send, ready: () => state().can({ type: "CONNECT" }) };
}

it("requires a download before creation and recovers from preparation failure", () => {
  const { state, send, ready } = start();
  send({ type: "DOWNLOADED" });
  expect(ready()).toBe(false);
  send({ type: "PREPARE" });
  send({ type: "MODE", mode: "restore" });
  send({ type: "INVALID" });
  expect(state().context.error).toBeTruthy();
  expect(ready()).toBe(false);
  send({ type: "PREPARE" });
  send({ type: "DOWNLOADED" });
  expect(ready()).toBe(true);
  expect(state().context.error).toBeUndefined();
  send({ type: "MODE", mode: "restore" });
  expect(ready()).toBe(false);
});

it("moves only the existing vault after backup, and retries a failed connection", () => {
  const { state, send, ready } = start(true);
  send({ type: "MODE", mode: "restore" });
  send({ type: "PREPARE" });
  expect(state().context.mode).toBe("move");
  expect(ready()).toBe(false);
  send({ type: "DOWNLOADED" });
  expect(ready()).toBe(true);
  send({ type: "CONNECT" });
  send({ type: "PROVIDER", kind: "drive" });
  expect(state().context.kind).toBe("s3");
  expect(ready()).toBe(false);
  send({ type: "FAILED" });
  expect(ready()).toBe(true);
  send({ type: "CONNECT" });
  send({ type: "INSTALLED" });
  expect(state().status).toBe("done");
});

for (const choice of ["selected", "skipped"] as const) {
  it(`requires a validated backup and resets a ${choice} checkpoint on provider change`, () => {
    const { state, send, ready } = start();
    send({ type: "MODE", mode: "restore" });
    send({ type: "VALIDATED" });
    send({ type: "CHECKPOINT", choice });
    expect(ready()).toBe(false);
    send({ type: "READ" });
    send({ type: "VALIDATED" });
    expect(ready()).toBe(true);
    const pending = state();
    send({ type: "PROVIDER", kind: "drive" });
    expect(state()).not.toBe(pending);
    expect(ready()).toBe(false);
    send({ type: "CHECKPOINT", choice });
    expect(ready()).toBe(true);
    send({ type: "READ" });
    send({ type: "INVALID" });
    expect(ready()).toBe(false);
    send({ type: "READ" });
    send({ type: "VALIDATED" });
    send({ type: "CLEAR" });
    expect(ready()).toBe(false);
  });
}

it("retains a checkpoint selected while the backup key is being validated", () => {
  const { send, ready } = start();
  send({ type: "MODE", mode: "restore" });
  send({ type: "READ" });
  send({ type: "CHECKPOINT", choice: "selected" });
  expect(ready()).toBe(false);
  send({ type: "VALIDATED" });
  expect(ready()).toBe(true);
});
