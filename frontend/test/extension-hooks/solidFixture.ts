import { render, type JSX } from "@solidjs/web";
import { flush } from "solid-js";
import { configure, getConfig, within, fireEvent, screen } from "@testing-library/dom";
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
  const unmount = () => { cleanups.delete(unmount); dispose(); container.remove(); };
  cleanups.add(unmount);
  return { ...within(container), container, unmount };
}

export function renderGate(label: string) {
  return renderSolid(() => VaultGate({ dashboard: () => label }));
}

export function changeField(label: string | RegExp, value: string) {
  const field = screen.getByLabelText(label);
  const event = field instanceof HTMLSelectElement ? fireEvent.change : fireEvent.input;
  event(field, { target: { value } });
}
