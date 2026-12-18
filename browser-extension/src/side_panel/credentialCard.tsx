import { activeSite, type ActiveSite } from "../utils/activeSite";
import { openLogin, type LoginSummary } from "../utils/loginIndex";
import { sessionExpired, sessionId } from "../utils/localVault";
import { Check, ChevronLeft, Ellipsis, Link2, Fingerprint, LockKeyhole, Pencil, Trash2, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { View } from "@/components/header";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { CRED_TO_BE_EDITED, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useStoreWriter } from "@/hooks/useBrowserStore";
import { credentialOrigin, loginMatch } from "@/utils/credentialOrigin";
import { basePasswordCred, deletePasswordCred, updatePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { AuthenticatorQr } from "@/components/AuthenticatorQr";
import { AuthenticatorCode } from "./otp";

const colors = ["bg-violet-400/15 text-violet-300", "bg-sky-400/15 text-sky-300",
  "bg-teal-400/15 text-teal-300", "bg-orange-400/15 text-orange-300"];

export function CredentialCard({ cred, tab }: {
  cred: LoginSummary;
  tab: ActiveSite | undefined;
}) {
  const [, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const setCredToBeEdited = useStoreWriter<PasswordAdditionCred>(CRED_TO_BE_EDITED, basePasswordCred, false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const origin = credentialOrigin(cred.url);
  const site = origin ? new URL(origin).host : cred.url || "Login";
  const target = credentialOrigin(tab?.origin);
  const match = cred.hasPassword && tab?.id !== undefined ? loginMatch(cred.url, target, cred.linkedSites) : "none";
  const linked = cred.hasPassword && !!target && !!cred.linkedSites?.includes(target);
  const menuButton = useRef<HTMLButtonElement>(null);
  const actionKey = `${cred.timestamp}:${tab?.id}:${target}`;
  const fillStyle = "inline-flex shrink-0 items-center rounded-lg bg-violet-400/15 text-violet-200 hover:bg-violet-400/30 pl-1 pr-2.5 min-h-9 text-[13px] font-semibold";
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    setStatus("");
    setError("");
  }, [tab?.id, target]);

  async function edit() {
    try {
      await setCredToBeEdited(await openLogin(cred));
      await setView("Edit Credential");
    } catch { setError("Unable to open login for editing."); }
  }
  async function remove() {
    setDeleting(true);
    try {
      const login = await openLogin(cred);
      await withCurrentLogins((_, append) => append(deletePasswordCred(login), login));
    } catch { setError("Could not delete. Check for newer changes before retrying."); setDeleting(false); }
  }
  // The menu item unmounts on selection. Bind its action to the persistent
  // trigger instead, keyed to this particular login revision, tab and origin.
  async function runSiteAction(action: "fill" | "once" | "link", button: HTMLButtonElement | null) {
    if (busy || !button || !target || tab?.id === undefined || !cred.hasPassword) return;
    if (action === "fill" && match === "none") return;
    if (action === "link" && match !== "none") return;
    const session = sessionId();
    setBusy(true);
    setError("");
    setStatus("");
    async function stillActive() {
      const current = await activeSite();
      return button?.isConnected && session === sessionId() && !sessionExpired() &&
        current.id === tab?.id && current.origin === target;
    }
    try {
      if (!await stillActive()) throw new Error("Wrong site");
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
      const request = { type: "FROM_EXTENSION", expectedOrigin: target };
      const fields = await chrome.tabs.sendMessage(tab.id, { ...request, action: "checkLoginFields" }, { frameId: 0 });
      const failed = "Could not identify a sign-in field. Check the site and copy manually if the form is embedded.";
      if (fields !== "password" && (fields !== "username" || !cred.username)) {
        setError(failed);
        return;
      }
      // An email-first page needs no password, even in the isolated world.
      const password = fields === "password" ? (await openLogin(cred)).password : undefined;
      if (!await stillActive()) throw new Error("Wrong site");
      const result = await chrome.tabs.sendMessage(tab.id, {
        ...request, action: "fillCredentials", username: cred.username, password,
      }, { frameId: 0 });
      if (result?.filled !== true) setError(failed);
      else if (password) setStatus("Login filled. Check the fields before signing in.");
      else setStatus(match === "none" ? "Username filled. Use the same menu on the password step." :
        "Username filled. Continue on the site, then choose Fill again for your password.");
    } catch {
      setError(action === "link" ? "Could not add this site. Check the tab and login, then try again." :
        "Could not fill this page. Reload the site and try again.");
    } finally {
      setBusy(false);
    }
  }

  const fill = (event: React.MouseEvent<HTMLButtonElement>) => runSiteAction("fill", event.currentTarget);

  return <article className="surface py-3">
    <div className="row mb-2">
      <div className="flex items-center gap-2.5 min-w-0">
        {match === "exact" && !linked ? <button type="button" key={actionKey} className={fillStyle}
          disabled={busy} title={"Fill on " + target} onClick={fill}>
          <ChevronLeft aria-hidden="true" size={18} />Fill
        </button> : <span aria-hidden="true" className={"shrink-0 hidden min-[350px]:grid place-items-center rounded-lg w-8 h-8 font-semibold " +
          colors[site.charCodeAt(0) % colors.length]}>{site[0].toUpperCase()}</span>}
        <h2 title={cred.url}><bdi>{site}</bdi></h2>
      </div>
      <div className="flex items-center shrink-0 -mr-1">
        {cred.hasPassword && <DropdownMenu key={actionKey}>
          <DropdownMenuTrigger ref={menuButton} className="icon-button" title="Use on another site"
            aria-label="Login actions" disabled={busy || deleting}><Ellipsis size={18} /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" collisionPadding={10} className="w-64 max-w-[calc(100vw-2rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto p-1.5">
            <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
              {target ? <bdi dir="ltr" className="text-foreground font-medium">{target}</bdi> : "Open an HTTPS page to use this login."}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!target} className="gap-2 py-2 cursor-pointer"
              onSelect={() => void runSiteAction("once", menuButton.current)}>
              <ChevronLeft size={17} />
              <span>Fill on this site<span className="block text-xs text-muted-foreground">Just this time</span></span>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!target || match !== "none"} className="gap-2 py-2 cursor-pointer"
              onSelect={() => void runSiteAction("link", menuButton.current)}>
              {match === "none" ? <><Link2 size={17} /><span>Add this site<span className="block text-xs text-muted-foreground">Remember this address</span></span></> :
                <><Check size={17} />{linked ? "Site already added" : "Already matches this site"}</>}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
        <button className="icon-button" aria-label="Edit login" title="Edit login" onClick={edit}><Pencil size={15} /></button>
        <button className="icon-button hover:text-rose-300" aria-label="Delete login" title="Delete login"
          aria-expanded={confirm} onClick={() => setConfirm(!confirm)}><Trash2 size={16} /></button>
      </div>
    </div>
    <div className="row -mr-1">
      <UserRound size={15} className="text-muted-foreground" />
      <bdi className="flex-1 min-w-0">{cred.username || "No username"}</bdi>
      {cred.username && <CopyButton value={cred.username} label="Copy username" />}
    </div>
    {cred.hasPassword && <div className="row -mr-1">
      <LockKeyhole size={15} className="text-muted-foreground" />
      <span className="flex-1 tracking-[.16em] text-muted-foreground">••••••••</span>
      <CopyButton value={async () => (await openLogin(cred)).password} label="Copy password" />
    </div>}
    {(match === "host" || linked) && target && <button type="button" key={actionKey} disabled={busy} onClick={fill}
      title={"Fill on " + target} className={fillStyle + " w-full mt-2 justify-center py-1"}>
      <ChevronLeft aria-hidden="true" size={18} />
      <span>Fill on <bdi dir="ltr">{new URL(target).host}</bdi></span>
    </button>}
    {status && <p role="status" className="hint mt-2">{status}</p>}
    {cred.passkeys?.map(key => <div className="flex gap-2 items-center text-violet-200 text-[13px] py-1" key={key.id}>
      <Fingerprint size={16} /><span>Passkey · {key.rpId} · <bdi>{key.username}</bdi></span>
    </div>)}
    {cred.otp && <div className="mt-2 pt-2 border-t text-[13px] text-violet-200">
      <AuthenticatorCode cred={cred} />
      <AuthenticatorQr key={cred.id + ":" + cred.timestamp} login={cred} />
    </div>}
    {confirm && <div className="border-t pt-3 mt-2 space-y-2" role="group" aria-label="Delete this login?">
      <strong>Delete this login?</strong>
      {(cred.otp || !!cred.passkeys?.length) && <p className="hint">This also removes its authenticators. Make sure you have another way to sign in.</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={deleting} onClick={() => setConfirm(false)}>Cancel</Button>
        <Button variant="destructive" size="sm" disabled={deleting} onClick={remove}>Confirm delete</Button>
      </div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </article>;
}
