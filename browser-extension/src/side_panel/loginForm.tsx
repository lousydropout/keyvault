import { Eye, EyeOff, Fingerprint, RefreshCw, SlidersHorizontal } from "lucide-react";
import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "@/components/CopyButton";
import { View } from "@/components/header";
import { CRED_TO_BE_EDITED, VIEW } from "@/constants/hookVariables";
import { useBrowserStore } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { credentialOrigin } from "@/utils/credentialOrigin";
import { basePasswordCred, createNewPasswordCred, updatePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { useOtpEditor } from "./otp";
import { generatePassword } from "@/utils/generatePassword";

const groups = { Lowercase: "abcdefghijklmnopqrstuvwxyz", Uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  Numbers: "0123456789", Symbols: "!@#$%^&*()-+_?" };

function LoginForm({ original, defaultUrl }: { original?: PasswordAdditionCred; defaultUrl: string }) {
  const [, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const [url, setUrl] = useState(original?.url ?? defaultUrl);
  const [username, setUsername] = useState(original?.username ?? "");
  const [password, setPassword] = useState(() => original?.password ?? generatePassword(16, Object.values(groups)));
  const [description, setDescription] = useState(original?.description ?? "");
  const [visible, setVisible] = useState(false);
  const [length, setLength] = useState(16);
  const [symbols, setSymbols] = useState(groups.Symbols);
  const [enabled, setEnabled] = useState(Object.keys(groups));
  const [advanced, setAdvanced] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const otp = useOtpEditor(original?.otp);
  const passkeys = original?.passkeys?.filter(key => !removed.includes(key.id));
  const valid = url.trim() && username.trim() && otp.valid && !!(password || otp.value || passkeys?.length);
  const sets = Object.entries({ ...groups, Symbols: symbols })
    .filter(([name]) => enabled.includes(name)).map(([, set]) => set);
  const canGenerate = sets.length > 0 && sets.every(Boolean);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !valid) return;
    setSaving(true);
    setError("");
    const data = { url: url.trim(), username, password, description, otp: otp.value, passkeys };
    try {
      await withCurrentLogins((_, append) => append(original
        ? updatePasswordCred(original, data) : createNewPasswordCred(data), original));
    } catch {
      setSaving(false);
      setError("Could not save. Check for newer changes or storage errors.");
      return;
    }
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await setView(credentialOrigin(tab?.url) === credentialOrigin(data.url) ? "Current Page" : "All Credentials");
    }
    catch { setError("Saved. Open Vault to return to your logins."); }
  }

  return <form onSubmit={save} className="page" autoComplete="off">
    <h1>{original ? "Edit login" : "New login"}</h1>
    <label className="field">Website
      <Input id="URL" placeholder="https://example.com" spellCheck={false} value={url}
        required onChange={event => setUrl(event.target.value)} />
      {url && !credentialOrigin(url) && <span className="hint font-normal">Use the full HTTPS address to enable filling on this site.</span>}
    </label>
    <label className="field">Username
      <Input id="username" placeholder="Email or username" spellCheck={false} value={username}
        required onChange={event => setUsername(event.target.value)} />
    </label>
    <div className="space-y-2">
      <div className="row">
        <label className="font-medium" htmlFor="password-input">Password</label>
        <button className="text-action flex items-center gap-1.5" type="button" disabled={!canGenerate}
          onClick={() => setPassword(generatePassword(length, sets))}><RefreshCw size={13} />Generate</button>
      </div>
      <div className="relative">
        <Input id="password-input" autoComplete="new-password" spellCheck={false} className="pr-[76px]"
          value={password} type={visible ? "text" : "password"} placeholder="Enter a password"
          onChange={event => setPassword(event.target.value)} />
        <div className="absolute flex right-1 top-1">
          <button type="button" className="icon-button" aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          <CopyButton value={password} label="Copy password" />
        </div>
      </div>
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
      <Button className="flex-1" disabled={saving || !valid} type="submit">
        {saving ? "Saving…" : original ? "Update credential" : "Add credential"}
      </Button>
    </div>
  </form>;
}

export function AddCred() {
  const [tab, origin] = useCurrentTab();
  return tab ? <LoginForm defaultUrl={origin ?? ""} /> : <p className="page">Loading site…</p>;
}

export function EditCred() {
  const [cred, , loaded, error] = useBrowserStore<PasswordAdditionCred>(CRED_TO_BE_EDITED, basePasswordCred);
  if (error || (loaded && cred.id === -1)) return <p role="alert" className="page">Open this login again from Vault.</p>;
  return loaded ? <LoginForm key={cred.id} original={cred} defaultUrl="" /> : <p className="page">Loading login…</p>;
}
