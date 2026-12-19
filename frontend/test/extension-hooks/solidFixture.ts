import { render, type JSX } from "@solidjs/web";
import { flush } from "solid-js";
import { configure, getConfig, within } from "@testing-library/dom";
import { afterEach } from "vitest";
import { VaultGate } from "@/side_panel/VaultGate.solid";

// Let a simulated DOM event finish both React's act() and Solid's update
// before assertions inspect the page. Keep async work under waitFor.
const wrap = getConfig().eventWrapper;
configure({ eventWrapper: event => {
  const result = wrap(event);
  flush();
  return result;
} });

const cleanups = new Set<() => void>();
afterEach(() => {
  for (const dispose of cleanups) dispose();
  cleanups.clear();
});

export function renderSolid(view: () => JSX.Element) {
  const container = document.body.appendChild(document.createElement("div"));
  const dispose = render(view, container);
  cleanups.add(() => { dispose(); container.remove(); });
  return { ...within(container), container };
}

export function renderGate(label: string) {
  return renderSolid(() => VaultGate({ dashboard: () => label }));
}
