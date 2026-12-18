import { setup } from "xstate";
import type { Role } from "../../../shared/browserTransfer";

// The protocol adapter validates each peer and packet, then advances the
// machine using only event names. No keys, endpoints or payloads in snapshots.
export type TransferEvent = "LISTENING" | "PAIRED" | "ACCEPT" | "READY_SENT" |
  "CHECK_READY" | "READY_VERIFIED" | "SEND" | "SECRET_SENT" |
  "CHECK_SECRET" | "SAVED" | "CHECK_RECEIPT" | "CONFIRMED" | "CLOSE";

export const browserTransferMachine = setup({
  types: {
    context: {} as { role: Role },
    input: {} as { role: Role },
    events: {} as { type: TransferEvent },
  },
}).createMachine({
  id: "browserTransfer",
  initial: "opening",
  context: ({ input }) => ({ role: input.role }),
  on: { CLOSE: ".closed" },
  states: {
    opening: { on: { LISTENING: "waiting" } },
    waiting: { on: { PAIRED: [
      { guard: ({ context }) => context.role === "receive", target: "approve" },
      { guard: ({ context }) => context.role === "send", target: "pending" },
    ] } },
    // Recipient must accept before the first secret can arrive.
    approve: { on: { ACCEPT: "authorizing" } },
    authorizing: { on: { READY_SENT: "receiving" } },
    receiving: { on: { CHECK_SECRET: "storing" } },
    storing: { on: { SAVED: "saved" } },
    saved: {},
    // Sender must authenticate readiness before asking the user for a secret.
    pending: { on: { CHECK_READY: "verifying" } },
    verifying: { on: { READY_VERIFIED: "choose" } },
    choose: { on: { SEND: "sealing" } },
    sealing: { on: { SECRET_SENT: "sent" } },
    sent: { on: { CHECK_RECEIPT: "confirming" } },
    confirming: { on: { CONFIRMED: "confirmed" } },
    confirmed: {},
    closed: { type: "final" },
  },
});
