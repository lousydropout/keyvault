import { createActor, fromPromise } from "xstate";
import { replicationMachine } from "../machines/backups.machine";
import { backUp } from "../github/storage";
import type { Keys } from "../sync/browserSync";
import { sessionExpired, sessionId } from "../utils/localVault";
import { runVerification } from "./verification";

export function replicate(keys: Keys, ids: string[], complete: (interrupted: boolean) => void) {
  const session = sessionId();
  const active = (signal: AbortSignal) => !signal.aborted && session === sessionId() && !sessionExpired();
  const actor = createActor(replicationMachine.provide({
    actors: {
      replicate: fromPromise(async ({ signal }) => {
        await Promise.allSettled(ids.map(id => backUp(keys, { kind: "auto", id }, () => active(signal))));
      }),
      verify: fromPromise(async ({ signal }) => {
        await runVerification("auto", keys, () => active(signal));
      }),
    },
  }));
  actor.subscribe(state => {
    if (state.status === "done" && !state.matches("cancelled") && session === sessionId() && !sessionExpired())
      complete(state.matches("interrupted"));
  });
  actor.start();
  return () => actor.stop();
}
