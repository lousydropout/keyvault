import { describe, expect, it } from "bun:test";
import { createActor, fromPromise, SimulatedClock, waitFor } from "xstate";
import { primaryMachine, syncScheduleMachine } from "../primary.machine";
import { backupMachine, helperCheckMachine, replicationMachine, verificationMachine } from "../backups.machine";
import { cacheSyncMachine } from "../wallet.machine";

describe("primary storage", () => {
  it("excludes sync, storage changes and disconnect from one another", () => {
    const actor = createActor(primaryMachine).start();
    for (const begin of ["SYNC", "MOVE", "DISCONNECT"] as const) {
      actor.send({ type: begin });
      for (const type of ["SYNC", "MOVE", "DISCONNECT"] as const)
        expect(actor.getSnapshot().can({ type })).toBe(false);
      actor.send({ type: begin === "MOVE" ? "RETURN" : "FAILED" });
      expect(actor.getSnapshot().value).toBe("ready");
    }
  });

  it("requires one valid choice per conflict before resolving", () => {
    const actor = createActor(primaryMachine).start();
    actor.send({ type: "SYNC" });
    actor.send({ type: "CONFLICT", count: 2 });
    for (const index of [-1, 0.5, 2, NaN])
      expect(actor.getSnapshot().can({ type: "CHOOSE", index, side: "remote" })).toBe(false);
    actor.send({ type: "CHOOSE", index: 1, side: "remote" });
    actor.send({ type: "CHOOSE", index: 1, side: "local" });
    actor.send({ type: "RESOLVE" });
    actor.send({ type: "SYNC" });
    expect(actor.getSnapshot().value).toBe("review");
    actor.send({ type: "CHOOSE", index: 0, side: "remote" });
    actor.send({ type: "RESOLVE" });
    expect(actor.getSnapshot().value).toBe("syncing");
    expect(actor.getSnapshot().context.choices).toEqual({ 0: "remote", 1: "local" });
  });

  it("preserves decisions across failures but drops them on a new version", () => {
    const actor = createActor(primaryMachine).start();
    actor.send({ type: "SYNC" });
    actor.send({ type: "CONFLICT", count: 1 });
    actor.send({ type: "CHOOSE", index: 0, side: "local" });
    for (const type of ["DISCONNECT", "RESOLVE"] as const) {
      actor.send({ type });
      actor.send({ type: "FAILED" });
      expect(actor.getSnapshot().value).toBe("review");
      expect(actor.getSnapshot().can({ type: "RESOLVE" })).toBe(true);
    }
    actor.send({ type: "RESOLVE" });
    actor.send({ type: "CONFLICT", count: 1 });
    expect(actor.getSnapshot().can({ type: "RESOLVE" })).toBe(false);
    actor.send({ type: "DISCONNECT" });
    actor.send({ type: "DISCONNECTED" });
    expect(actor.getSnapshot().context).toEqual({ count: 0, choices: {} });
  });

  it("debounces edits independently of the periodic check and cancels both on stop", () => {
    const clock = new SimulatedClock();
    const actor = createActor(syncScheduleMachine, { clock }).start();
    const calls: string[] = [];
    actor.on("*", e => calls.push(e.type));
    actor.send({ type: "START" });
    clock.increment(59000);
    actor.send({ type: "EDIT" });
    clock.increment(800);
    actor.send({ type: "EDIT" });
    clock.increment(200);
    expect(calls).toEqual(["poll"]);
    clock.increment(700);
    expect(calls).toEqual(["poll", "flush"]);
    actor.send({ type: "EDIT" });
    actor.send({ type: "CLEAN" });
    clock.increment(60000);
    actor.send({ type: "WAKE" });
    actor.send({ type: "EDIT" });
    actor.send({ type: "STOP" });
    actor.send({ type: "WAKE" });
    clock.increment(60000);
    expect(calls).toEqual(["poll", "flush", "poll", "poll"]);
    actor.stop();
  });

  it("coalesces wallet checks without repeating a user's resolution", () => {
    const actor = createActor(cacheSyncMachine).start();
    actor.send({ type: "START" });
    actor.send({ type: "RESOLVE" });
    expect(actor.getSnapshot().can({ type: "RESOLVE" })).toBe(false);
    actor.send({ type: "RUN" });
    expect(actor.getSnapshot().value).toBe("queued");
    expect(actor.getSnapshot().can({ type: "RUN" })).toBe(false);
    actor.send({ type: "FINISH" });
    expect(actor.getSnapshot().value).toBe("idle");
    actor.send({ type: "RUN" });
    actor.send({ type: "STOP" });
    actor.send({ type: "FINISH" });
    expect(actor.getSnapshot().value).toBe("off");
  });
});

