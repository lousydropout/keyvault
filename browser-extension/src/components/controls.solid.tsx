/** @jsxImportSource @solidjs/web */
import { sessionExpired, sessionId } from "@/utils/localVault";
import { createEffect, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./ui/buttonVariants";
import type { VariantProps } from "class-variance-authority";

type ButtonProps = VariantProps<typeof buttonVariants> & {
  "aria-describedby"?: string;
  ref?: (element: HTMLButtonElement) => void;
  id?: string; "aria-label"?: string; "aria-pressed"?: boolean; class?: string; disabled?: boolean; type?: "button" | "submit";
  onClick?: JSX.EventHandler<HTMLButtonElement, MouseEvent>; children: JSX.Element;
};
export function Button(props: ButtonProps) {
  return <button id={props.id} aria-label={props["aria-label"]} aria-pressed={props["aria-pressed"] === undefined ? undefined : props["aria-pressed"] ? "true" : "false"} type={props.type ?? "button"} disabled={props.disabled}
    ref={node => props.ref?.(node)} aria-describedby={props["aria-describedby"]}
    class={cn(buttonVariants({ variant: props.variant, size: props.size }), props.class)}
    onClick={event => props.onClick?.(event)}>{props.children}</button>;
}

export const inputClass = "flex h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export const textareaClass = "block w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

const paths = {
  settings: "M9 5l1-3h4l1 3 2 1 3-.5 2 3.5-2 2v2l2 2-2 3.5-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5L2 15l2-2v-2L2 9l2-3.5 3 .5ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  tools: "M20 11a6 6 0 0 1-6 2L6 21a2 2 0 0 1-3-3l8-8a6 6 0 0 1 7-8l-4 4 4 4 4-4a6 6 0 0 1-2 5Z",
  users: "M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 3a4 4 0 0 1 0 8M19 15q3 1 3 4v2",
  mail: "M2 4h20v16H2ZM2 5l10 8 10-8",
  untrusted: "M2 2l20 20M4 5v6q0 6 8 10l4-3M8 4l4-2 8 3v6l-1 3",
  cloud: "M7 19a5 5 0 0 1-1-10 7 7 0 0 1 13 2 4 4 0 0 1-1 8Z",
  swap: "M3 7h18l-4-4M21 17H3l4 4",
  layers: "M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  wallet: "M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h15V8M20 12h-5v4h5",
  github: "M9 22v-4c-4 1-4-2-6-2M15 22v-4a4 4 0 0 0-1-3c3 0 6-1 6-6a5 5 0 0 0-1-3V2l-4 2a12 12 0 0 0-6 0L5 2v4a5 5 0 0 0-1 3c0 5 3 6 6 6a4 4 0 0 0-1 3",
  external: "M14 3h7v7M21 3 11 13M10 5H4v15h15v-6",
  terminal: "M4 5l7 7-7 7M13 19h7",
  clipboard: "M9 5H5v16h14V5h-4M9 3h6v4H9ZM9 14l2 2 4-5",
  database: "M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0M3 6v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0",
  logout: "M10 3H4v18h6m0-9h11m-5-5 5 5-5 5",
  down: "M6 9l6 6 6-6",
  left: "M15 6l-6 6 6 6",
  close: "M6 6l12 12M6 18 18 6",
  refresh: "M21 3v6h-6M3 21v-6h6M21 9a9 9 0 0 0-17-1M3 15a9 9 0 0 0 17 1",
  pick: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v6m0 10v6M1 12h6m10 0h6",
  scan: "M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M4 12h16",
  sliders: "M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7ZM13 15h4v4h-4Z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 8 0 0 1 16 0",
  timer: "M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0M10 2h4M12 14l3-3",
  edit: "M3 21l1-5L17 3l4 4L8 20ZM14 6l4 4",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  more: "M5 12h.1M12 12h.1M19 12h.1",
  link: "M10 14l4-4M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3",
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
export function Icon(props: { name: keyof typeof paths; size?: number; class?: string; "aria-label"?: string }) {
  return <svg aria-hidden={props["aria-label"] ? undefined : "true"} aria-label={props["aria-label"]} width={props.size ?? 16} height={props.size ?? 16}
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
  id: string; label: string; name?: string; required?: boolean; disabled?: boolean; class?: string;
  "aria-describedby"?: string;
  "aria-details"?: string;
  externalLabel?: boolean; value?: string; maxlength?: number; children?: JSX.Element;
  onInput?: JSX.EventHandler<HTMLInputElement, InputEvent>;
  autoFocus?: boolean; minLength?: number; placeholder?: string; autoComplete?: "new-password" | "current-password";
}) {
  const { visible, toggle } = createVisibility(props.label, () => !!props.disabled);
  // Unlock forms keep their passphrases in the DOM. Only synchronize values
  // supplied by an editor, so changing type never clears an uncontrolled field.
  let input!: HTMLInputElement;
  createEffect(() => props.value, value => {
    if (value !== undefined && input.value !== value) input.value = value;
  });
  return <div class="field">
    {!props.externalLabel && <label for={props.id}>{props.label}</label>}
    <div class="relative">
      <input ref={node => { input = node; }} onInput={props.onInput} maxlength={props.maxlength}
        autofocus={props.autoFocus} id={props.id} name={props.name} required={props.required} disabled={props.disabled}
        aria-describedby={props["aria-describedby"]} aria-details={props["aria-details"]}
        placeholder={props.placeholder} minlength={props.minLength} autocomplete={props.autoComplete ?? "off"}
        autocapitalize="none" spellcheck={false} type={visible() ? "text" : "password"}
        class={cn(inputClass, props.children ? "pr-[76px]" : "pr-11", props.class)} />
      <div class="absolute flex right-1 top-1">{toggle}{props.children}</div>
    </div>
  </div>;
}

export function CopyButton(props: { value: string | (() => Promise<string>); label: string; text?: string }) {
  const [message, setMessage] = createSignal("");
  createEffect(message, text => {
    if (!text) return;
    const timer = setTimeout(() => setMessage(""), 1800);
    return () => clearTimeout(timer);
  });
  return <button type="button" class={props.text ? "text-action shrink-0 flex items-center gap-1 py-2" : "icon-button relative"}
    aria-label={props.label} title={props.label}
    disabled={!props.value} onClick={async event => {
      const button = event.currentTarget;
      const source = props.value;
      const session = sessionId();
      try {
        const text = typeof source === "string" ? source : await source();
        if (!button.isConnected || session !== sessionId() || sessionExpired()) return;
        await navigator.clipboard.writeText(text);
        setMessage("Copied");
      }
      catch { setMessage("Copy failed"); }
    }}>
    <Icon name={message() === "Copied" ? "check" : message() ? "error" : "copy"}/>
    {props.text && <span role="status">{message() || props.text}</span>}
    <Show when={!props.text && message()}><span role="status" class="absolute z-10 right-full whitespace-nowrap text-xs bg-secondary shadow-xl rounded-md px-2 py-1 text-foreground">{message()}</span></Show>
  </button>;
}
