/** @jsxImportSource @solidjs/web */
import { MenuButton } from "@/components/MenuButton.solid";
import { Icon } from "@/components/controls.solid";

type Options = {
  target: string | null;
  busy: boolean;
  filling: boolean;
  feedback?: string;
  hasPassword: boolean;
  passkeySite: boolean;
  canAdd: boolean;
  linked: boolean;
  run: (action: "once" | "link", button: HTMLButtonElement) => void;
};

const itemClass = "flex w-full text-left items-center gap-2 text-sm py-2 px-2 rounded-md hover:bg-accent focus:bg-accent disabled:opacity-50";

export function LoginActions(props: Options) {
  return <MenuButton class="icon-button" label="Login actions" disabled={props.busy && !props.filling}
    pending={props.filling} describedBy={props.feedback} items={(close, trigger) => {
    function select(action: "once" | "link") {
      close();
      props.run(action, trigger);
    }
    return <>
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
    </>;
  }}>
    <Icon name="more" size={18}/>
  </MenuButton>;
}
