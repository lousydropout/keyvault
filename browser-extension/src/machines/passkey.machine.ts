import { assign, setup } from "xstate";
import type { PasskeyRequest } from "../utils/passkeys";

// Only the parsed public WebAuthn request crosses this boundary. A new prompt
// object identifies a new request even when the page recycles an ID.
type Prompt = { id: string; request: PasskeyRequest };
type PanelEvent =
  | { type: "CONNECT" } | { type: "READY" } | { type: "STOP" } | { type: "DISCONNECTED" }
  | { type: "INVALID" } | { type: "REQUEST"; prompt: Prompt } | { type: "CANCEL"; id: string }
  | { type: "FINISHED"; prompt: Prompt };

export const passkeyPanelMachine = setup({
  types: {
    context: {} as { automatic: boolean; prompt?: Prompt; error?: string; serial: number },
    events: {} as PanelEvent,
    input: {} as { automatic: boolean },
  },
  actions: {
    clear: assign({ prompt: undefined, error: undefined }),
    disconnected: assign({ prompt: undefined, error: "Passkeys disconnected. Reload the site and try again." }),
  },
}).createMachine({
  id: "passkeyPanel",
  context: ({ input }) => ({ serial: 0, automatic: input.automatic }),
  initial: "initializing",
  states: {
    initializing: { always: [{ guard: ({ context }) => context.automatic, target: "active" }, { target: "idle" }] },
    idle: {
      on: { CONNECT: "active" },
    },
    active: {
      entry: "clear",
      initial: "connecting",
      on: {
        DISCONNECTED: { target: "idle", actions: "disconnected" },
        STOP: { target: "idle", actions: "clear" },
      },
      states: {
        connecting: {
          after: { 3000: { target: "#passkeyPanel.idle", actions: "disconnected" } },
          on: { READY: "ready" },
        },
        ready: {
          on: {
            INVALID: { actions: assign({ error: "Keyvault could not verify this site or request." }) },
            REQUEST: {
              target: "prompting",
              actions: assign({ prompt: ({ event }) => event.prompt, error: undefined,
                serial: ({ context }) => context.serial + 1 }),
            },
          },
        },
        prompting: {
          on: {
            CANCEL: { guard: ({ context, event }) => context.prompt?.id === event.id, target: "ready", actions: "clear" },
            FINISHED: { guard: ({ context, event }) => context.prompt === event.prompt, target: "ready", actions: "clear" },
          },
        },
      },
    },
  },
});

// Shared by inline and popup approval dialogs. The form passes the passphrase
// directly to approvePasskey. Errors and signature responses never enter events.
export const passkeyApprovalMachine = setup({
  types: { events: {} as
    | { type: "APPROVE" } | { type: "DENY" } | { type: "BROWSER" }
    | { type: "FAILED" } | { type: "SUCCEEDED" } },
}).createMachine({
  id: "passkeyApproval",
  initial: "review",
  states: {
    review: {
      initial: "pending",
      states: { pending: {}, retry: {} },
      on: { APPROVE: "verifying", DENY: "denied", BROWSER: "browser" },
    },
    verifying: { on: { FAILED: "review.retry", SUCCEEDED: "approved" } },
    denied: { type: "final" },
    browser: { type: "final" },
    approved: { type: "final" },
  },
});
