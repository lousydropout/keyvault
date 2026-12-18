import { useWorkflow } from "../hooks/useWorkflow";
import { editorMachine } from "../machines/credentials.machine";
import { useFormFields } from "./FormFields";
import { useLoginIcon } from "./siteIcons";
import { sessionId, sessionExpired } from "@/utils/localVault";
import { SecretInput } from "@/components/SecretInput";
import { Fingerprint, RefreshCw, SlidersHorizontal } from "lucide-react";
import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "@/components/CopyButton";
import { View } from "@/components/header";
import { CRED_TO_BE_EDITED, VIEW } from "@/constants/hookVariables";
import { useBrowserStore } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { credentialOrigin, mappingOrigin, vaultMatch } from "@/utils/credentialOrigin";
import { basePasswordCred, createNewPasswordCred, updatePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { useOtpEditor } from "./otp";
import { generatePassword } from "@/utils/generatePassword";

const groups = { Lowercase: "abcdefghijklmnopqrstuvwxyz", Uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  Numbers: "0123456789", Symbols: "!@#$%^&*()-+_?" };

function LoginForm({ original, defaultUrl, tabId }: { tabId?: number; original?: PasswordAdditionCred; defaultUrl: string }) {
  const [, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const [url, setUrl] = useState(original?.url ?? defaultUrl);
  const mappings = useFormFields(url, tabId, defaultUrl, original?.formFields, !original);
  const icon = useLoginIcon(url, !original, defaultUrl);
  const [linkedSites, setLinkedSites] = useState(original?.linkedSites ?? []);
  const currentSite = original && defaultUrl && !linkedSites.includes(defaultUrl) &&
    mappingOrigin(url.trim()) !== defaultUrl ? defaultUrl : null;
  const [username, setUsername] = useState(original?.username ?? "");
  const [password, setPassword] = useState(() => original?.password ?? generatePassword(16, Object.values(groups)));
  const [description, setDescription] = useState(original?.description ?? "");
  const [length, setLength] = useState(16);
  const [symbols, setSymbols] = useState(groups.Symbols);
  const [enabled, setEnabled] = useState(Object.keys(groups));
  const [advanced, setAdvanced] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [flow, transition] = useWorkflow(editorMachine);
  const saving = flow.matches("preparing") || flow.matches("saving") || flow.matches("saved");
  const [error, setError] = useState("");
  const otp = useOtpEditor(original?.otp);
  const passkeys = original?.passkeys?.filter(key => !removed.includes(key.id));
  const siteMatch = vaultMatch({ url: url.trim(), hasPassword: !!password, passkeys, linkedSites }, currentSite);
  // Some browser exports contain password-only accounts.
  const usernameOptional = original?.username === "";
  const valid = mappings.valid && url.trim() && (username.trim() || (usernameOptional && !username)) && otp.valid && !!(password || otp.value || passkeys?.length);
  const sets = Object.entries({ ...groups, Symbols: symbols })
    .filter(([name]) => enabled.includes(name)).map(([, set]) => set);
  const canGenerate = sets.length > 0 && sets.every(Boolean);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!transition({ type: "SAVE", valid: !icon.busy && !!valid })) return;
    const form = event.currentTarget;
    setError("");
    const data = { url: url.trim(), username, password, description, otp: otp.value, passkeys, formFields: mappings.fields,
      linkedSites: linkedSites.filter(site => site !== credentialOrigin(url.trim())) };
    try {
      const session = sessionId();
      const change = await icon.prepare();
      if (!form.isConnected || sessionId() !== session || sessionExpired()) throw new Error();
      if (!transition({ type: "PREPARED" })) return;
      await withCurrentLogins((_, append) => append(original
        ? updatePasswordCred(original, data) : createNewPasswordCred(data), original, change));
    } catch {
      transition({ type: "FAILED" });
      setError("Could not save. Check for newer changes or storage errors.");
      return;
    }
    transition({ type: "SAVED" });
    try {
      await setView("Current Page");
    }
    catch { setError("Saved. Open Vault to return to your logins."); }
  }

  return <form onSubmit={save} autoComplete="off">
    <fieldset className="page min-w-0" disabled={saving}>
    <h1>{original ? "Edit login" : "New login"}</h1>
    <label className="field">Website
      <Input id="URL" placeholder="https://example.com" spellCheck={false} value={url}
        required onChange={event => setUrl(event.target.value)} />
      {url && password && <span className="hint font-normal">Fill includes HTTPS subdomains of this website. A nonstandard port requires an exact match.</span>}
      {!!passkeys?.length && <span className="hint font-normal">Editing the website leaves each passkey tied to its registered domain.</span>}
    </label>
    {currentSite && <div key={currentSite} className="space-y-1 text-sm">
      <p className="hint">Current site · <bdi className="break-all">{currentSite}</bdi></p>
      {(password || !!passkeys?.length) && (siteMatch.canAdd ?
        <button type="button" className="text-action block py-1" onClick={() => setLinkedSites(list => [...list, currentSite])}>
          Add this site
        </button> : siteMatch.rank !== "none" ? <p className="hint">This login already matches the current site.</p> :
        <p className="hint">This site is outside the passkey’s domain. Register a separate passkey here.</p>)}
      <button type="button" className="text-action block py-1" onClick={() => setUrl(currentSite)}>
        Replace website with this site
      </button>
    </div>}
    {linkedSites.length > 0 && <section className="surface space-y-1">
      <h2>Additional websites</h2>
      <p className="hint">Each added address matches only its exact host and port. Choose Update credential to save changes.</p>
      {linkedSites.map(site => <div key={site} className="row">
        <bdi dir="ltr" className="break-all">{site}</bdi>
        <button type="button" aria-label={"Remove " + site} className="text-action shrink-0 py-2"
          onClick={() => setLinkedSites(list => list.filter(url => url !== site))}>Remove</button>
      </div>)}
    </section>}
    {icon.editor}
    <label className="field">Username
      <Input id="username" placeholder="Email or username" spellCheck={false} value={username}
        required={!usernameOptional} onChange={event => setUsername(event.target.value)} />
    </label>
    <div className="space-y-2">
      <div className="row">
        <label className="font-medium" htmlFor="password-input">Password</label>
        <button className="text-action flex items-center gap-1.5" type="button" disabled={!canGenerate}
          onClick={() => setPassword(generatePassword(length, sets))}><RefreshCw size={13} />Generate</button>
      </div>
      <SecretInput id="password-input" label="Password" externalLabel autoComplete="new-password"
        value={password} placeholder="Enter a password" onChange={event => setPassword(event.target.value)}>
        <CopyButton value={password} label="Copy password" />
      </SecretInput>
      <button type="button" className="flex items-center gap-2 hint hover:text-foreground" aria-expanded={advanced}
        onClick={() => setAdvanced(!advanced)}><SlidersHorizontal size={14} />Generator options · {length} characters</button>
      {advanced && <section className="surface space-y-3">
        <label className="row">Length
          <input className="flex-1" type="range" min={4} max={128} value={length} onChange={e => setLength(+e.target.value)} />
          <output>{length}</output>
        </label>
        <div className="grid grid-cols-2 gap-2">
          {Object.keys(groups).map(name => <label key={name} className="flex gap-2 items-center text-[13px]">
            <input type="checkbox" checked={enabled.includes(name)} onChange={e => setEnabled(e.target.checked
              ? [...enabled, name] : enabled.filter(x => x !== name))} />{name}
          </label>)}
        </div>
        {enabled.includes("Symbols") && <Input aria-label="Allowed symbols" value={symbols}
          maxLength={100} onChange={event => setSymbols(event.target.value)} />}
        <p className="hint">{canGenerate ? "Select Generate to replace the current password." : "Choose at least one nonempty character set."}</p>
      </section>}
    </div>
    {mappings.editor}
    {otp.field}
    {!!original?.passkeys?.length && <section className="surface space-y-2">
      <h2 className="flex items-center gap-2"><Fingerprint size={16} />Passkeys</h2>
      {original.passkeys.map(key => {
        const hidden = removed.includes(key.id);
        return <div key={key.id} className="row">
          <span className={hidden ? "line-through" : ""}>{key.rpId} · <bdi>{key.username}</bdi></span>
          <button type="button" className="text-action shrink-0" onClick={() => setRemoved(hidden
            ? removed.filter(id => id !== key.id) : [...removed, key.id])}>{hidden ? "Undo" : "Remove"}</button>
        </div>;
      })}
      <p className="hint">Removing a passkey here leaves it registered on the site. Keep another way to sign in.</p>
    </section>}
    <label className="field">Notes
      <Textarea className="bg-card min-h-16 rounded-lg" placeholder="Optional notes" rows={2} value={description}
        onChange={event => setDescription(event.target.value)} />
    </label>
    {!password && !otp.value && !passkeys?.length && <p className="hint">Add a password or authenticator to save this login.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="flex gap-2">
      <Button type="button" variant="outline" onClick={() => setView("Current Page")}>Cancel</Button>
      <Button className="flex-1" disabled={!flow.can({ type: "SAVE", valid: !!valid && !icon.busy })} type="submit">
        {saving ? "Saving…" : original ? "Update credential" : "Add credential"}
      </Button>
    </div>
    </fieldset>
  </form>;
}

export function AddCred() {
  const [tab, origin] = useCurrentTab();
  return tab ? <LoginForm tabId={tab.id} defaultUrl={origin ?? ""} /> : <p className="page">Loading site…</p>;
}

export function EditCred() {
  const [tab, origin] = useCurrentTab();
  const [cred, , loaded, error] = useBrowserStore<PasswordAdditionCred>(CRED_TO_BE_EDITED, basePasswordCred);
  if (error || (loaded && cred.id === -1)) return <p role="alert" className="page">Open this login again from Vault.</p>;
  return loaded ? <LoginForm tabId={tab?.id} key={cred.id} original={cred} defaultUrl={origin ?? ""} /> : <p className="page">Loading login…</p>;
}
