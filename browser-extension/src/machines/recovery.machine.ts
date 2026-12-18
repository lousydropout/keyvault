import { assign, setup } from "xstate";
import type { SetupMode } from "../github/storage";

// Keep repository data, account tokens, key and receipt files out of the actor.
type Setup = { mode: SetupMode; provision: boolean; keyReady: boolean; checkpoint: boolean };
const defaults = { provision: false, keyReady: false, checkpoint: false };
export const githubSetupMachine = setup({
  types: {
    context: {} as Setup, input: {} as { moving: boolean },
    events: {} as { type: "NEW" | "RESTORE" | "TOKEN" | "PROVISION" | "CONNECTED" | "INSPECT" | "REPOSITORY" |
      "CREATED" | "BACK" | "DOWNLOADED" | "READ" | "VALIDATED" | "INSTALL" | "INSTALLED" | "FAILED" }
      | { type: "LEGACY" | "CHECKPOINT"; enabled: boolean },
  },
  actions: { reset: assign(defaults) },
  guards: {
    creating: ({ context }) => context.mode === "create" || context.mode === "move",
    restoring: ({ context }) => context.mode === "restore" || context.mode === "legacy",
  },
}).createMachine({
  context: ({ input }) => ({ ...defaults, mode: input.moving ? "move" : "create" }),
  initial: "repository",
  states: {
    repository: {
      entry: "reset",
      on: {
        RESTORE: { guard: ({ context }) => context.mode !== "move", target: "token", actions: assign({ mode: "restore" }) },
        PROVISION: { target: "token", actions: assign({ provision: true }) },
        TOKEN: "token",
      },
    },
    token: {
      on: {
        NEW: { guard: ({ context }) => context.mode !== "move", actions: assign({ mode: "create" }), target: "repository" },
        RESTORE: { guard: ({ context }) => context.mode !== "move", actions: assign({ ...defaults, mode: "restore" }) },
        BACK: { guard: "creating", target: "repository" },
        CONNECTED: "account",
      },
    },
    account: {
      on: {
        BACK: "token",
        LEGACY: { guard: "restoring", actions: assign({ mode: ({ event }) => event.enabled ? "legacy" : "restore" }) },
        INSPECT: "inspecting",
      },
    },
    inspecting: {
      on: {
        FAILED: "account",
        CREATED: { guard: ({ context }) => context.provision, target: "token", actions: "reset" },
        REPOSITORY: { guard: ({ context }) => !context.provision, target: "key", actions: "reset" },
      },
    },
    key: {
      on: {
        BACK: { target: "account", actions: "reset" },
        DOWNLOADED: { guard: "creating", actions: assign({ keyReady: true }) },
        READ: { guard: "restoring", target: "reading", actions: assign({ keyReady: false }) },
        CHECKPOINT: { guard: ({ context }) => context.mode === "restore",
          actions: assign({ checkpoint: ({ event }) => event.enabled }) },
        INSTALL: { guard: ({ context }) => context.keyReady && (context.mode !== "restore" || context.checkpoint),
          target: "installing" },
      },
    },
    reading: {
      on: { VALIDATED: { target: "key", actions: assign({ keyReady: true }) }, FAILED: "key" },
    },
    installing: { on: { INSTALLED: "installed", FAILED: "key" } },
    installed: { type: "final" },
  },
});

export const restoreConnectionsMachine = setup({
  types: { events: {} as { type: "READ" | "REVIEW" | "CHANGE" | "RESTORE" | "VERIFIED" | "SAVED" | "FAILED" } },
}).createMachine({
  initial: "files",
  states: {
    files: { on: { READ: "reading" } },
    reading: { on: { REVIEW: "review", FAILED: "files" } },
    review: { on: { CHANGE: "files", RESTORE: "checking" } },
    checking: { on: { VERIFIED: "restoring", FAILED: "review" } },
    restoring: { on: { SAVED: "complete", FAILED: "review" } },
    complete: { type: "final" },
  },
});

export const reviewConnectionsMachine = setup({
  types: { events: {} as { type: "APPLY"; allowed: boolean } | { type: "DISCARD" | "AUTHORIZED" | "FAILED" | "SAVED" } },
}).createMachine({
  initial: "review",
  states: {
    review: { on: { APPLY: { guard: ({ event }) => event.allowed, target: "authorizing" }, DISCARD: "discarding" } },
    authorizing: { on: { AUTHORIZED: "applying", FAILED: "review" } },
    applying: { on: { SAVED: "complete", FAILED: "review" } },
    discarding: { on: { SAVED: "complete", FAILED: "review" } },
    complete: { type: "final" },
  },
});
