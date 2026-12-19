/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import { dynamic } from "@solidjs/web";
import { createActor } from "xstate";
import { createWorkflow } from "@/components/solidActor";
import { Button, Icon, CopyButton } from "@/components/controls.solid";
import { focusCancel, startPage } from "@/components/panelFocus";
import { AuthenticatorQr } from "@/components/AuthenticatorQr.solid";
import { AuthenticatorCode } from "./otp.solid";
import { LoginActions } from "./LoginActions.solid";
import { credentialOrigin, mappingOrigin, vaultMatch } from "@/utils/credentialOrigin";
import { deletePasswordCred, updatePasswordCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { credentialMachine } from "../machines/credentials.machine";
import { fillMapped } from "@/utils/fieldMappings";
import { builtin, type FormField } from "../../../shared/formFields";
import { activeSite, type ActiveSite } from "../utils/activeSite";
import { openLogin, type LoginSummary } from "../utils/loginIndex";
import { sessionExpired, sessionId } from "../utils/localVault";

const colors = ["bg-violet-400/15 text-violet-300", "bg-sky-400/15 text-sky-300",
  "bg-teal-400/15 text-teal-300", "bg-orange-400/15 text-orange-300"];

type GroupProps = {
  site: string;
  accounts: LoginSummary[];
  tab: ActiveSite | undefined;
  autoOpen: boolean;
  icon?: string;
  edit: (cred: LoginSummary) => Promise<void>;
};

function SiteIcon(props: { site: string; icon?: string }) {
  return <Show when={props.icon} fallback={
    <span aria-hidden="true" class={"shrink-0 grid place-items-center rounded-lg w-8 h-8 font-semibold " +
      colors[props.site.charCodeAt(0) % colors.length]}>{props.site[0].toUpperCase()}</span>
  }><img alt="" src={props.icon} class="shrink-0 rounded-lg w-8 h-8" /></Show>;
}

export function CredentialGroup(props: GroupProps) {
  const [opened, setOpened] = createSignal<boolean>();
  const expanded = () => opened() ?? props.autoOpen;
  return <Show when={props.accounts.length > 1} fallback={
    <For each={props.accounts} keyed={cred => cred.id}>
      {cred => <CredentialCard cred={cred()} group={props}/>}
    </For>
  }>
    <section class={"surface px-3 py-2.5" + (props.autoOpen ? " border-violet-400/50" : "")}>
      <h2>
        <button type="button" class="w-full flex items-center gap-2.5 text-left rounded-lg pr-1 hover:text-violet-200"
          aria-expanded={expanded() ? "true" : "false"} onClick={() => setOpened(!expanded())}>
          <SiteIcon site={props.site} icon={props.icon} />
          <bdi class="flex-1 min-w-0 [overflow-wrap:anywhere]">{props.site}</bdi>
          <span class="shrink-0 rounded-full bg-violet-400/15 text-violet-200 text-xs font-medium px-2 py-1">
            {props.accounts.length} logins
          </span>
          <Icon name="down" class={"text-muted-foreground transition-transform " + (expanded() ? "rotate-180" : "")} />
        </button>
      </h2>
      <Show when={expanded()}>
        <For each={props.accounts} keyed={cred => cred.id}>
          {(cred, index) => <CredentialCard cred={cred()} group={props} account={index() + 1} showName={opened()}/>}
        </For>
      </Show>
    </section>
  </Show>;
}

function CredentialCard(props: { cred: LoginSummary; group: GroupProps; account?: number; showName?: boolean }) {
  const [error, setError] = createSignal("");
  const [expanded, setExpanded] = createSignal(false);
  const { state: flow, transition } = createWorkflow(createActor(credentialMachine));
  const deleting = () => flow().matches("deleting");
  const confirm = () => deleting() || flow().matches("confirm");
  const warningId = createUniqueId();
  const warning = () => props.cred.otp || props.cred.passkeys?.length ? warningId : undefined;
  let deleteButton!: HTMLButtonElement;
  let cancelButton!: HTMLButtonElement;
  let review!: HTMLDivElement;
  createEffect(confirm, visible => {
    if (visible) focusCancel(cancelButton, review);
  });
  function cancelDelete() {
    if (!deleting() && transition({ type: "CANCEL" })) deleteButton.focus();
  }
  const destination = () => props.group.tab?.id !== undefined ? credentialOrigin(props.group.tab.origin) : null;
  const eligibility = createMemo(() => vaultMatch(props.cred, destination()));
  const current = () => eligibility().rank !== "none";
  const canFillUsername = () => eligibility().passkeySite && !!props.cred.username;
  const passkeyOnly = () => !props.cred.hasPassword && !!props.cred.passkeys?.length;
  const actionKey = () => `${props.cred.timestamp}:${props.group.tab?.id}:${destination()}`;
  const busy = () => !flow().matches("ready");
  const [status, setStatus] = createSignal("");
  const [filling, setFilling] = createSignal<"fill" | "once" | "username">();
  const statusId = createUniqueId(), errorId = createUniqueId();
  const feedback = () => error() ? errorId : status() ? statusId : undefined;

  // Never carry a pending deletion over to a different login revision.
  const revision = createMemo(actionKey);
  createEffect(revision, () => { transition({ type: "CANCEL" }); });

  async function edit() {
    if (!transition({ type: "EDIT" })) return;
    try {
      await props.group.edit(props.cred);
      transition({ type: "DONE" });
    } catch { transition({ type: "FAILED" }); setError("Unable to open login for editing."); }
  }
  async function remove() {
    if (!transition({ type: "CONFIRM" })) return;
    const heading = deleteButton.closest("main")?.querySelector("h1");
    try {
      const login = await openLogin(props.cred);
      await withCurrentLogins((_, append) => append(deletePasswordCred(login), login));
      transition({ type: "DONE" });
      if (heading) startPage(heading);
    } catch { setError("Could not delete. Check for newer changes before retrying."); transition({ type: "FAILED" }); }
  }
  // The menu item unmounts on selection. Bind its action to the persistent
  // trigger instead, keyed to this particular login revision, tab and origin.
  async function runSiteAction(action: "fill" | "once" | "link" | "username", button: HTMLButtonElement | null) {
    const cred = props.cred, tab = props.group.tab, target = destination();
    const { passwordMatch: match, canAdd } = eligibility();
    const key = actionKey();
    const usernameOnly = action === "username";
    if (busy() || !button || !target || tab?.id === undefined) return;
    const allowed = usernameOnly ? canFillUsername() : cred.hasPassword && (action === "once" || match !== "none");
    if (!transition(action === "link" ? { type: "LINK", allowed: canAdd } : { type: "FILL", allowed, usernameOnly })) return;
    const session = sessionId();
    if (action !== "link") setFilling(action);
    setError("");
    setStatus("");
    async function stillActive() {
      const current = await activeSite();
      return key === actionKey() && !!button?.isConnected && session === sessionId() && !sessionExpired() &&
        current.id === tab?.id && current.origin === target;
    }
    try {
      if (!await stillActive() || !transition({ type: "VERIFIED" })) throw new Error("Wrong site");
      if (action === "link") {
        const login = await openLogin(cred);
        if (!await stillActive()) throw new Error("Wrong site");
        const linkedSites = [...(login.linkedSites ?? []), target];
        await withCurrentLogins((_, append) => {
          if (key !== actionKey() || !button.isConnected || session !== sessionId() || sessionExpired()) throw new Error("Session ended");
          append(updatePasswordCred(login, { linkedSites }), login);
        });
        setStatus("Added " + new URL(target).host + ". Manage additional websites in Edit login.");
        return;
      }
      if (cred.hasMappings && mappingOrigin(cred.url) === target) {
        if (!transition({ type: "FIELDS", kind: "mapped" })) return;
        const result = await fillMapped(await openLogin(cred), target, tab.id, usernameOnly, stillActive);
        if (result === 0) setError("No unique field matched. Edit the login to check its mappings.");
        else if (result < 0) setStatus("Some fields were skipped. Check the form and your mappings.");
        else setStatus(usernameOnly ? "Username filled. Choose passkey sign-in on the site, then approve the request." :
          "Login filled. Check the fields before signing in.");
        return;
      }
      const request = { type: "FROM_EXTENSION", expectedOrigin: target, ...(usernameOnly && { usernameOnly: true }) };
      const fields = await chrome.tabs.sendMessage(tab.id, { ...request, action: "checkLoginFields" }, { frameId: 0 });
      const failed = usernameOnly ? "No clear username field. You can still choose passkey sign-in on the site." :
        "Could not identify a sign-in field. Check the site and copy manually if the form is embedded.";
      if (usernameOnly ? fields !== "username" : fields !== "password" && (fields !== "username" || !cred.username)) {
        transition({ type: "FAILED" });
        setError(failed);
        return;
      }
      if (!transition({ type: "FIELDS", kind: fields })) throw new Error("Invalid field");
      // An email-first page needs no password, even in the isolated world.
      const password = !usernameOnly && fields === "password" ? (await openLogin(cred)).password : undefined;
      if (!await stillActive()) throw new Error("Wrong site");
      const result = await chrome.tabs.sendMessage(tab.id, {
        ...request, action: "fillCredentials", username: cred.username, ...(password && { password }),
      }, { frameId: 0 });
      if (result?.filled !== true) setError(failed);
      else if (usernameOnly) setStatus("Username filled. Choose passkey sign-in on the site, then approve the request.");
      else if (password) setStatus("Login filled. Check the fields before signing in.");
      else setStatus(match === "none" ? "Username filled. Use the same menu on the password step." :
        "Username filled. Continue on the site, then choose Fill again for your password.");
    } catch {
      transition({ type: "FAILED" });
      setError(action === "link" ? "Could not add this site. Check the tab and login, then try again." :
        "Could not fill this page. Reload the site and try again.");
    } finally {
      transition({ type: "DONE" });
      setFilling(undefined);
    }
  }

  const name = () => (current() || expanded() || props.showName) && props.cred.username ? props.cred.username : "Account " + props.account;
  const Heading = dynamic(() => props.account ? "h3" : "h2");
  return <article class={props.account ? "border-t mt-2 pt-2" : "surface px-3 py-2.5" + (current() ? " border-violet-400/50" : "")}>
    <div class="flex items-center gap-1">
      <Heading class="flex-1 min-w-0">
        <button type="button" class="w-full flex items-center gap-2.5 text-left rounded-lg pr-1 hover:text-violet-200"
          aria-expanded={expanded() ? "true" : "false"} onClick={() => {
            setExpanded(!expanded());
            transition({ type: "CANCEL" });
          }}>
          {props.account ? <Icon name="user" size={15} class="text-muted-foreground" /> : <SiteIcon site={props.group.site} icon={props.group.icon} />}
          <bdi class="flex-1 min-w-0 [overflow-wrap:anywhere]">{props.account ? name() : props.group.site}</bdi>
          {props.cred.otp && <Icon name="timer" size={15} class="text-violet-300" aria-label="Authenticator" />}
          {!!props.cred.passkeys?.length && <Icon name="fingerprint" size={15} class="text-violet-300" aria-label="Passkey" />}
          <Icon name="down" size={16} class={"text-muted-foreground transition-transform " + (expanded() ? "rotate-180" : "")} />
        </button>
      </Heading>
      {props.account && expanded() && props.cred.username && <CopyButton value={props.cred.username} label="Copy username" />}
      {(props.cred.hasPassword || passkeyOnly()) && <Show keyed when={actionKey()}>
        {key => <LoginActions target={destination()} busy={busy()} filling={filling() === "once"} feedback={feedback()}
          hasPassword={props.cred.hasPassword} passkeySite={eligibility().passkeySite}
          canAdd={eligibility().canAdd} linked={eligibility().linked} run={(action, button) => { if (key === actionKey()) void runSiteAction(action, button); }}/>}
      </Show>}
    </div>
    {(props.account ? expanded() && props.cred.hasPassword : current() || expanded()) && <div class="mt-2">
      {!props.account && <div class="row">
        <Icon name="user" size={15} class="text-muted-foreground" />
        <bdi class="flex-1 min-w-0">{props.cred.username || "No username"}</bdi>
        {expanded() && props.cred.username && <CopyButton value={props.cred.username} label="Copy username" />}
      </div>}
      {expanded() && props.cred.hasPassword && <div class="row">
        <Icon name="lock" size={15} class="text-muted-foreground" />
        <span class="flex-1 tracking-[.16em] text-muted-foreground">••••••••</span>
        <CopyButton value={async () => (await openLogin(props.cred)).password} label="Copy password" />
      </div>}
    </div>}
    {/* Keep the invoking control focused while Fill runs. runSiteAction and the
        workflow both reject a second activation until the operation finishes. */}
    {eligibility().passwordMatch !== "none" && destination() && <button type="button" disabled={busy() && filling() !== "fill"}
      aria-disabled={busy() ? "true" : undefined} aria-describedby={feedback()} onClick={event => runSiteAction("fill", event.currentTarget)}
      title={"Fill on " + destination()}
      class="flex items-center justify-center w-full mt-2 py-1 min-h-9 rounded-lg bg-violet-400/20 text-violet-100 hover:bg-violet-400/30 text-[13px] font-semibold">
      <Icon name="left" size={18} />
      {eligibility().linked || eligibility().passwordMatch === "host" ? <span>Fill on <bdi dir="ltr">{new URL(destination()!).host}</bdi></span> : canFillUsername() ? "Fill login" : "Fill"}
    </button>}
    {canFillUsername() && <button type="button" disabled={busy() && filling() !== "username"}
      aria-disabled={busy() ? "true" : undefined} aria-describedby={feedback()}
      onClick={event => runSiteAction("username", event.currentTarget)}
      class="flex items-center justify-center w-full mt-2 py-1 min-h-9 rounded-lg bg-violet-400/20 text-violet-100 hover:bg-violet-400/30 text-[13px] font-semibold">
      <Icon name="left" size={18} />Fill username
    </button>}
    {eligibility().passkeySite && !status() && !error() && <p class="hint mt-2">Start passkey sign-in on the site, then approve the request.</p>}
    {/* Update an existing live region so keyboard Fill announces the next step. */}
    <p id={statusId} role="status" aria-live="polite" aria-atomic="true" class={status() ? "hint mt-2" : ""}>{status()}</p>
    {expanded() && <>
      {props.cred.hasFields && <ExtraFields cred={props.cred}/>}
      {props.cred.passkeys?.map(key => <div class="flex gap-2 items-center text-violet-200 text-[13px] py-1">
        <Icon name="fingerprint" size={16} /><span>Passkey · {key.rpId} · <bdi>{key.username}</bdi></span>
      </div>)}
      {passkeyOnly() && !eligibility().passkeySite && <div class="mt-1 space-y-1">
        {eligibility().canAdd && destination() ? <>
          <p class="hint">Suggest this account on <bdi class="break-all">{destination()}</bdi>. The site must request the registered passkey domain.</p>
          <button type="button" class="text-action py-1" disabled={busy()}
            onClick={event => runSiteAction("link", event.currentTarget)}>Add this site</button>
        </> : <p class="hint">{destination() ? "This site is outside the passkey’s domain. Register a separate passkey here." :
          "Keyvault can’t identify this tab. Open the HTTPS sign-in page, allow site access and refresh the page."}</p>}
      </div>}
      {props.cred.otp && <div class="mt-2 pt-2 border-t text-[13px] text-violet-200">
        <AuthenticatorCode cred={props.cred} />
        <Show keyed when={actionKey()}>{key => key && <AuthenticatorQr login={props.cred}/>}</Show>
      </div>}
      <div class="flex items-center justify-between border-t mt-2 pt-2">
        <button class="flex items-center gap-1.5 text-action px-1 min-h-8" aria-label="Edit login" disabled={busy()} onClick={edit}>
          <Icon name="edit" size={14} />Edit
        </button>
        <button class="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-rose-300 px-1 min-h-8"
          ref={node => { deleteButton = node; }} aria-label="Delete login" disabled={busy() && !flow().matches("confirm")} aria-expanded={confirm() ? "true" : "false"} onClick={() => transition({ type: confirm() ? "CANCEL" : "DELETE" })}>
          <Icon name="trash" size={15} />Delete
        </button>
      </div>
      {confirm() && <div ref={node => { review = node; }} class="border-t pt-3 mt-2 space-y-2 scroll-mb-2" role="group" aria-label="Delete this login?"
        onKeyDown={event => { if (event.key === "Escape") cancelDelete(); }}>
        <strong>Delete this login?</strong>
        {warning() && <p id={warningId} class="hint">
          This also removes {[
            props.cred.otp && "the authenticator",
            !!props.cred.passkeys?.length && "saved passkeys",
          ].filter(Boolean).join(" and ")} for this login. Make sure you have another way to sign in.
        </p>}
        <div class="flex justify-end gap-2 max-[280px]:flex-col">
          <Button ref={node => { cancelButton = node; }} aria-describedby={warning()} variant="ghost" size="sm" disabled={deleting()} onClick={cancelDelete}>Cancel</Button>
          <Button aria-describedby={warning()} variant="destructive" size="sm" disabled={deleting()} onClick={remove}>Confirm delete</Button>
        </div>
      </div>}
    </>}
    {error() && <p id={errorId} role="alert">{error()}</p>}
  </article>;
}

function ExtraFields(props: { cred: LoginSummary }) {
  const [fields, setFields] = createSignal<FormField[]>();
  const [error, setError] = createSignal(false);
  createEffect(() => props.cred, cred => {
    let live = true;
    setFields(undefined);
    setError(false);
    void openLogin(cred).then(login => {
      if (live) setFields(login.formFields?.filter(row => !builtin(row.role))
        .map(row => row.role === "hidden" ? { ...row, value: "" } : row));
    }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  });
  return <Show when={!error()} fallback={<p role="alert">Unable to read additional fields.</p>}>
    <For each={fields()}>{(row, index) => <div class="row mt-2">
      <span class="min-w-0 [overflow-wrap:anywhere]"><bdi class="hint block">{row.label}</bdi>
        <bdi>{row.role === "hidden" ? "••••••••" : row.value}</bdi></span>
      <CopyButton label={"Copy " + row.label} value={async () => {
        const value = (await openLogin(props.cred)).formFields?.filter(field => !builtin(field.role))[index()]?.value;
        if (!value) throw Error();
        return value;
      }}/>
    </div>}</For>
  </Show>;
}
