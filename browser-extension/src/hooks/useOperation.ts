import { useCallback } from "react";
import { operationMachine } from "../machines/operation.machine";
import { useWorkflow } from "./useWorkflow";

export function useOperation() {
  const [state, transition] = useWorkflow(operationMachine);
  return {
    busy: state.matches("working"),
    failed: state.matches("failed"),
    begin: useCallback(() => transition({ type: "BEGIN" }), [transition]),
    done: useCallback(() => transition({ type: "DONE" }), [transition]),
    fail: useCallback(() => transition({ type: "FAILED" }), [transition]),
  };
}
