import { setup } from "xstate";

// For a single user action with no intermediate review. Keep form contents,
// exceptions and return values in the caller, never in the event log.
export const operationMachine = setup({
  types: { events: {} as { type: "BEGIN" | "DONE" | "FAILED" } },
}).createMachine({
  initial: "ready",
  states: {
    ready: { on: { BEGIN: "working" } },
    working: { on: { DONE: "ready", FAILED: "failed" } },
    failed: { on: { BEGIN: "working" } },
  },
});
