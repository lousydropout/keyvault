import { useMachine } from "@xstate/react";
import { useCallback } from "react";
import type { AnyStateMachine, EventFrom } from "xstate";

// React may not have rendered the previous transition yet. Gate side effects
// against the live actor, including two clicks in the same event loop turn.
export function useWorkflow<M extends AnyStateMachine>(...params: Parameters<typeof useMachine<M>>) {
  const [state, , actor] = useMachine<M>(...params);
  const transition = useCallback((event: EventFrom<M>) => {
    const snapshot = actor.getSnapshot() as typeof state;
    if (snapshot.status !== "active" || !snapshot.can(event)) return false;
    actor.send(event);
    return true;
  }, [actor]);
  return [state, transition, actor] as const;
}
