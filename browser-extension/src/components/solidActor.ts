import { createActor } from "xstate";
import { operationMachine } from "../machines/operation.machine";
import { createSignal, onSettled } from "solid-js";
import type { AnyActorRef, SnapshotFrom } from "xstate";

// Own a fresh XState 5 actor for the lifetime of a Solid 2 component.
// The accessor drives rendering. Event handlers can check getSnapshot()
// synchronously even before the next Solid flush.
export function createActorSnapshot<T extends AnyActorRef>(actor: T) {
  const [snapshot, setSnapshot] = createSignal<SnapshotFrom<T>>(actor.getSnapshot());
  onSettled(() => {
    const subscription = actor.subscribe(next => setSnapshot(() => next));
    actor.start();
    return () => {
      subscription.unsubscribe();
      actor.stop();
    };
  });
  return snapshot;
}

// Check the live snapshot before side effects. Signals may still reflect the
// previous render when several events arrive in one browser task.
export function createWorkflow<T extends AnyActorRef>(actor: T) {
  const state = createActorSnapshot(actor);
  function transition(event: import("xstate").EventFrom<T>) {
    const snapshot = actor.getSnapshot();
    if (snapshot.status !== "active" || !snapshot.can(event)) return false;
    actor.send(event);
    return true;
  }
  return { state, transition };
}

export function createOperation() {
  const { state, transition } = createWorkflow(createActor(operationMachine));
  return {
    busy: () => state().matches("working"),
    failed: () => state().matches("failed"),
    begin: () => transition({ type: "BEGIN" }),
    done: () => transition({ type: "DONE" }),
    fail: () => transition({ type: "FAILED" }),
  };
}
