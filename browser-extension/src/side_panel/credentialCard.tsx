import { useWorkflow } from "../hooks/useWorkflow";
import { credentialMachine } from "../machines/credentials.machine";
import { fillMapped } from "@/utils/fieldMappings";
import { builtin, type FormField } from "../../../shared/formFields";
import { useSiteIcon } from "./siteIcons";
import { activeSite, type ActiveSite } from "../utils/activeSite";
import { openLogin, type LoginSummary } from "../utils/loginIndex";
import { sessionExpired, sessionId } from "../utils/localVault";
import { Check, ChevronDown, ChevronLeft, Timer, Ellipsis, Link2, Fingerprint, LockKeyhole, Pencil, Trash2, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { View } from "@/components/header";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { CRED_TO_BE_EDITED, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useStoreWriter } from "@/hooks/useBrowserStore";
import { credentialOrigin, mappingOrigin, vaultMatch } from "@/utils/credentialOrigin";
import { basePasswordCred, deletePasswordCred, updatePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { AuthenticatorQr } from "@/components/AuthenticatorQr";
import { AuthenticatorCode } from "./otp";

const colors = ["bg-violet-400/15 text-violet-300", "bg-sky-400/15 text-sky-300",
  "bg-teal-400/15 text-teal-300", "bg-orange-400/15 text-orange-300"];

function SiteIcon({ site }: { site: string }) {
  const icon = useSiteIcon();
  if (icon) return <img alt="" src={icon.body} className="shrink-0 rounded-lg w-8 h-8" />;
  return <span aria-hidden="true" className={"shrink-0 grid place-items-center rounded-lg w-8 h-8 font-semibold " +
    colors[site.charCodeAt(0) % colors.length]}>{site[0].toUpperCase()}</span>;
}

export function CredentialGroup({ site, accounts, tab, autoOpen }: {
  site: string;
  accounts: LoginSummary[];
  tab: ActiveSite | undefined;
  autoOpen: boolean;
}) {
  const [opened, setOpened] = useState<boolean>();
  if (accounts.length === 1) return <CredentialCard key={accounts[0].id} cred={accounts[0]} site={site} tab={tab} />;
  const expanded = opened ?? autoOpen;
  return <section className={"surface px-3 py-2.5" + (autoOpen ? " border-violet-400/50" : "")}>
    <h2>
      <button type="button" className="w-full flex items-center gap-2.5 text-left rounded-lg pr-1 hover:text-violet-200"
        aria-expanded={expanded} onClick={() => setOpened(!expanded)}>
        <SiteIcon site={site} />
        <bdi className="flex-1 min-w-0 [overflow-wrap:anywhere]">{site}</bdi>
        <span className="shrink-0 rounded-full bg-violet-400/15 text-violet-200 text-xs font-medium px-2 py-1">
          {accounts.length} logins
        </span>
        <ChevronDown size={16} aria-hidden="true" className={"text-muted-foreground transition-transform " + (expanded ? "rotate-180" : "")} />
      </button>
    </h2>
    {expanded && accounts.map((cred, index) =>
      <CredentialCard key={cred.id} cred={cred} site={site} tab={tab} account={index + 1} showName={opened} />)}
  </section>;
}

function CredentialCard({ cred, tab, site, account, showName }: {
  cred: LoginSummary;
  site: string;
  account?: number;
  showName?: boolean;
  tab: ActiveSite | undefined;
}) {
  const [, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const setCredToBeEdited = useStoreWriter<PasswordAdditionCred>(CRED_TO_BE_EDITED, basePasswordCred, false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [flow, transition] = useWorkflow(credentialMachine);
  const deleting = flow.matches("deleting");
  const confirm = deleting || flow.matches("confirm");
  const target = tab?.id !== undefined ? credentialOrigin(tab.origin) : null;
  const { rank, passwordMatch: match, passkeySite, linked, canAdd } = vaultMatch(cred, target);
  const current = rank !== "none";
  const canFillUsername = passkeySite && !!cred.username;
  const passkeyOnly = !cred.hasPassword && !!cred.passkeys?.length;
  const menuButton = useRef<HTMLButtonElement>(null);
  const actionKey = `${cred.timestamp}:${tab?.id}:${target}`;
  const busy = !flow.matches("ready");
  const [status, setStatus] = useState("");
  useEffect(() => {
    setStatus("");
    setError("");
  }, [tab?.id, target]);

  async function edit() {
    if (!transition({ type: "EDIT" })) return;
    try {
      await setCredToBeEdited(await openLogin(cred));
      await setView("Edit Credential");
      transition({ type: "DONE" });
    } catch { transition({ type: "FAILED" }); setError("Unable to open login for editing."); }
  }
  async function remove() {
    if (!transition({ type: "CONFIRM" })) return;
    try {
      const login = await openLogin(cred);
      await withCurrentLogins((_, append) => append(deletePasswordCred(login), login));
      transition({ type: "DONE" });
    } catch { setError("Could not delete. Check for newer changes before retrying."); transition({ type: "FAILED" }); }
  }
  // The menu item unmounts on selection. Bind its action to the persistent
  // trigger instead, keyed to this particular login revision, tab and origin.
  async function runSiteAction(action: "fill" | "once" | "link" | "username", button: HTMLButtonElement | null) {
    const usernameOnly = action === "username";
    if (busy || !button || !target || tab?.id === undefined) return;
    const allowed = usernameOnly ? canFillUsername : cred.hasPassword && (action === "once" || match !== "none");
    if (!transition(action === "link" ? { type: "LINK", allowed: canAdd } : { type: "FILL", allowed, usernameOnly })) return;
    const session = sessionId();
    setError("");
    setStatus("");
    async function stillActive() {
      const current = await activeSite();
      return !!button?.isConnected && session === sessionId() && !sessionExpired() &&
        current.id === tab?.id && current.origin === target;
    }
    try {
      if (!await stillActive() || !transition({ type: "VERIFIED" })) throw new Error("Wrong site");
      if (action === "link") {
        const login = await openLogin(cred);
        if (!await stillActive()) throw new Error("Wrong site");
        const linkedSites = [...(login.linkedSites ?? []), target];
        await withCurrentLogins((_, append) => {
          if (!button.isConnected || session !== sessionId() || sessionExpired()) throw new Error("Session ended");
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
    }
  }

  const fill = (event: React.MouseEvent<HTMLButtonElement>) => runSiteAction("fill", event.currentTarget);

  // Only one account in an automatically opened group may be linked to this tab.
  const name = (current || expanded || showName) && cred.username ? cred.username : "Account " + account;
  const Heading = account ? "h3" : "h2";
  return <article className={account ? "border-t mt-2 pt-2" : "surface px-3 py-2.5" + (current ? " border-violet-400/50" : "")}>
    <div className="flex items-center gap-1">
      <Heading className="flex-1 min-w-0">
        <button type="button" className="w-full flex items-center gap-2.5 text-left rounded-lg pr-1 hover:text-violet-200"
          aria-expanded={expanded} onClick={() => {
            setExpanded(!expanded);
            transition({ type: "CANCEL" });
          }}>
          {account ? <UserRound size={15} className="text-muted-foreground" /> : <SiteIcon site={site} />}
          <bdi className="flex-1 min-w-0 [overflow-wrap:anywhere]">{account ? name : site}</bdi>
          {cred.otp && <Timer size={15} className="text-violet-300" aria-label="Authenticator" />}
          {!!cred.passkeys?.length && <Fingerprint size={15} className="text-violet-300" aria-label="Passkey" />}
          <ChevronDown size={16} aria-hidden="true" className={"text-muted-foreground transition-transform " + (expanded ? "rotate-180" : "")} />
        </button>
      </Heading>
      {account && expanded && cred.username && <CopyButton value={cred.username} label="Copy username" />}
      {(cred.hasPassword || passkeyOnly) && <DropdownMenu key={actionKey}>
        <DropdownMenuTrigger ref={menuButton} className="icon-button" title="Login actions"
          aria-label="Login actions" disabled={busy}><Ellipsis size={18} /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={10} className="w-64 max-w-[calc(100vw-2rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto p-1.5">
          <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
            {target ? <bdi dir="ltr" className="text-foreground font-medium">{target}</bdi> : "Open the HTTPS site and refresh the page to connect Keyvault."}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {cred.hasPassword && <DropdownMenuItem disabled={!target} className="gap-2 py-2 cursor-pointer"
            onSelect={() => void runSiteAction("once", menuButton.current)}>
            <ChevronLeft size={17} />
            <span>Fill on this site<span className="block text-xs text-muted-foreground">Just this time</span></span>
          </DropdownMenuItem>}
          <DropdownMenuItem disabled={!canAdd} className="gap-2 py-2 cursor-pointer"
            onSelect={() => void runSiteAction("link", menuButton.current)}>
            {canAdd || !target ? <><Link2 size={17} /><span>Add this site<span className="block text-xs text-muted-foreground">{passkeyOnly ? "Suggest this account here" : "Remember this address"}</span></span></> :
              passkeyOnly && !passkeySite ? "Outside this passkey’s domain" :
              <><Check size={17} />{linked ? "Site already added" : "Already matches this site"}</>}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
    {(account ? expanded && cred.hasPassword : current || expanded) && <div className="mt-2">
      {!account && <div className="row">
        <UserRound size={15} className="text-muted-foreground" />
        <bdi className="flex-1 min-w-0">{cred.username || "No username"}</bdi>
        {expanded && cred.username && <CopyButton value={cred.username} label="Copy username" />}
      </div>}
      {expanded && cred.hasPassword && <div className="row">
        <LockKeyhole size={15} className="text-muted-foreground" />
        <span className="flex-1 tracking-[.16em] text-muted-foreground">••••••••</span>
        <CopyButton value={async () => (await openLogin(cred)).password} label="Copy password" />
      </div>}
    </div>}
    {match !== "none" && target && <button type="button" key={actionKey} disabled={busy} onClick={fill}
      title={"Fill on " + target}
      className="flex items-center justify-center w-full mt-2 py-1 min-h-9 rounded-lg bg-violet-400/20 text-violet-100 hover:bg-violet-400/30 text-[13px] font-semibold">
      <ChevronLeft aria-hidden="true" size={18} />
      {linked || match === "host" ? <span>Fill on <bdi dir="ltr">{new URL(target).host}</bdi></span> : canFillUsername ? "Fill login" : "Fill"}
    </button>}
    {canFillUsername && <button type="button" key={"username:" + actionKey} disabled={busy}
      onClick={event => runSiteAction("username", event.currentTarget)}
      className="flex items-center justify-center w-full mt-2 py-1 min-h-9 rounded-lg bg-violet-400/20 text-violet-100 hover:bg-violet-400/30 text-[13px] font-semibold">
      <ChevronLeft aria-hidden="true" size={18} />Fill username
    </button>}
    {passkeySite && !status && !error && <p className="hint mt-2">Start passkey sign-in on the site, then approve the request.</p>}
    {status && <p role="status" className="hint mt-2">{status}</p>}
    {expanded && <>
      {cred.hasFields && <ExtraFields key={cred.timestamp} cred={cred}/>}
      {cred.passkeys?.map(key => <div className="flex gap-2 items-center text-violet-200 text-[13px] py-1" key={key.id}>
        <Fingerprint size={16} /><span>Passkey · {key.rpId} · <bdi>{key.username}</bdi></span>
      </div>)}
      {passkeyOnly && !passkeySite && <div className="mt-1 space-y-1">
        {canAdd && target ? <>
          <p className="hint">Suggest this account on <bdi className="break-all">{target}</bdi>. The site must request the registered passkey domain.</p>
          <button type="button" key={"link:" + actionKey} className="text-action py-1" disabled={busy}
            onClick={event => runSiteAction("link", event.currentTarget)}>Add this site</button>
        </> : <p className="hint">{target ? "This site is outside the passkey’s domain. Register a separate passkey here." :
          "Keyvault can’t identify this tab. Open the HTTPS sign-in page, allow site access and refresh the page."}</p>}
      </div>}
      {cred.otp && <div className="mt-2 pt-2 border-t text-[13px] text-violet-200">
        <AuthenticatorCode cred={cred} />
        <AuthenticatorQr key={cred.id + ":" + cred.timestamp} login={cred} />
      </div>}
      <div className="flex items-center justify-between border-t mt-2 pt-2">
        <button className="flex items-center gap-1.5 text-action px-1 min-h-8" aria-label="Edit login" disabled={busy} onClick={edit}>
          <Pencil size={14} />Edit
        </button>
        <button className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-rose-300 px-1 min-h-8"
          aria-label="Delete login" disabled={busy && !flow.matches("confirm")} aria-expanded={confirm} onClick={() => transition({ type: confirm ? "CANCEL" : "DELETE" })}>
          <Trash2 size={15} />Delete
        </button>
      </div>
      {confirm && <div className="border-t pt-3 mt-2 space-y-2" role="group" aria-label="Delete this login?">
        <strong>Delete this login?</strong>
        {(cred.otp || !!cred.passkeys?.length) && <p className="hint">This also removes its authenticators. Make sure you have another way to sign in.</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={deleting} onClick={() => transition({ type: "CANCEL" })}>Cancel</Button>
          <Button variant="destructive" size="sm" disabled={deleting} onClick={remove}>Confirm delete</Button>
        </div>
      </div>}
    </>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

function ExtraFields({ cred }: { cred: LoginSummary }) {
  const [fields, setFields] = useState<FormField[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    void openLogin(cred).then(login => {
      if (live) setFields(login.formFields?.filter(row => !builtin(row.role))
        .map(row => row.role === "hidden" ? { ...row, value: "" } : row));
    }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [cred]);
  if (error) return <p role="alert">Unable to read additional fields.</p>;
  return <>{fields?.map((row, i) => <div className="row mt-2" key={i}>
    <span className="min-w-0 [overflow-wrap:anywhere]"><bdi className="hint block">{row.label}</bdi>
      <bdi>{row.role === "hidden" ? "••••••••" : row.value}</bdi></span>
    <CopyButton label={"Copy " + row.label} value={async () => {
      const value = (await openLogin(cred)).formFields?.filter(field => !builtin(field.role))[i]?.value;
      if (!value) throw Error();
      return value;
    }}/>
  </div>)}</>;
}
