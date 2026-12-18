import { expect, it } from "bun:test";
import { createActor } from "xstate";
import { credentialMachine, editorMachine, sensitiveExportMachine } from "../credentials.machine";
import { operationMachine } from "../operation.machine";
import { authenticatorMachine, contactTrustMachine, importsMachine, protectionMachine, scannerMachine } from "../settings.machine";

it("blocks duplicate operations in the same tick and allows retry after failure", () => {
  const actor = createActor(operationMachine).start();
  actor.send({ type: "BEGIN" });
  expect(actor.getSnapshot().can({ type: "BEGIN" })).toBe(false);
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("failed");
  actor.send({ type: "BEGIN" });
  actor.send({ type: "DONE" });
  expect(actor.getSnapshot().value).toBe("ready");
});

it("requires a matching site or an explicit exception before fill or linking", () => {
  const actor = createActor(credentialMachine).start();
  actor.send({ type: "FILL", allowed: false, usernameOnly: false });
  actor.send({ type: "LINK", allowed: false });
  actor.send({ type: "VERIFIED" });
  expect(actor.getSnapshot().value).toBe("ready");
  actor.send({ type: "LINK", allowed: true });
  expect(actor.getSnapshot().can({ type: "DONE" })).toBe(false);
  actor.send({ type: "VERIFIED" });
  expect(actor.getSnapshot().value).toBe("savingLink");
  actor.send({ type: "DONE" });
  expect(actor.getSnapshot().value).toBe("ready");
});

it("does not accept a password field for passkey username fill", () => {
  const actor = createActor(credentialMachine).start();
  actor.send({ type: "FILL", allowed: true, usernameOnly: true });
  actor.send({ type: "FIELDS", kind: "username" });
  expect(actor.getSnapshot().value).toBe("username");
  actor.send({ type: "VERIFIED" });
  expect(actor.getSnapshot().can({ type: "FIELDS", kind: "password" })).toBe(false);
  actor.send({ type: "FIELDS", kind: "username" });
  expect(actor.getSnapshot().value).toBe("fillingUsername");
});

for (const kind of ["mapped", "password", "username"] as const) {
  it("checks the tab and blocks competing actions while filling " + kind, () => {
    const actor = createActor(credentialMachine).start();
    actor.send({ type: "FILL", allowed: true, usernameOnly: false });
    expect(actor.getSnapshot().can({ type: "FIELDS", kind })).toBe(false);
    actor.send({ type: "VERIFIED" });
    actor.send({ type: "FIELDS", kind });
    actor.send({ type: "DELETE" });
    actor.send({ type: "EDIT" });
    expect(actor.getSnapshot().value).toBe("fillingLogin");
    actor.send({ type: "FAILED" });
    expect(actor.getSnapshot().value).toBe("ready");
  });
}

it("requires a separate confirmation before retrying a failed deletion", () => {
  const actor = createActor(credentialMachine).start();
  actor.send({ type: "DELETE" });
  actor.send({ type: "CANCEL" });
  expect(actor.getSnapshot().can({ type: "CONFIRM" })).toBe(false);
  actor.send({ type: "DELETE" });
  actor.send({ type: "CONFIRM" });
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("confirm");
  actor.send({ type: "CONFIRM" });
  actor.send({ type: "DONE" });
  expect(actor.getSnapshot().status).toBe("done");
});

it("only permits a valid prepared edit and keeps a committed save final", () => {
  const actor = createActor(editorMachine).start();
  actor.send({ type: "SAVE", valid: false });
  actor.send({ type: "PREPARED" });
  expect(actor.getSnapshot().value).toBe("editing");
  actor.send({ type: "SAVE", valid: true });
  expect(actor.getSnapshot().can({ type: "SAVE", valid: true })).toBe(false);
  actor.send({ type: "PREPARED" });
  actor.send({ type: "SAVED" });
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().status).toBe("done");
});

it("returns a failed note removal to confirmation and allows backing out", () => {
  const actor = createActor(editorMachine).start();
  actor.send({ type: "DELETE" });
  actor.send({ type: "CONFIRM" });
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("confirm");
  actor.send({ type: "BACK" });
  expect(actor.getSnapshot().value).toBe("editing");
});

it("requires a new export prompt after cancelling verification", () => {
  const actor = createActor(sensitiveExportMachine).start();
  actor.send({ type: "OPEN" });
  actor.send({ type: "SUBMIT" });
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("retry");
  actor.send({ type: "SUBMIT" });
  actor.send({ type: "CANCEL" });
  actor.send({ type: "DONE" });
  expect(actor.getSnapshot().can({ type: "SUBMIT" })).toBe(false);
});

it("keeps protection changes open on failure and blocks cancel during save", () => {
  const actor = createActor(protectionMachine).start();
  actor.send({ type: "EDIT" });
  actor.send({ type: "SAVE" });
  actor.send({ type: "CANCEL" });
  expect(actor.getSnapshot().value).toBe("saving");
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("editing");
  actor.send({ type: "SAVE" });
  actor.send({ type: "SAVED" });
  expect(actor.getSnapshot().value).toBe("closed");
});

it("serializes imports and skips merging rejected JSON", () => {
  const actor = createActor(importsMachine).start();
  actor.send({ type: "PASSWORDS" });
  actor.send({ type: "AUTHENTICATORS" });
  expect(actor.getSnapshot().value).toBe("passwords");
  actor.send({ type: "CLOSE" });
  actor.send({ type: "JSON" });
  actor.send({ type: "FINISH" });
  expect(actor.getSnapshot().can({ type: "MERGE" })).toBe(false);
  actor.send({ type: "JSON" });
  actor.send({ type: "MERGE" });
  expect(actor.getSnapshot().value).toBe("merging");
});

it("only saves a nonempty authenticator selection after review", () => {
  const actor = createActor(authenticatorMachine).start();
  actor.send({ type: "READ" });
  expect(actor.getSnapshot().can({ type: "SAVE", count: 1 })).toBe(false);
  actor.send({ type: "REVIEW" });
  actor.send({ type: "SAVE", count: 0 });
  expect(actor.getSnapshot().value).toBe("review");
  actor.send({ type: "SAVE", count: 1 });
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("review");
  actor.send({ type: "SAVE", count: 1 });
  actor.send({ type: "SAVED" });
  expect(actor.getSnapshot().status).toBe("done");
});

it("switches scanner sources exclusively and stops on close", () => {
  const actor = createActor(scannerMachine).start();
  for (const type of ["camera", "image", "display"] as const) {
    actor.send({ type });
    expect(actor.getSnapshot().value).toBe(type);
  }
  actor.send({ type: "STOP" });
  expect(actor.getSnapshot().value).toBe("idle");
});

for (const action of ["verify", "remove", "delete"] as const) {
  it("guards the selected contact action " + action, () => {
    const actor = createActor(contactTrustMachine).start();
    actor.send({ type: "SELECT", action });
    actor.send({ type: "SELECT", action: "delete" });
    expect(actor.getSnapshot().context.action).toBe(action);
    expect(actor.getSnapshot().can({ type: "CONFIRM", checked: false })).toBe(action !== "verify");
    actor.send({ type: "CONFIRM", checked: true });
    expect(actor.getSnapshot().can({ type: "CONFIRM", checked: true })).toBe(false);
    actor.send({ type: "DONE" });
    expect(actor.getSnapshot().context.action).toBeUndefined();
  });
}
