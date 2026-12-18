import { assign, setup } from "xstate";

// File contents, logins and conflict choices belong to the short-lived
// preview. Only counts and user-facing validation messages enter the machine.
type Counts = { added: number; updated: number; skipped: number };
type Event =
  | { type: "LOAD" } | { type: "PARSED" } | { type: "INVALID"; message: string }
  | { type: "REVIEW"; counts: Counts } | { type: "BACK" } | { type: "SAVE" }
  | { type: "STALE" } | { type: "FAILED" } | { type: "SAVED" };

export const browserImportMachine = setup({
  types: { context: {} as { counts?: Counts; error?: string }, events: {} as Event },
  actions: { clear: assign({ counts: undefined, error: undefined }) },
}).createMachine({
  id: "browserImport",
  context: {},
  initial: "choose",
  states: {
    choose: { on: { LOAD: { target: "reading", actions: "clear" } } },
    reading: {
      on: {
        PARSED: "preview",
        INVALID: { target: "choose", actions: assign({ error: ({ event }) => event.message }) },
      },
    },
    preview: {
      on: {
        REVIEW: {
          guard: ({ event }) => event.counts.added > 0 || event.counts.updated > 0,
          target: "confirm",
          actions: assign({ counts: ({ event }) => event.counts }),
        },
      },
    },
    confirm: {
      on: {
        BACK: { target: "preview", actions: "clear" },
        SAVE: { target: "saving", actions: assign({ error: undefined }) },
      },
    },
    saving: {
      on: {
        STALE: { target: "choose", actions: assign({
          counts: undefined, error: "Your vault changed. Select the CSV again to review the latest logins.",
        }) },
        FAILED: { target: "confirm", actions: assign({
          error: "Could not save the import. Check available browser storage and try again.",
        }) },
        SAVED: "done",
      },
    },
    done: { type: "final" },
  },
});
