/** @jsxImportSource @solidjs/web */
import { createSignal, onSettled, Show } from "solid-js";
import type { Hex } from "viem";
import type { View } from "@/components/header";
import { createField, createSelection, createWriter } from "@/components/solidStore";
import { CRED_TO_BE_EDITED, NUM_ENTRIES, PENDING_CREDS, PUBKEY } from "@/constants/hookVariables";
import type { IconOptions } from "@/side_panel/iconAccess";
import type { Keys } from "@/sync/browserSync";
import { currentItems } from "@/utils/cloudItems";
import { basePasswordCred, type Cred } from "@/utils/credentials";
import { getNumEntries } from "@/utils/getNumEntries";
import { openLogin, type LoginSummary } from "@/utils/loginIndex";
import { watchLoginIndex } from "@/utils/watchLoginIndex";
import { VaultList } from "./credentials.solid";
import { LoginForm } from "./loginForm.solid";
import type { CloudStatus } from "./logout.solid";
import { Notes } from "./notes.solid";
import { createChainId, createPasskeyMode, createTab } from "./panelState";
import { PasskeyControl } from "./PasskeyControl.solid";
import { Settings } from "./settings.solid";
import type { WalletOptions } from "./walletSettings.solid";

type Pages = WalletOptions & {
  view: View;
  navigate: (view: View) => Promise<void>;
  logout: () => void;
  keys: Keys | null;
  github?: CloudStatus;
  blocked?: boolean;
  icons?: IconOptions;
};

function TabPasskeys() {
  const { tab, origin, identity } = createTab();
  return <Show keyed when={origin() && tab()?.id !== undefined && identity()}>
    {identity => identity && <PasskeyControl tabId={tab()!.id!} origin={origin()!} automatic/>}
  </Show>;
}

// The passkey port belongs to the unlocked dashboard, independent of its page.
export function AutomaticPasskeys() {
  const { mode } = createPasskeyMode();
  return <Show when={mode() === "automatic"}><TabPasskeys /></Show>;
}

function Logins(props: Pages) {
  const { tab, origin, identity } = createTab(true);
  const { mode } = createPasskeyMode();
  const chainId = createChainId();
  const wallet = createSelection(PUBKEY, "", value => value);
  const count = createWriter(NUM_ENTRIES, -1);
  const edit = createWriter(CRED_TO_BE_EDITED, basePasswordCred, "session");
  const [logins, setLogins] = createSignal<LoginSummary[]>();
  const [error, setError] = createSignal(false);
  onSettled(() => watchLoginIndex(rows => {
    setLogins(rows);
    setError(!rows);
  }));
  async function refresh() {
    const result = await getNumEntries(wallet.value() as Hex, chainId());
    if (result === undefined) throw new Error("No chain response");
    await count.save(result);
  }
  // Hold the sealed index across navigation. Reset search, disclosure and
  // form targets whenever the active document changes.
  return <Show keyed when={identity()}>{identity => identity && <>
    <VaultList tab={tab()} origin={origin()} logins={logins()} error={error()} icons={props.icons}
      manual={mode() === "manual"} add={() => props.navigate("New Credential")}
      edit={async cred => {
        await edit.save(await openLogin(cred));
        await props.navigate("Edit Credential");
      }}
      refresh={props.github || !wallet.value() ? undefined : refresh} />
  </>}</Show>;
}

function NewLogin(props: Pages) {
  const { tab, origin } = createTab();
  return <Show when={tab()} fallback={<p role="status" class="page">Loading site…</p>}>
    <LoginForm tabId={tab()?.id} defaultUrl={origin() ?? ""} icons={props.icons} close={() => props.navigate("Current Page")}/>
  </Show>;
}

function EditLogin(props: Pages) {
  const { tab, origin } = createTab();
  const cred = createField(CRED_TO_BE_EDITED, basePasswordCred, "session");
  return <Show keyed when={cred.ready() && cred.value().id !== -1 && String(cred.value().id)}
    fallback={cred.error() || cred.ready() ? <p role="alert" class="page">Open this login again from Vault.</p> : <p role="status" class="page">Loading login…</p>}>
    {id => id && <LoginForm tabId={tab()?.id} original={cred.value()} defaultUrl={origin() ?? ""} icons={props.icons}
      close={() => props.navigate("Current Page")}/>}
  </Show>;
}

function SecureNotes() {
  const notes = createSelection(PENDING_CREDS, [] as Cred[], rows => currentItems(rows, 4)
    .map(({ title, id, timestamp }) => ({ title, id, timestamp })).sort((a, b) => b.timestamp - a.timestamp));
  return <Notes notes={notes.value()} ready={notes.ready()} error={notes.error() ? new Error("Cannot read notes") : null} />;
}

export function PanelPages(props: Pages) {
  return <Show keyed when={props.view}>{view => {
    switch (view) {
      case "Sync": return null;
      case "Settings": return <Settings {...props}/>;
      case "New Credential": return <NewLogin {...props}/>;
      case "Edit Credential": return <EditLogin {...props}/>;
      case "Secure notes": if (props.github) return <SecureNotes/>; break;
    }
    return <Logins {...props}/>;
  }}</Show>;
}
