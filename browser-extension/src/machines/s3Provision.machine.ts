import { setup } from "xstate";

// No AWS secrets, ephemeral keys or confirmation values enter the actor.
export const s3ProvisionMachine = setup({
  types: { events: {} as { type: "START" | "LISTENING" | "OFFER" | "REVIEW" | "RESUME" | "SAVE" | "RETRY" | "SAVED" | "STOP" } },
}).createMachine({
  id: "s3Provision",
  initial: "idle",
  on: { STOP: ".idle" },
  states: {
    idle: { on: { START: "opening", RESUME: "review" } },
    opening: { after: { 30000: "idle" }, on: { LISTENING: "waiting" } },
    waiting: { on: { OFFER: "decrypting" } },
    decrypting: { on: { REVIEW: "review" } },
    review: { on: { SAVE: "saving" } },
    saving: { on: { RETRY: "review", SAVED: "done" } },
    done: { type: "final" },
  },
});
