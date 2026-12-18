import { createActor } from "xstate";
import { browserTransferMachine, type TransferEvent } from "../machines/browserTransfer.machine";
import browser from "webextension-polyfill";
import { checkPair, expired, hostName, lifetime, packet, type Endpoint, type Pair,
  type Role, type Stage } from "../../../shared/browserTransfer";
import { scopeForKey, transferKeyFor } from "../sync/vaultKeys";
import { stageConnections, validateConnections, type ConnectionTransfer } from "../storage/connectionTransfer";
import { protectedStore } from "../sync/browserJournal";
import { base64ToBuffer, bufferToBase64 } from "./encryption";
import { inboxField, sessionExpired, sessionId } from "./localVault";
import { nativeConnectionError } from "./nativeConnectionError";

const encoder = new TextEncoder();
export type Secret = { label: string; value: string };
export type TransferItem = Secret | ConnectionTransfer;
export type Received = Secret & { id: string; received: number };
export const inbox = () => protectedStore<Received[]>(inboxField, []);

function validate(input: unknown): TransferItem {
  if (input && typeof input === "object" && "kind" in input) return validateConnections(input);
  const item = input as Secret;
  if (!item || typeof item.label !== "string" || !item.label.trim() || item.label.length > 100 ||
      // eslint-disable-next-line no-control-regex -- Reject control characters in user-visible transfer labels.
      /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(item.label) ||
      typeof item.value !== "string" || !item.value || item.value.length > 4096)
    throw Error("Invalid secret");
  return { label: item.label.trim(), value: item.value };
}

function parameters(pair: Pair, stage: Stage, iv: ArrayBuffer) {
  if (expired(pair)) throw Error("Expired");
  const { from, to } = pair;
  const context = ["keyvault/transfer/v1", stage, from.id, from.until, to.id, to.until];
  return { name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify(context)) };
}

export async function sealTransfer(key: CryptoKey, pair: Pair, type: Stage, item?: TransferItem) {
  const iv = crypto.getRandomValues(new Uint8Array(12)).buffer;
  const bytes = encoder.encode(JSON.stringify(type === "secret" ? validate(item) : type));
  try {
    if (bytes.length > 49136) throw new RangeError("Transfer too large");
    const data = await crypto.subtle.encrypt(parameters(pair, type, iv), transferKeyFor(key), bytes);
    return { type, iv: bufferToBase64(iv), data: bufferToBase64(data) };
  } finally { bytes.fill(0); }
}

export async function openTransfer(key: CryptoKey, pair: Pair, stage: Stage, input: unknown) {
  const { iv, data } = packet(input, stage);
  const bytes = await crypto.subtle.decrypt(parameters(pair, stage, base64ToBuffer(iv)),
    transferKeyFor(key), base64ToBuffer(data));
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (stage === "secret") return validate(value);
    if (value !== stage) throw Error("Wrong response");
  } finally { new Uint8Array(bytes).fill(0); }
}

type Phase = "opening" | "waiting" | "approve" | "pending" | "choose" | "busy" | "sent" | "receiving" | "saved" | "confirmed";
export type Progress = { phase: Phase; self: Endpoint; peer?: Endpoint };

