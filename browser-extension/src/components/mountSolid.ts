import { createSignal, flush } from "solid-js";
import { render, type JSX } from "@solidjs/web";

// A React host can change props without recreating the Solid root or actor.
export function mountSolid<P>(view: (props: () => P) => JSX.Element) {
  return (host: HTMLElement, initial: P) => {
    const [props, update] = createSignal({ value: initial });
    const dispose = render(() => view(() => props().value), host);
    return {
      update(next: P) {
        update({ value: next });
        // Commit prop changes before the React host finishes its layout pass.
        flush();
      },
      dispose,
    };
  };
}
