/** @jsxImportSource @solidjs/web */
import { createEffect, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./ui/buttonVariants";
import type { VariantProps } from "class-variance-authority";

type ButtonProps = VariantProps<typeof buttonVariants> & {
  class?: string; disabled?: boolean; type?: "button" | "submit";
  onClick?: JSX.EventHandler<HTMLButtonElement, MouseEvent>; children: JSX.Element;
};
export function Button(props: ButtonProps) {
  return <button type={props.type ?? "button"} disabled={props.disabled}
    class={cn(buttonVariants({ variant: props.variant, size: props.size }), props.class)}
    onClick={event => props.onClick?.(event)}>{props.children}</button>;
}

const paths = {
  monitor: "M2 4h20v13H2ZM12 17v4M7 21h10",
  camera: "M2 7h5l2-3h6l2 3h5v13H2ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  image: "M3 3h18v18H3ZM3 18l6-6 4 4 3-3 5 5M8 7h.1",
  upload: "M12 17V3M7 8l5-5 5 5M3 16v5h18v-5",
  back: "M21 12H3m7-7-7 7 7 7",
  plus: "M5 12h14M12 5v14",
  note: "M5 2h10l4 4v16H5ZM8 10h8M8 14h8M8 18h5",
  right: "M9 6l6 6-6 6",
  lock: "M5 10H19V21H5Z M8 10V7a4 4 0 0 1 8 0v3",
  unlock: "M5 10H19V21H5Z M8 10V7a4 4 0 0 1 8 0",
  shield: "M12 2L3 6v6q0 6 9 10 9-4 9-10V6Z M8 12l3 3 5-6",
  key: "M14 14a6 6 0 1 0-4-4l-8 8v4h4v-3h3v-3h3Z M16 8h.1",
  eye: "M2 12Q12-4 22 12Q12 28 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  hide: "M2 2l20 20M5 7l-3 5q7 10 15 6M9 5q7-2 13 7l-3 4",
  copy: "M9 9H21V21H9Z M15 6V3H3V15H6",
  check: "M4 12l5 5 11-11",
  error: "M12 7v6m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  fingerprint: "M3 9a9 9 0 0 1 18 2M6 14v-3a6 6 0 0 1 12 0v3M9 18l.1-7a3 3 0 0 1 6 0v5l1 4M12 11v6l-1 5M3 13v3M6 17l-1 2M19 17l1 2",
  download: "M12 3v13m-5-5 5 5 5-5M3 16v5h18v-5",
  qr: "M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h3v3h4m-7 4h2m5 0h.1m0-7h.1",
};
export function Icon(props: { name: keyof typeof paths; size?: number; class?: string }) {
  return <svg aria-hidden="true" width={props.size ?? 16} height={props.size ?? 16}
    class={props.class} viewBox="0 0 24 24" stroke="currentColor" fill="none"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={paths[props.name]}/></svg>;
}

export function createVisibility(label: string, disabled: () => boolean) {
  const [revealed, reveal] = createSignal(false);
  const visible = () => revealed() && !disabled();
  const action = () => (visible() ? "Hide " : "Show ") + label.toLowerCase();
  createEffect(disabled, busy => { if (busy) reveal(false); });
  createEffect(visible, shown => {
    if (!shown) return;
    const hide = () => reveal(false);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  });
  const toggle = <button type="button" class="icon-button" aria-label={action()} title={action()}
    disabled={disabled()} onMouseDown={event => event.preventDefault()} onClick={() => reveal(v => !v)}>
    <Icon name={visible() ? "hide" : "eye"} size={17}/>
  </button>;
  return { visible, toggle };
}

export function SecretInput(props: {
  id: string; label: string; name: string; required?: boolean; disabled?: boolean; class?: string;
  autoFocus?: boolean; minLength?: number; placeholder?: string; autoComplete?: "new-password" | "current-password";
}) {
  const { visible, toggle } = createVisibility(props.label, () => !!props.disabled);
  return <div class="field">
    <label for={props.id}>{props.label}</label>
    <div class="relative">
      <input autofocus={props.autoFocus} id={props.id} name={props.name} required={props.required} disabled={props.disabled}
        placeholder={props.placeholder} minlength={props.minLength} autocomplete={props.autoComplete ?? "off"}
        autocapitalize="none" spellcheck={false} type={visible() ? "text" : "password"}
        class={cn("flex h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 pr-11 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", props.class)} />
      <div class="absolute flex right-1 top-1">{toggle}</div>
    </div>
  </div>;
}

export function CopyButton(props: { value: string; label: string }) {
  const [message, setMessage] = createSignal("");
  createEffect(message, text => {
    if (!text) return;
    const timer = setTimeout(() => setMessage(""), 1800);
    return () => clearTimeout(timer);
  });
  return <button type="button" class="icon-button relative" aria-label={props.label} title={props.label}
    disabled={!props.value} onClick={async () => {
      try { await navigator.clipboard.writeText(props.value); setMessage("Copied"); }
      catch { setMessage("Copy failed"); }
    }}>
    <Icon name={message() === "Copied" ? "check" : message() ? "error" : "copy"}/>
    <Show when={message()}><span role="status" class="absolute z-10 right-full whitespace-nowrap text-xs bg-secondary shadow-xl rounded-md px-2 py-1 text-foreground">{message()}</span></Show>
  </button>;
}
