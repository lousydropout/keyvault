/** @jsxImportSource @solidjs/web */
import { createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

type Props = {
  label: string;
  active?: boolean;
  disabled?: boolean;
  pending?: boolean;
  describedBy?: string;
  class: string;
  children: JSX.Element;
  items: (close: () => void, trigger: HTMLButtonElement) => JSX.Element;
};

export function MenuButton(props: Props) {
  let trigger!: HTMLButtonElement;
  let last = false;
  const [open, setOpen] = createSignal(false);
  function close(restore = true) {
    setOpen(false);
    if (restore) trigger.focus();
  }
  function Menu() {
    let menu!: HTMLDivElement;
    const items = () => [...menu.querySelectorAll<HTMLButtonElement>("button:enabled")];
    onSettled(() => {
      const rect = trigger.getBoundingClientRect();
      menu.style.right = Math.max(10, window.innerWidth - rect.right) + "px";
      const top = rect.bottom + menu.offsetHeight + 14 <= innerHeight ? rect.bottom + 4 : rect.top - menu.offsetHeight - 4;
      menu.style.top = Math.max(10, top) + "px";
      (items().at(last ? -1 : 0) ?? menu).focus({ preventScroll: true });
      function outside(event: Event) {
        // A scroll scheduled before opening can arrive after focus moves
        // into the menu. A sticky trigger still anchors it in the same place.
        if (event.type === "scroll") {
          const current = trigger.getBoundingClientRect();
          if (rect.right === current.right && rect.bottom === current.bottom && rect.top === current.top) return;
        }
        if (event.target instanceof Node && (menu.contains(event.target) || trigger.contains(event.target))) return;
        close(false);
      }
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("focusin", outside);
      document.addEventListener("scroll", outside, true);
      window.addEventListener("resize", outside);
      return () => {
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("focusin", outside);
        document.removeEventListener("scroll", outside, true);
        window.removeEventListener("resize", outside);
      };
    });
    function navigate(event: KeyboardEvent) {
      if (event.key === "Tab") return close();
      if (event.key === "Escape") { event.preventDefault(); return close(); }
      const choices = items();
      if (!choices.length || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = choices.findIndex(button => document.activeElement === button);
      const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 :
        (index + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
      choices[next].focus();
    }
    return <div role="menu" aria-label={props.label} tabindex={-1} ref={node => { menu = node; }} onKeyDown={navigate}
      class="fixed z-50 w-64 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-20px)] overflow-y-auto rounded-md border bg-popover text-popover-foreground p-1.5 shadow-md">
      {props.items(close, trigger)}
    </div>;
  }

  return <>
    <button type="button" ref={node => { trigger = node; }} class={props.class} title={props.label}
      aria-label={props.label} aria-current={props.active ? "page" : undefined} aria-haspopup="menu"
      aria-expanded={open() ? "true" : "false"} disabled={props.disabled}
      aria-disabled={props.pending ? "true" : undefined} aria-describedby={props.describedBy}
      onKeyDown={event => {
        if (props.pending || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        event.preventDefault();
        last = event.key === "ArrowUp";
        setOpen(true);
      }} onClick={() => { if (!props.pending) { last = false; setOpen(value => !value); } }}>{props.children}</button>
    <Show when={open()}><Menu /></Show>
  </>;
}
