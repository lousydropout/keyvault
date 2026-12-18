import { setup } from "xstate";

export const credentialMachine = setup({
  types: { events: {} as
    | { type: "EDIT" | "DELETE" | "CONFIRM" | "CANCEL" | "DONE" | "FAILED" | "VERIFIED" }
    | { type: "FIELDS"; kind: "password" | "username" | "mapped" }
    | { type: "LINK"; allowed: boolean }
    | { type: "FILL"; allowed: boolean; usernameOnly: boolean } },
}).createMachine({
  id: "credential",
  initial: "ready",
  states: {
    ready: {
      on: {
        EDIT: "opening",
        DELETE: "confirm",
        LINK: { guard: ({ event }) => event.allowed, target: "linking" },
        FILL: [
          { guard: ({ event }) => event.allowed && event.usernameOnly, target: "username" },
          { guard: ({ event }) => event.allowed, target: "login" },
        ],
      },
    },
    confirm: { on: { CONFIRM: "deleting", CANCEL: "ready" } },
    deleting: { on: { FAILED: "confirm", DONE: "removed" } },
    removed: { type: "final" },
    opening: { on: { FAILED: "ready", DONE: "ready" } },
    linking: { on: { VERIFIED: "savingLink", FAILED: "ready" } },
    savingLink: { on: { DONE: "ready", FAILED: "ready" } },
    username: { on: { VERIFIED: "checkingUsername", FAILED: "ready" } },
    login: { on: { VERIFIED: "checkingLogin", FAILED: "ready" } },
    checkingUsername: { on: { FIELDS: { guard: ({ event }) => event.kind !== "password", target: "fillingUsername" }, FAILED: "ready" } },
    checkingLogin: { on: { FIELDS: "fillingLogin", FAILED: "ready" } },
    fillingUsername: { on: { DONE: "ready", FAILED: "ready" } },
    fillingLogin: { on: { DONE: "ready", FAILED: "ready" } },
  },
});

// A committed edit cannot be submitted again if navigation fails.
export const editorMachine = setup({
  types: { events: {} as { type: "SAVE"; valid: boolean } |
    { type: "PREPARED" | "SAVED" | "FAILED" | "DELETE" | "CONFIRM" | "BACK" } },
}).createMachine({
  initial: "editing",
  states: {
    editing: {
      on: {
        SAVE: { guard: ({ event }) => event.valid, target: "preparing" },
        DELETE: "confirm",
      },
    },
    confirm: { on: { BACK: "editing", CONFIRM: "deleting" } },
    deleting: { on: { SAVED: "saved", FAILED: "confirm" } },
    preparing: { on: { PREPARED: "saving", FAILED: "editing" } },
    saving: { on: { SAVED: "saved", FAILED: "editing" } },
    saved: { type: "final" },
  },
});

export const sensitiveExportMachine = setup({
  types: { events: {} as { type: "OPEN" | "SUBMIT" | "CANCEL" | "FAILED" | "DONE" } },
}).createMachine({
  initial: "closed",
  on: { CANCEL: ".closed" },
  states: {
    closed: { on: { OPEN: "review" } },
    review: { on: { SUBMIT: "verifying" } },
    verifying: { on: { FAILED: "retry", DONE: "closed" } },
    retry: { on: { SUBMIT: "verifying" } },
  },
});
