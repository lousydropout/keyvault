import { assign, setup } from "xstate";
import type { Frequency } from "../utils/unlockPolicy";

// Only workflow metadata belongs here. Passphrases, recovery codes and key
// material stay in the form and localVault, including during async operations.
type Form = "create" | "unlock" | "recover";
type Context = {
  form: Form;
  frequency: Frequency;
  loggedOut: boolean;
  error: string;
  generation: number;
};
type Event =
  | { type: "REPLACED" } | { type: "RELOAD" } | { type: "LOAD_FAILED" } | { type: "RESUMED" }
  | { type: "SETUP"; loggedOut: boolean } | { type: "LOCK" } | { type: "REVOKE_FAILED" }
  | { type: "CHOOSE"; frequency: Frequency } | { type: "RECOVER" } | { type: "BACK" }
  | { type: "MISMATCH" } | { type: "SUBMIT" } | { type: "DENIED" }
  | { type: "OPENED" } | { type: "OPEN_FAILED" } | { type: "PROTECTION_CHANGED" } | { type: "EDIT_PROTECTION" }
  | { type: "LOGOUT" } | { type: "CLEAR_FAILED" };

const locked = { form: "unlock", frequency: "idle", loggedOut: false, error: "" } as const;
export const vaultAccessMachine = setup({
  types: { context: {} as Context, events: {} as Event },
  actions: {
    reset: assign(locked),
    clearError: assign({ error: "" }),
    remount: assign({ generation: ({ context }) => context.generation + 1 }),
  },
}).createMachine({
  id: "vaultAccess",
  initial: "loading",
  context: { ...locked, generation: 0 },
  on: {
    REPLACED: { target: ".editing", actions: "reset" },
    RELOAD: { target: ".loading", actions: "reset" },
    SETUP: { target: ".editing", actions: assign({
      ...locked, form: "create", loggedOut: ({ event }) => event.loggedOut,
    }) },
    LOCK: { target: ".editing", actions: "reset" },
  },
  states: {
    loading: {
      on: {
        RESUMED: "open",
        LOAD_FAILED: { target: "failed", actions: assign({
          error: "Unable to open the local vault. Check this profile’s storage and keep your backup files.",
        }) },
      },
    },
    failed: {},
    editing: {
      on: {
        LOCK: { guard: ({ context }) => context.form === "create" },
        CHOOSE: { guard: ({ context }) => context.form === "create",
          actions: assign({ frequency: ({ event }) => event.frequency, error: "" }) },
        RECOVER: { guard: ({ context }) => context.form === "unlock",
          actions: assign({ form: "recover", error: "" }) },
        BACK: { guard: ({ context }) => context.form === "recover", actions: "reset" },
        MISMATCH: { actions: assign({ error: "Passphrases do not match." }) },
        SUBMIT: { target: "submitting", actions: "clearError" },
        REVOKE_FAILED: { actions: assign({
          error: "Could not clear remembered access. Reopen Settings to check protection.",
        }) },
      },
    },
    submitting: {
      on: {
        OPENED: "open",
        LOCK: { guard: ({ context }) => context.form === "create", target: "editing" },
        DENIED: { target: "editing", actions: assign({
          error: "Allow computer lock detection or choose a different interval.",
        }) },
        OPEN_FAILED: { target: "editing", actions: assign({
          error: ({ context }) => context.form === "create"
            ? "Setup failed. Reopen the panel and check available browser storage."
            : "Could not open this vault. Check your passphrase or recovery code and the stored data.",
        }) },
      },
    },
    open: {
      entry: ["reset", "remount"],
      initial: "ready",
      states: {
        ready: {},
        updated: { on: { EDIT_PROTECTION: "ready" }, after: { 4000: "ready" } },
      },
      on: {
        PROTECTION_CHANGED: { target: ".updated", actions: "remount" },
        LOGOUT: "clearing",
      },
    },
    // Storage may revoke remembered access before it removes the vault
    // header. Stay here until SETUP or CLEAR_FAILED, even if LOCK arrives.
    clearing: {
      on: {
        LOCK: {},
        CLEAR_FAILED: { target: "editing", actions: assign({
          error: "Could not clear this browser’s vault. Unlock to retry or reopen the panel.",
        }) },
      },
    },
  },
});
