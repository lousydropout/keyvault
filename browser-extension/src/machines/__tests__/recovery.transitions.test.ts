import { expect, it } from "bun:test";
import { createActor } from "xstate";
import { githubSetupMachine, restoreConnectionsMachine, reviewConnectionsMachine } from "../recovery.machine";
import { providerMachine, publicationMachine, walletSetupMachine } from "../wallet.machine";

function github(mode: "create" | "move" | "restore" | "legacy") {
  const actor = createActor(githubSetupMachine, { input: { moving: mode === "move" } }).start();
  actor.send({ type: mode === "restore" || mode === "legacy" ? "RESTORE" : "TOKEN" });
  actor.send({ type: "CONNECTED" });
  if (mode === "legacy") actor.send({ type: "LEGACY", enabled: true });
  actor.send({ type: "INSPECT" });
  actor.send({ type: "REPOSITORY" });
  expect(actor.getSnapshot().value).toBe("key");
  expect(actor.getSnapshot().context.mode).toBe(mode);
  return actor;
}

for (const mode of ["create", "move"] as const) {
  it(mode + " requires a download for the currently selected repository", () => {
    const actor = github(mode);
    expect(actor.getSnapshot().can({ type: "INSTALL" })).toBe(false);
    actor.send({ type: "DOWNLOADED" });
    expect(actor.getSnapshot().can({ type: "INSTALL" })).toBe(true);
    actor.send({ type: "BACK" });
    actor.send({ type: "INSPECT" });
    actor.send({ type: "REPOSITORY" });
    expect(actor.getSnapshot().can({ type: "INSTALL" })).toBe(false);
  });
}

it("keeps migration distinct from restoring a different vault", () => {
  const actor = createActor(githubSetupMachine, { input: { moving: true } }).start();
  actor.send({ type: "RESTORE" });
  expect(actor.getSnapshot().value).toBe("repository");
  actor.send({ type: "TOKEN" });
  actor.send({ type: "NEW" });
  actor.send({ type: "RESTORE" });
  expect(actor.getSnapshot().context.mode).toBe("move");
});

it("requires a second connection after repository provisioning", () => {
  const actor = createActor(githubSetupMachine, { input: { moving: false } }).start();
  actor.send({ type: "PROVISION" });
  actor.send({ type: "CONNECTED" });
  actor.send({ type: "INSPECT" });
  expect(actor.getSnapshot().can({ type: "REPOSITORY" })).toBe(false);
  actor.send({ type: "CREATED" });
  expect(actor.getSnapshot().value).toBe("token");
  expect(actor.getSnapshot().context.provision).toBe(false);
  expect(actor.getSnapshot().can({ type: "INSPECT" })).toBe(false);
});

it("requires a valid backup and a checkpoint decision, and invalidates a replaced key", () => {
  const actor = github("restore");
  actor.send({ type: "DOWNLOADED" });
  expect(actor.getSnapshot().context.keyReady).toBe(false);
  actor.send({ type: "READ" });
  actor.send({ type: "VALIDATED" });
  expect(actor.getSnapshot().can({ type: "INSTALL" })).toBe(false);
  actor.send({ type: "CHECKPOINT", enabled: true });
  expect(actor.getSnapshot().can({ type: "INSTALL" })).toBe(true);
  actor.send({ type: "READ" });
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().can({ type: "INSTALL" })).toBe(false);
});

it("allows retry after a failed legacy install and never installs twice", () => {
  const actor = github("legacy");
  actor.send({ type: "READ" });
  actor.send({ type: "VALIDATED" });
  actor.send({ type: "INSTALL" });
  expect(actor.getSnapshot().can({ type: "BACK" })).toBe(false);
  actor.send({ type: "FAILED" });
  actor.send({ type: "INSTALL" });
  actor.send({ type: "INSTALLED" });
  expect(actor.getSnapshot().status).toBe("done");
});

