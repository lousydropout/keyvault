import { assign, emit, setup } from "xstate";

// Conflicting rows, the version and the resolution payload stay with the
// caller. Only numeric positions and the user's choices enter the actor.
type Decisions = { count: number; choices: Record<number, "local" | "remote"> };
const clear = { count: 0, choices: {} };
export const primaryMachine = setup({
  types: {
    context: {} as Decisions,
    events: {} as
      | { type: "SYNC" | "SYNCED" | "FAILED" | "RESOLVE" | "DISCONNECT" | "DISCONNECTED" | "MOVE" | "RETURN" }
      | { type: "CONFLICT"; count: number }
      | { type: "CHOOSE"; index: number; side: "local" | "remote" },
  },
  actions: { clear: assign(clear) },
}).createMachine({
  id: "primary",
  context: clear,
  initial: "ready",
  states: {
    ready: { on: { SYNC: "syncing", MOVE: "moving", DISCONNECT: "disconnecting" } },
    moving: { on: { RETURN: "ready" } },
    syncing: {
      on: {
        SYNCED: { target: "ready", actions: "clear" },
        CONFLICT: { target: "review", actions: assign({ count: ({ event }) => event.count, choices: {} }) },
        FAILED: [{ guard: ({ context }) => context.count > 0, target: "review" }, { target: "ready" }],
      },
    },
    review: {
      on: {
        CHOOSE: {
          guard: ({ context, event }) => Number.isInteger(event.index) && event.index >= 0 && event.index < context.count,
          actions: assign({ choices: ({ context, event }) => ({ ...context.choices, [event.index]: event.side }) }),
        },
        RESOLVE: { guard: ({ context }) => context.count > 0 && Object.keys(context.choices).length === context.count, target: "syncing" },
        DISCONNECT: "disconnecting",
      },
    },
    disconnecting: {
      on: {
        DISCONNECTED: { target: "ready", actions: "clear" },
        FAILED: [{ guard: ({ context }) => context.count > 0, target: "review" }, { target: "ready" }],
      },
    },
  },
});

// A new edit restarts the debounce. Periodic checks remain independent.
export const syncScheduleMachine = setup({
  types: { events: {} as { type: "START" | "STOP" | "EDIT" | "CLEAN" | "WAKE" },
    emitted: {} as { type: "poll" | "flush" } },
}).createMachine({
  initial: "off",
  states: {
    off: { on: { START: "active" } },
    active: {
      type: "parallel",
      on: { STOP: "off", WAKE: { actions: emit({ type: "poll" }) } },
      states: {
        clock: { initial: "waiting", states: {
          waiting: { after: { 60000: { target: "waiting", reenter: true, actions: emit({ type: "poll" }) } } },
        } },
        edits: { initial: "clean", states: {
          clean: { on: { EDIT: "dirty" } },
          dirty: {
            on: { EDIT: { target: "dirty", reenter: true }, CLEAN: "clean" },
            after: { 900: { target: "clean", actions: emit({ type: "flush" }) } },
          },
        } },
      },
    },
  },
});
