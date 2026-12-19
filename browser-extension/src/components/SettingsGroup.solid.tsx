/** @jsxImportSource @solidjs/web */
import { createSignal, Show, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Icon } from "./controls.solid";

type Props = {
  title: string;
  icon: Parameters<typeof Icon>[0]["name"];
  detail: JSX.Element;
  children: JSX.Element;
  open?: boolean;
  defaultOpen?: boolean;
  onChange?: (next: boolean) => void;
};

// Dispose hidden fields and their subscriptions, including unlocked secrets.
export function SettingsGroup(props: Props) {
  const [expanded, setExpanded] = createSignal(untrack(() => props.defaultOpen ?? false));
  const visible = () => props.open ?? expanded();
  const id = "settings-" + props.title.toLowerCase().replaceAll(" ", "-");
  return <section class="rounded-xl border bg-card">
    <h2>
      <button type="button" aria-expanded={visible() ? "true" : "false"} aria-controls={id} aria-label={props.title}
        aria-describedby={id + "-detail"} onClick={() => (props.onChange ?? setExpanded)(!visible())}
        class="w-full rounded-xl flex items-center gap-3 text-left p-3.5 hover:bg-secondary">
        <Icon name={props.icon} size={18} class="text-violet-300 shrink-0" />
        <span class="flex-1 min-w-0">{props.title}
          <span id={id + "-detail"} class="hint block font-normal mt-0.5">{props.detail}</span>
        </span>
        <Icon name="down" size={17} class={"shrink-0 text-muted-foreground " + (visible() ? "rotate-180" : "")} />
      </button>
    </h2>
    <div id={id} hidden={!visible()} class="border-t p-3.5 space-y-3"><Show when={visible()}>{props.children}</Show></div>
  </section>;
}

export function Switch(props: {
  id?: string; label: string; checked: boolean; disabled?: boolean; onChange: (enabled: boolean) => void;
}) {
  return <button id={props.id} type="button" role="switch" aria-label={props.label}
    aria-checked={props.checked ? "true" : "false"} disabled={props.disabled} onClick={() => props.onChange(!props.checked)}
    class={"inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-50 " +
      (props.checked ? "bg-primary" : "bg-zinc-600")}>
    <span class={"block h-5 w-5 rounded-full bg-white shadow-lg transition-transform " +
      (props.checked ? "translate-x-5" : "translate-x-0")} />
  </button>;
}
