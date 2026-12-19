import { setup } from "xstate";

export const providerMachine = setup({
  types: { events: {} as { type: "CLOUD" | "GITHUB" | "CONNECTIONS" | "BACK" } },
}).createMachine({
  initial: "wallet",
  states: {
    wallet: { on: { CLOUD: "cloud", GITHUB: "github", CONNECTIONS: "connections" } },
    cloud: { on: { BACK: "wallet" } },
    github: { on: { BACK: "wallet" } },
    connections: { on: { BACK: "wallet" } },
  },
});

export const walletSetupMachine = setup({
  types: { events: {} as { type: "DISCOVER" | "FAILED" | "CONTINUE" | "RESET" | "IMPORT" | "BACK" }
    | { type: "FOUND"; count: number } },
}).createMachine({
  initial: "loading",
  on: { DISCOVER: ".loading" },
  states: {
    loading: {
      on: {
        FOUND: [
          { guard: ({ event }) => event.count > 1, target: "select" },
          { guard: ({ event }) => event.count === 1, target: "single" },
          { guard: ({ event }) => event.count === 0, target: "fresh" },
        ],
        FAILED: "failed",
      },
    },
    failed: {},
    select: { on: { CONTINUE: "account" } },
    single: { on: { CONTINUE: "account", IMPORT: "restore", RESET: "reset" } },
    account: { on: { IMPORT: "restore", RESET: "reset" } },
    restore: { on: { BACK: "account" } },
    fresh: { on: { IMPORT: "import" } },
    import: { on: { BACK: "fresh" } },
    reset: {},
  },
});

// Visibility changes, edits and poll ticks during a run need one follow-up.
// A selected conflict resolution applies only to the run that accepted it.
export const cacheSyncMachine = setup({
  types: { events: {} as { type: "START" | "RUN" | "RESOLVE" | "FINISH" | "STOP" } },
}).createMachine({
  initial: "off",
  on: { STOP: ".off" },
  states: {
    off: { on: { START: "idle" } },
    idle: { on: { RUN: "syncing", RESOLVE: "syncing" } },
    syncing: { on: { RUN: "queued", FINISH: "idle" } },
    queued: { on: { FINISH: "idle" } },
  },
});

export const publicationMachine = setup({
  types: { events: {} as { type: "OPEN" | "OPENED" | "SEND" | "SENT" | "FAILED" | "RESET" } },
}).createMachine({
  initial: "idle",
  on: { RESET: ".idle" },
  states: {
    idle: { on: { OPEN: "opening" } },
    opening: { on: { OPENED: "ready", FAILED: "idle" } },
    ready: { on: { OPEN: "opening", SEND: "sending" } },
    sending: { on: { SENT: "waiting", FAILED: "ready" } },
    waiting: { on: { OPEN: "opening", SEND: "sending" } },
  },
});
