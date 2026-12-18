import { assign, fromPromise, setup } from "xstate";
import type { Check } from "../../../shared/backupHealth";

// Implementations close over session-bound capabilities. A failed destination
// must not prevent sibling copies from settling or the subsequent read check.
const task = fromPromise<void>(async () => { throw Error("Missing backup operation"); });
export const replicationMachine = setup({
  actors: { replicate: task, verify: task },
  types: { events: {} as { type: "CANCEL" } },
}).createMachine({
  initial: "copying",
  on: { CANCEL: ".cancelled" },
  states: {
    copying: { invoke: { src: "replicate", onDone: "checking", onError: "interrupted" } },
    checking: { invoke: { src: "verify", onDone: "complete", onError: "interrupted" } },
    complete: { type: "final" }, interrupted: { type: "final" }, cancelled: { type: "final" },
  },
});

export const backupMachine = setup({
  types: { events: {} as { type: "COPY" | "CHECKPOINT" | "RENEW" | "REMOVE" | "CONFIRM" | "CANCEL" | "DONE" | "FAILED" } },
}).createMachine({
  initial: "idle",
  states: {
    idle: { on: { COPY: "working", CHECKPOINT: "working", RENEW: "renew", REMOVE: "remove" } },
    renew: { on: { DONE: "idle", CANCEL: "idle" } },
    remove: { on: { CONFIRM: "working", CANCEL: "idle" } },
    working: { on: { DONE: "idle", FAILED: "idle" } },
  },
});

export const verificationMachine = setup({
  types: {
    context: {} as { mode: Check },
    events: {} as { type: "MODE"; mode: Check } | { type: "RUN"; files: boolean } |
      { type: "UPDATE" | "COPIED" | "FAILED" | "DONE" | "CANCEL" },
  },
}).createMachine({
  initial: "ready",
  context: { mode: "quick" },
  on: { CANCEL: ".ready" },
  states: {
    ready: {
      on: {
        MODE: { actions: assign({ mode: ({ event }) => event.mode }) },
        RUN: { guard: ({ context, event }) => context.mode !== "recovery" || event.files, target: "checking" },
        UPDATE: "copying",
      },
    },
    copying: { on: { COPIED: "checking", FAILED: "ready" } },
    checking: { on: { DONE: "ready", FAILED: "ready" } },
  },
});

export const helperCheckMachine = setup({
  types: { events: {} as { type: "CONNECT" | "LISTEN" | "REQUEST" | "RUN" | "REPORT" | "CLOSE" } },
}).createMachine({
  initial: "idle",
  on: { CLOSE: ".idle" },
  states: {
    idle: { on: { CONNECT: "connecting" } },
    connecting: { on: { LISTEN: "waiting" } },
    waiting: { on: { REQUEST: "review" } },
    review: { on: { RUN: "running" } },
    running: { on: { REPORT: "sending" } },
    sending: {},
  },
});
