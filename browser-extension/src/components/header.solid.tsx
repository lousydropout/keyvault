/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, For } from "solid-js";
import { Icon } from "./controls.solid";
import type { View } from "./header";
import { MenuButton } from "./MenuButton.solid";
import { mountSolid } from "./mountSolid";

const tabs = [
  ["Vault", "key", "Current Page"],
  ["Sync", "refresh", "Sync"],
  ["Settings", "settings", "Settings"],
] as const;
const tools = [
  ["New login", "plus", "New Credential"],
  ["Secure notes", "note", "Secure notes"],
  ["Contacts", "users", "Contacts"],
  ["Page messages", "mail", "Page messages"],
  ["Message keys", "key", "Generate Keypair"],
  ["Encrypt / decrypt", "mail", "Encrypt message"],
] as const;

type Props = { github?: boolean; view: View; setView: (view: View) => void };

export function Header(props: Props) {
  const visible = createMemo(() => tools.filter(([, , target]) =>
    (props.github ? target !== "Encrypt message" : target !== "Secure notes") &&
    (import.meta.env.MODE !== "firefox" || target !== "Page messages")));
  const active = createMemo(() => {
    const view = props.view;
    if (view === "Settings" || view === "Sync") return view;
    return view !== "New Credential" && tools.some(([, , target]) => target === view) ? "Tools" : "Vault";
  });
  const style = (label: string) =>
    "flex flex-col gap-1 py-2 items-center text-xs font-medium border-b-2 hover:text-violet-200 " +
    (label === active() ? "border-violet-400 text-violet-300" : "border-transparent text-muted-foreground");
  createEffect(() => props.view, () => window.scrollTo(0, 0));

  return <nav aria-label="Main" class="sticky top-0 z-10 grid grid-cols-4 bg-background border-b px-3">
    <For each={tabs}>{([label, icon, target]) => <button type="button" class={style(label)}
      aria-current={active() === label ? "page" : undefined} onClick={() => props.setView(target)}>
      <Icon name={icon} size={18} />{label}
    </button>}</For>
    <MenuButton class={style("Tools")} label="Tools" active={active() === "Tools"} items={close =>
      <For each={visible()}>{([label, icon, target]) =>
        <button type="button" role="menuitem" tabindex={-1}
          class="flex items-center w-full gap-2 text-sm p-2.5 rounded-md hover:bg-accent focus:bg-accent"
          onClick={() => { close(); props.setView(target); }}>
          <Icon name={icon} />{label}
        </button>}
      </For>}>
      <Icon name="tools" size={18} />Tools
    </MenuButton>
  </nav>;
}

export const mountHeader = mountSolid<Props>(props => <Header {...props()} />);