describe("backups", () => {
  it("blocks overlapping operations and requires explicit removal confirmation", () => {
    const actor = createActor(backupMachine).start();
    expect(actor.getSnapshot().can({ type: "CONFIRM" })).toBe(false);
    for (const type of ["COPY", "RENEW", "CHECKPOINT", "REMOVE"] as const) {
      actor.send({ type });
      expect(actor.getSnapshot().can({ type: "REMOVE" })).toBe(false);
      expect(actor.getSnapshot().can({ type: "COPY" })).toBe(false);
      if (type === "REMOVE") actor.send({ type: "CONFIRM" });
      actor.send({ type: "DONE" });
      expect(actor.getSnapshot().value).toBe("idle");
    }
  });

  it("requires recovery files and freezes the check type until completion", () => {
    const actor = createActor(verificationMachine).start();
    actor.send({ type: "MODE", mode: "recovery" });
    actor.send({ type: "RUN", files: false });
    expect(actor.getSnapshot().value).toBe("ready");
    actor.send({ type: "RUN", files: true });
    actor.send({ type: "MODE", mode: "quick" });
    expect(actor.getSnapshot().context.mode).toBe("recovery");
    expect(actor.getSnapshot().value).toBe("checking");
    actor.send({ type: "FAILED" });
    expect(actor.getSnapshot().can({ type: "RUN", files: true })).toBe(true);
  });

  it("waits for a successful copy before the follow-up check", () => {
    const actor = createActor(verificationMachine).start();
    actor.send({ type: "UPDATE" });
    actor.send({ type: "RUN", files: false });
    expect(actor.getSnapshot().value).toBe("copying");
    actor.send({ type: "COPIED" });
    expect(actor.getSnapshot().value).toBe("checking");
    actor.send({ type: "CANCEL" });
    actor.send({ type: "COPIED" });
    expect(actor.getSnapshot().value).toBe("ready");
  });

  it("rejects unsolicited helper reports and late results after close", () => {
    const actor = createActor(helperCheckMachine).start();
    for (const type of ["CONNECT", "LISTEN", "REQUEST", "RUN"] as const) {
      expect(actor.getSnapshot().can({ type: "REPORT" })).toBe(false);
      actor.send({ type });
    }
    expect(actor.getSnapshot().can({ type: "REPORT" })).toBe(true);
    actor.send({ type: "CLOSE" });
    actor.send({ type: "REPORT" });
    expect(actor.getSnapshot().value).toBe("idle");
  });

  it("verifies only after asynchronous replication completes", async () => {
    const calls: string[] = [];
    const actor = createActor(replicationMachine.provide({ actors: {
      replicate: fromPromise(async () => { await Promise.resolve(); calls.push("copied"); }),
      verify: fromPromise(async () => { calls.push("verified"); }),
    } })).start();
    await waitFor(actor, s => s.status === "done");
    expect(actor.getSnapshot().value).toBe("complete");
    expect(calls).toEqual(["copied", "verified"]);
  });

  for (const stage of ["replicate", "verify"]) {
    it("reports interrupted " + stage + " without claiming success", async () => {
      const fail = fromPromise<void>(async () => { throw Error(); });
      const ok = fromPromise<void>(async () => {});
      const actor = createActor(replicationMachine.provide({ actors: {
        replicate: stage === "replicate" ? fail : ok,
        verify: stage === "verify" ? fail : ok,
      } })).start();
      await waitFor(actor, s => s.status === "done");
      expect(actor.getSnapshot().value).toBe("interrupted");
    });
  }

  it("aborts a pending copy and prevents subsequent verification", async () => {
    let request: AbortSignal | undefined;
    let checked = false;
    const actor = createActor(replicationMachine.provide({ actors: {
      replicate: fromPromise<void>(async ({ signal }) => { request = signal; }),
      verify: fromPromise<void>(async () => { checked = true; }),
    } })).start();
    actor.send({ type: "CANCEL" });
    await Promise.resolve();
    expect(request?.aborted).toBe(true);
    expect(actor.getSnapshot().value).toBe("cancelled");
    expect(checked).toBe(false);
  });
});
