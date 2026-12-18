import { assign, setup } from "xstate";

export const protectionMachine = setup({
  types: { events: {} as { type: "EDIT" | "SAVE" | "FAILED" | "SAVED" | "CANCEL" } },
}).createMachine({
  initial: "closed",
  states: {
    closed: { on: { EDIT: "editing" } },
    editing: { on: { SAVE: "saving", CANCEL: "closed" } },
    saving: { on: { FAILED: "editing", SAVED: "closed" } },
  },
});

export const importsMachine = setup({
  types: { events: {} as { type: "PASSWORDS" | "AUTHENTICATORS" | "JSON" | "MERGE" | "CLOSE" | "FINISH" } },
}).createMachine({
  initial: "ready",
  states: {
    ready: { on: { PASSWORDS: "passwords", AUTHENTICATORS: "authenticators", JSON: "reading" } },
    passwords: { on: { CLOSE: "ready" } },
    authenticators: { on: { CLOSE: "ready" } },
    reading: { on: { MERGE: "merging", FINISH: "ready" } },
    merging: { on: { FINISH: "ready" } },
  },
});

export const authenticatorMachine = setup({
  types: { events: {} as { type: "READ" | "EXPORT" | "REVIEW" | "FAILED" | "EXPORTED" | "SAVED" | "RESET" }
    | { type: "SAVE"; count: number } },
}).createMachine({
  initial: "collecting",
  states: {
    collecting: { on: { READ: "reading", EXPORT: "exporting", REVIEW: "review" } },
    reading: { on: { REVIEW: "review", FAILED: "collecting" } },
    exporting: { on: { EXPORTED: "collecting", FAILED: "collecting" } },
    review: {
      on: { SAVE: { guard: ({ event }) => event.count > 0, target: "saving" }, RESET: "collecting" },
    },
    saving: { on: { FAILED: "review", SAVED: "complete" } },
    complete: { type: "final" },
  },
});

type Action = "verify" | "remove" | "delete";
export const contactTrustMachine = setup({
  types: {
    context: {} as { action?: Action },
    events: {} as { type: "SELECT"; action: Action } | { type: "CONFIRM"; checked: boolean } |
      { type: "DONE" | "CANCEL" | "FAILED" },
  },
}).createMachine({
  initial: "idle",
  context: {},
  states: {
    idle: {
      entry: assign({ action: undefined }),
      on: { SELECT: { actions: assign({ action: ({ event }) => event.action }), target: "review" } },
    },
    review: {
      on: { CANCEL: "idle", CONFIRM: {
        guard: ({ context, event }) => context.action !== "verify" || event.checked,
        target: "saving",
      } },
    },
    saving: { on: { DONE: "idle", FAILED: "review" } },
  },
});

export const scannerMachine = setup({
  types: { events: {} as { type: "camera" | "display" | "image" | "STOP" } },
}).createMachine({
  initial: "idle",
  on: { STOP: ".idle", camera: ".camera", display: ".display", image: ".image" },
  states: { idle: {}, camera: {}, display: {}, image: {} },
});