it("requires a new review after changing connection files", () => {
  const actor = createActor(restoreConnectionsMachine).start();
  actor.send({ type: "READ" });
  actor.send({ type: "REVIEW" });
  actor.send({ type: "CHANGE" });
  actor.send({ type: "RESTORE" });
  expect(actor.getSnapshot().value).toBe("files");
  actor.send({ type: "READ" });
  actor.send({ type: "REVIEW" });
  actor.send({ type: "RESTORE" });
  actor.send({ type: "SAVED" });
  expect(actor.getSnapshot().value).toBe("checking");
  actor.send({ type: "FAILED" });
  expect(actor.getSnapshot().value).toBe("review");
  actor.send({ type: "RESTORE" });
  actor.send({ type: "VERIFIED" });
  actor.send({ type: "SAVED" });
  expect(actor.getSnapshot().status).toBe("done");
});

it("blocks unapproved connection changes, duplicate approvals and mid-save discards", () => {
  const actor = createActor(reviewConnectionsMachine).start();
  actor.send({ type: "APPLY", allowed: false });
  actor.send({ type: "AUTHORIZED" });
  expect(actor.getSnapshot().value).toBe("review");
  actor.send({ type: "APPLY", allowed: true });
  expect(actor.getSnapshot().can({ type: "APPLY", allowed: true })).toBe(false);
  actor.send({ type: "AUTHORIZED" });
  actor.send({ type: "DISCARD" });
  expect(actor.getSnapshot().value).toBe("applying");
  actor.send({ type: "FAILED" });
  actor.send({ type: "DISCARD" });
  expect(actor.getSnapshot().value).toBe("discarding");
  actor.send({ type: "SAVED" });
  expect(actor.getSnapshot().status).toBe("done");
});

it("keeps the provider chooser mutually exclusive", () => {
  const actor = createActor(providerMachine).start();
  for (const type of ["CONNECTIONS", "GITHUB", "CLOUD"] as const) {
    actor.send({ type });
    expect(actor.getSnapshot().can({ type: "GITHUB" })).toBe(false);
    actor.send({ type: "BACK" });
    expect(actor.getSnapshot().value).toBe("wallet");
  }
});

it("distinguishes discovery failure from an empty wallet", () => {
  const actor = createActor(walletSetupMachine).start();
  actor.send({ type: "FAILED" });
  actor.send({ type: "FOUND", count: 0 });
  expect(actor.getSnapshot().value).toBe("failed");
  actor.send({ type: "DISCOVER" });
  actor.send({ type: "FOUND", count: 0 });
  actor.send({ type: "IMPORT" });
  expect(actor.getSnapshot().value).toBe("import");
  actor.send({ type: "BACK" });
  expect(actor.getSnapshot().value).toBe("fresh");
});

for (const count of [1, 3]) {
  it("routes " + count + " discovered accounts through selection before restore", () => {
    const actor = createActor(walletSetupMachine).start();
    actor.send({ type: "FOUND", count });
    expect(actor.getSnapshot().value).toBe(count === 1 ? "single" : "select");
    expect(actor.getSnapshot().can({ type: "RESET" })).toBe(count === 1);
    actor.send({ type: "CONTINUE" });
    actor.send({ type: "IMPORT" });
    expect(actor.getSnapshot().value).toBe("restore");
    actor.send({ type: "BACK" });
    expect(actor.getSnapshot().value).toBe("account");
  });
}

it("requires a wallet page before sending and invalidates it on chain change", () => {
  const actor = createActor(publicationMachine).start();
  expect(actor.getSnapshot().can({ type: "SEND" })).toBe(false);
  actor.send({ type: "OPEN" });
  actor.send({ type: "OPENED" });
  actor.send({ type: "SEND" });
  expect(actor.getSnapshot().can({ type: "SEND" })).toBe(false);
  actor.send({ type: "RESET" });
  actor.send({ type: "SENT" });
  expect(actor.getSnapshot().value).toBe("idle");
});
