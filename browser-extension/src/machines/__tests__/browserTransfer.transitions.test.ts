import { expect, it } from "bun:test";
import { createActor } from "xstate";
import { browserTransferMachine, type TransferEvent } from "../browserTransfer.machine";

const paths: Record<"send" | "receive", TransferEvent[]> = {
  send: ["LISTENING", "PAIRED", "CHECK_READY", "READY_VERIFIED", "SEND", "SECRET_SENT", "CHECK_RECEIPT", "CONFIRMED"],
  receive: ["LISTENING", "PAIRED", "ACCEPT", "READY_SENT", "CHECK_SECRET", "SAVED"],
};
const events = Array.from(new Set([...paths.send, ...paths.receive]));

for (const role of ["send", "receive"] as const) {
  const path = paths[role];
  it(`${role} permits exactly the next protocol event or close at each step`, () => {
    const actor = createActor(browserTransferMachine, { input: { role } }).start();
    for (let i = 0; i <= path.length; i++) {
      const state = actor.getSnapshot();
      expect(state.context).toEqual({ role });
      expect(state.can({ type: "CLOSE" })).toBe(true);
      expect(events.filter(type => state.can({ type }))).toEqual(path.slice(i, i + 1));
      if (i < path.length) actor.send({ type: path[i] });
    }
    expect(actor.getSnapshot().value).toBe(role === "send" ? "confirmed" : "saved");
    actor.stop();
  });

  it(`${role} ignores late completions after closing at any point`, () => {
    for (let i = 0; i <= path.length; i++) {
      const actor = createActor(browserTransferMachine, { input: { role } }).start();
      for (const type of path.slice(0, i)) actor.send({ type });
      actor.send({ type: "CLOSE" });
      for (const type of path) actor.send({ type });
      expect(actor.getSnapshot().value).toBe("closed");
      expect(actor.getSnapshot().status).toBe("done");
    }
  });
}