// One port, one peer and one authenticated delivery. Move to busy before
// awaiting anything, so duplicate frames and clicks cannot race a write.
export function connectTransfer(key: CryptoKey, role: Role, update: (state: Progress) => void,
  ended: (message: string, success: boolean) => void) {
  const session = sessionId();
  const self: Endpoint = { role, until: Date.now() + lifetime, id: crypto.randomUUID().replaceAll("-", "") };
  const port = chrome.runtime.connectNative(hostName);
  const actor = createActor(browserTransferMachine, { input: { role } }).start();
  let pair: Pair | undefined;
  let isConnections = false;
  const timer = setTimeout(() => close("Transfer expired. Start again in both panels."), lifetime);
  function revoked(change: { permissions?: readonly string[] }) {
    if (change.permissions?.includes("nativeMessaging")) close("Browser transfer permission removed.");
  }
  browser.permissions.onRemoved.addListener(revoked);
  function close(reason = "Transfer cancelled.") {
    const { value: phase } = actor.getSnapshot();
    if (phase === "closed") return;
    actor.send({ type: "CLOSE" });
    clearTimeout(timer);
    browser.permissions.onRemoved.removeListener(revoked);
    port.disconnect();
    const saved = phase === "saved", confirmed = phase === "confirmed";
    ended(saved ? (isConnections ? "Sync settings received. Review the connections below." : "Saved to Received secrets on this browser.") : confirmed ? "Recipient confirmed delivery." :
      phase === "sent" ? "No receipt. Check the other panel before retrying." : reason, saved || confirmed);
  }
  function check() {
    if (actor.getSnapshot().matches("closed") || session !== sessionId() || sessionExpired() || Date.now() >= self.until ||
        (pair && expired(pair))) throw Error("Transfer closed");
  }
  function advance(type: Exclude<TransferEvent, "CLOSE">) {
    check();
    if (!actor.getSnapshot().can({ type })) throw Error("Unexpected transfer event");
    actor.send({ type });
    const { value } = actor.getSnapshot();
    if (value === "closed") return;
    const phase = value === "authorizing" || value === "verifying" || value === "storing" ||
      value === "sealing" || value === "confirming" ? "busy" : value;
    update({ phase, self, peer: role === "send" ? pair?.to : pair?.from });
  }
  async function post(type: Stage, next: "READY_SENT" | "SAVED" | "SECRET_SENT", item?: TransferItem) {
    check();
    const encrypted = await sealTransfer(key, pair!, type, item);
    advance(next);
    port.postMessage(encrypted);
  }
  async function receive(message: { type: string }) {
    check();
    const phase = actor.getSnapshot().value;
    if (message.type === "listening") return advance("LISTENING");
    if (phase === "waiting" && message.type === "pair") {
      pair = checkPair(message, self);
      return advance("PAIRED");
    }
    if (!pair) throw Error();
    if (phase === "pending") {
      advance("CHECK_READY");
      await openTransfer(key, pair, "ready", message);
      return advance("READY_VERIFIED");
    }
    if (phase === "receiving") {
      advance("CHECK_SECRET");
      const item = await openTransfer(key, pair, "secret", message);
      if (!item) throw Error();
      check();
      if ("kind" in item) {
        const vault = scopeForKey(key)?.vault;
        if (!vault) throw Error("Missing vault");
        await stageConnections(vault, item, "browser", check);
        isConnections = true;
      } else await inbox().update(rows => {
        check();
        if (rows.length >= 100) throw Error("Inbox full");
        rows.unshift({ ...item, id: crypto.randomUUID(), received: Date.now() });
      });
      return post("receipt", "SAVED");
    }
    if (phase === "sent") {
      advance("CHECK_RECEIPT");
      await openTransfer(key, pair, "receipt", message);
      advance("CONFIRMED");
      port.postMessage({ type: "confirmed" });
      return;
    }
    if (message.type === "done" && (phase === "saved" || phase === "confirmed")) return close();
    throw Error("Unexpected message");
  }
  port.onDisconnect.addListener(() => {
    const message = chrome.runtime.lastError?.message;
    const action = role === "receive" ? "Receive" : "Send";
    close(actor.getSnapshot().matches("opening") ? nativeConnectionError(message, "the " + action + " ID") +
      " Then click " + action + " again here." :
      "Transfer disconnected. Start again in both panels.");
  });
  port.onMessage.addListener(message => {
    void receive(message).catch(() => close("Cannot verify or save this transfer. Check the vault keys and try again."));
  });
  update({ phase: "opening", self });
  port.postMessage(self);
  return {
    cancel: () => close(),
    accept: () => {
      if (!actor.getSnapshot().can({ type: "ACCEPT" })) return;
      try { advance("ACCEPT"); } catch { return close("Transfer expired."); }
      void post("ready", "READY_SENT").catch(() => close("Could not approve this transfer."));
    },
    send: async (read: () => Promise<TransferItem>) => {
      if (!actor.getSnapshot().can({ type: "SEND" })) return;
      try {
        advance("SEND");
        const item = await read();
        await post("secret", "SECRET_SENT", item);
      } catch (error) { close(error instanceof RangeError ? "Transfer too large. Send fewer connections or use a connections file." :
        "Could not send. Check the selected item and try again."); }
    },
  };
}
