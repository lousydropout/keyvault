/** @jsxImportSource @solidjs/web */
import { createSignal, onSettled, Show } from "solid-js";
import { Icon } from "@/components/controls.solid";

type Options = {
  target: string | null;
  busy: boolean;
  hasPassword: boolean;
  passkeySite: boolean;
  canAdd: boolean;
  linked: boolean;
  run: (action: "once" | "link", button: HTMLButtonElement) => void;
};

const itemClass = "flex w-full text-left items-center gap-2 text-sm py-2 px-2 rounded-md hover:bg-accent focus:bg-accent disabled:opacity-50";

export function LoginActions(props: Options) {
  let trigger!: HTMLButtonElement;
  const [open, setOpen] = createSignal(false);
  function close(restore = true) {
    setOpen(false);
    if (restore) trigger.focus();
  }
  function select(action: "once" | "link") {
    close();
    props.run(action, trigger);
  }

  function Menu() {
    let menu!: HTMLDivElement;
    const items = () => [...menu.querySelectorAll<HTMLButtonElement>("button:enabled")];
    onSettled(() => {
      const rect = trigger.getBoundingClientRect();
      menu.style.right = Math.max(10, window.innerWidth - rect.right) + "px";
      const top = rect.bottom + menu.offsetHeight + 14 <= innerHeight ? rect.bottom + 4 : rect.top - menu.offsetHeight - 4;
      menu.style.top = Math.max(10, top) + "px";
      (items()[0] ?? menu).focus({ preventScroll: true });
      function outside(event: Event) {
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
    return <div role="menu" aria-label="Login actions" tabindex={-1} ref={node => { menu = node; }} onKeyDown={navigate}
      class="fixed z-50 w-64 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-20px)] overflow-y-auto rounded-md border bg-popover text-popover-foreground p-1.5 shadow-md">
      <div class="px-2 py-1.5 text-xs text-muted-foreground border-b">
        {props.target ? <bdi dir="ltr" class="text-foreground font-medium break-all">{props.target}</bdi> :
          "Open the HTTPS site and refresh the page to connect Keyvault."}
      </div>
      {props.hasPassword && <button type="button" role="menuitem" tabindex={-1} disabled={!props.target}
        class={itemClass} onClick={() => select("once")}>
        <Icon name="left" size={17}/>
        <span>Fill on this site<span class="block text-xs text-muted-foreground">Just this time</span></span>
      </button>}
      <button type="button" role="menuitem" tabindex={-1} class={itemClass} disabled={!props.canAdd} onClick={() => select("link")}>
        {props.canAdd || !props.target ? <><Icon name="link" size={17}/><span>Add this site<span class="block text-xs text-muted-foreground">
          {props.hasPassword ? "Remember this address" : "Suggest this account here"}</span></span></> :
          !props.hasPassword && !props.passkeySite ? "Outside this passkey’s domain" :
          <><Icon name="check" size={17}/>{props.linked ? "Site already added" : "Already matches this site"}</>}
      </button>
    </div>;
  }

  return <>
    <button type="button" ref={node => { trigger = node; }} class="icon-button" title="Login actions"
      aria-label="Login actions" aria-haspopup="menu" aria-expanded={open() ? "true" : "false"} disabled={props.busy}
      onKeyDown={event => {
        if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); }
      }} onClick={() => setOpen(value => !value)}><Icon name="more" size={18}/></button>
    <Show when={open()}><Menu /></Show>
  </>;
}
