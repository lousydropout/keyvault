import { assign, setup } from "xstate";
import type { Destination } from "../storage/types";

type Setup = {
  kind: Destination["kind"];
  mode: "move" | "create" | "restore";
  keyReady: boolean;
  checkpoint: "missing" | "selected" | "skipped";
  error?: string;
};

type SetupEvent =
  | { type: "PROVIDER"; kind: Setup["kind"] }
  | { type: "MODE"; mode: "create" | "restore" }
  | { type: "CHECKPOINT"; choice: Setup["checkpoint"] }
  | { type: "READ" } | { type: "CLEAR" } | { type: "VALIDATED" }
  | { type: "PREPARE" } | { type: "DOWNLOADED" } | { type: "INVALID" }
  | { type: "CONNECT" } | { type: "FAILED" } | { type: "INSTALLED" };

// Backup keys, checkpoint files and provider credentials stay with the form.
// The machine records only whether each prerequisite has been met.
export const cloudSetupMachine = setup({
  types: { input: {} as { moving: boolean }, context: {} as Setup, events: {} as SetupEvent },
  guards: {
    restoring: ({ context }) => context.mode === "restore",
    ready: ({ context }) => context.keyReady &&
      (context.mode !== "restore" || context.checkpoint !== "missing"),
  },
  actions: {
    resetKey: assign({ keyReady: false, error: undefined }),
    keyReady: assign({ keyReady: true, error: undefined }),
  },
}).createMachine({
  id: "cloudSetup",
  context: ({ input }) => ({
    kind: "s3", mode: input.moving ? "move" : "create", keyReady: false, checkpoint: "missing",
  }),
  initial: "editing",
  states: {
    editing: {
      on: {
        PROVIDER: {
          guard: ({ context, event }) => event.kind !== context.kind,
          actions: assign({ kind: ({ event }) => event.kind, checkpoint: "missing" }),
        },
        MODE: {
          guard: ({ context, event }) => context.mode !== "move" && context.mode !== event.mode,
          actions: ["resetKey", assign({ mode: ({ event }) => event.mode, checkpoint: "missing" })],
        },
        CHECKPOINT: { guard: "restoring", actions: assign({ checkpoint: ({ event }) => event.choice }) },
        CLEAR: { guard: "restoring", actions: "resetKey" },
        READ: { guard: "restoring", target: "validating", actions: "resetKey" },
        PREPARE: { guard: ({ context }) => context.mode === "create", target: "preparing", actions: "resetKey" },
        DOWNLOADED: { guard: ({ context }) => context.mode === "move", actions: "keyReady" },
        CONNECT: { guard: "ready", target: "connecting" },
      },
    },
    validating: {
      on: {
        // Reading and validating the key may finish after the user selects the checkpoint.
        CHECKPOINT: { actions: assign({ checkpoint: ({ event }) => event.choice }) },
        VALIDATED: { target: "editing", actions: "keyReady" },
        INVALID: { target: "editing", actions: assign({ error: "Choose your original Keyvault backup JSON file." }) },
      },
    },
    preparing: {
      on: {
        DOWNLOADED: { target: "editing", actions: "keyReady" },
        INVALID: { target: "editing", actions: assign({ error: "Could not prepare the vault key." }) },
      },
    },
    connecting: { on: { FAILED: "editing", INSTALLED: "installed" } },
    installed: { type: "final" },
  },
});
