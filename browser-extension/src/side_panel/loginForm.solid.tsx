/** @jsxImportSource @solidjs/web */
import { startPage } from "@/components/panelFocus";
import { createSignal, createMemo, onCleanup, untrack } from "solid-js";
import { createActor } from "xstate";
import { createWorkflow } from "@/components/solidActor";
import { mountSolid } from "@/components/mountSolid";
import { Button, SecretInput, Icon, CopyButton, inputClass } from "@/components/controls.solid";
import { editorMachine } from "../machines/credentials.machine";
import { createFormFields } from "./FormFields.solid";
import { createLoginIcon } from "./loginIcon.solid";
import type { IconOptions } from "@/side_panel/iconAccess";
import { sessionId, sessionExpired } from "@/utils/localVault";
import { credentialOrigin, mappingOrigin, vaultMatch } from "@/utils/credentialOrigin";
import { createNewPasswordCred, updatePasswordCred, type PasswordAdditionCred } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { createOtpEditor } from "./otp.solid";
import { generatePassword } from "@/utils/generatePassword";

const groups = { Lowercase: "abcdefghijklmnopqrstuvwxyz", Uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  Numbers: "0123456789", Symbols: "!@#$%^&*()-+_?" };

export type EditorProps = {
  tabId?: number;
  original?: PasswordAdditionCred;
  defaultUrl: string;
  icons?: IconOptions;
  close: () => Promise<void>;
};

export function LoginForm(props: EditorProps) {
  // Keep the exact revision that supplied this draft for the optimistic write.
  let original = untrack(() => props.original);
  const [url, setUrl] = createSignal(original?.url ?? untrack(() => props.defaultUrl));
  // A dashboard update replaces the props object. Only reset the picker and
  // preview when the actual tab, page origin or mapped site changes.
  const tabId = createMemo(() => props.tabId);
  const currentOrigin = createMemo(() => props.defaultUrl);
  const mappings = createFormFields(url, tabId, currentOrigin, original?.formFields, !original);
  const icon = createLoginIcon(url, !original, currentOrigin, () => props.icons);
  const [linkedSites, setLinkedSites] = createSignal(original?.linkedSites ?? []);
  const currentSite = () => original && props.defaultUrl && !linkedSites().includes(props.defaultUrl) &&
    mappingOrigin(url().trim()) !== props.defaultUrl ? props.defaultUrl : null;
  const [username, setUsername] = createSignal(original?.username ?? "");
  const [password, setPassword] = createSignal(original?.password ?? generatePassword(16, Object.values(groups)));
  const [description, setDescription] = createSignal(original?.description ?? "");
  // Native form handlers can outlive the detached editor. Release both the
  // saved revision and draft values without mutating the stored login.
  onCleanup(() => {
    original = undefined;
    queueMicrotask(() => {
      setUrl("");
      setUsername("");
      setPassword("");
      setDescription("");
      setLinkedSites([]);
    });
  });
  const [length, setLength] = createSignal(16);
  const [symbols, setSymbols] = createSignal(groups.Symbols);
  const [enabled, setEnabled] = createSignal(Object.keys(groups));
  const [advanced, setAdvanced] = createSignal(false);
  const [removed, setRemoved] = createSignal<string[]>([]);
  const { state: flow, transition } = createWorkflow(createActor(editorMachine));
  const saving = () => flow().matches("preparing") || flow().matches("saving") || flow().matches("saved");
  const [error, setError] = createSignal("");
  const otp = createOtpEditor(original?.otp);
  const passkeys = createMemo(() => original?.passkeys?.filter(key => !removed().includes(key.id)));
  const siteMatch = createMemo(() => vaultMatch({ url: url().trim(), hasPassword: !!password(), passkeys: passkeys(), linkedSites: linkedSites() }, currentSite()));
  // Some browser exports contain password-only accounts.
  const usernameOptional = original?.username === "";
  const valid = () => !icon.busy() && mappings.valid && !!url().trim() && (!!username().trim() || (usernameOptional && !username())) &&
    otp.valid && !!(password() || otp.value || passkeys()?.length);
  const sets = createMemo(() => Object.entries({ ...groups, Symbols: symbols() })
    .filter(([name]) => enabled().includes(name)).map(([, set]) => set));
  const canGenerate = () => sets().length > 0 && sets().every(Boolean);

  async function save(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (!transition({ type: "SAVE", valid: valid() })) return;
    const form = event.currentTarget;
    const base = original;
    setError("");
    const data = { url: url().trim(), username: username(), password: password(), description: description(), otp: otp.value, passkeys: passkeys(), formFields: mappings.fields,
      linkedSites: linkedSites().filter(site => site !== credentialOrigin(url().trim())) };
    try {
      const session = sessionId();
      const change = await icon.prepare();
      if (!form.isConnected || sessionId() !== session || sessionExpired()) throw new Error();
      if (!transition({ type: "PREPARED" })) return;
      await withCurrentLogins((_, append) => append(base
        ? updatePasswordCred(base, data) : createNewPasswordCred(data), base, change), () => form.isConnected);
    } catch {
      transition({ type: "FAILED" });
      setError("Could not save. Check for newer changes or storage errors.");
      return;
    }
    transition({ type: "SAVED" });
    try {
      await props.close();
    }
    catch { setError("Saved. Open Vault to return to your logins."); }
  }

  return <form onSubmit={save} autocomplete="off">
    <fieldset class="page min-w-0" disabled={saving()}>
    <h1 ref={startPage} tabindex={-1}>{original ? "Edit login" : "New login"}</h1>
    <label class="field">Website
      <input class={inputClass} id="URL" placeholder="https://example.com" spellcheck={false} value={url()}
        required onInput={event => setUrl(event.currentTarget.value)} />
      {url() && password() && <span class="hint font-normal">Fill includes HTTPS subdomains of this website. A nonstandard port requires an exact match.</span>}
      {!!passkeys()?.length && <span class="hint font-normal">Editing the website leaves each passkey tied to its registered domain.</span>}
    </label>
    {currentSite() && <div class="space-y-1 text-sm">
      <p class="hint">Current site · <bdi class="break-all">{currentSite()}</bdi></p>
      {(password() || !!passkeys()?.length) && (siteMatch().canAdd ?
        <button type="button" class="text-action block py-1" onClick={() => setLinkedSites(list => [...list, currentSite()!])}>
          Add this site
        </button> : siteMatch().rank !== "none" ? <p class="hint">This login already matches the current site.</p> :
        <p class="hint">This site is outside the passkey’s domain. Register a separate passkey here.</p>)}
      <button type="button" class="text-action block py-1" onClick={() => setUrl(currentSite()!)}>
        Replace website with this site
      </button>
    </div>}
    {linkedSites().length > 0 && <section class="surface space-y-1">
      <h2>Additional websites</h2>
      <p class="hint">Each added address matches only its exact host and port. Choose Update credential to save changes.</p>
      {linkedSites().map(site => <div class="row">
        <bdi dir="ltr" class="break-all">{site}</bdi>
        <button type="button" aria-label={"Remove " + site} class="text-action shrink-0 py-2"
          onClick={() => setLinkedSites(list => list.filter(address => address !== site))}>Remove</button>
      </div>)}
    </section>}
    {icon.editor()}
    <label class="field">Username
      <input class={inputClass} id="username" placeholder="Email or username" spellcheck={false} value={username()}
        required={!usernameOptional} onInput={event => setUsername(event.currentTarget.value)} />
    </label>
    <div class="space-y-2">
      <div class="row">
        <label class="font-medium" for="password-input">Password</label>
        <button class="text-action flex items-center gap-1.5" type="button" disabled={!canGenerate()}
          onClick={() => setPassword(generatePassword(length(), sets()))}><Icon name="refresh" size={13} />Generate</button>
      </div>
      <SecretInput id="password-input" label="Password" externalLabel autoComplete="new-password"
        value={password()} placeholder="Enter a password" onInput={event => setPassword(event.currentTarget.value)}>
        <CopyButton value={password()} label="Copy password" />
      </SecretInput>
      <button type="button" class="flex items-center gap-2 hint hover:text-foreground" aria-expanded={advanced() ? "true" : "false"}
        onClick={() => setAdvanced(!advanced())}><Icon name="sliders" size={14} />Generator options · {length()} characters</button>
      {advanced() && <section class="surface space-y-3">
        <label class="row">Length
          <input class="flex-1 h-6" type="range" min={4} max={128} value={length()} onInput={e => setLength(+e.currentTarget.value)} />
          <output>{length()}</output>
        </label>
        <div class="grid grid-cols-2 gap-2 max-[280px]:grid-cols-1">
          {Object.keys(groups).map(name => <label class="flex gap-2 items-center text-[13px]">
            <input type="checkbox" checked={enabled().includes(name)} onChange={e => setEnabled(e.currentTarget.checked
              ? [...enabled(), name] : enabled().filter(x => x !== name))} />{name}
          </label>)}
        </div>
        {enabled().includes("Symbols") && <input class={inputClass} aria-label="Allowed symbols" value={symbols()}
          maxlength={100} onInput={event => setSymbols(event.currentTarget.value)} />}
        <p class="hint">{canGenerate() ? "Select Generate to replace the current password." : "Choose at least one nonempty character set."}</p>
      </section>}
    </div>
    {mappings.editor}
    {otp.field}
    {!!original?.passkeys?.length && <section class="surface space-y-2">
      <h2 class="flex items-center gap-2"><Icon name="fingerprint" size={16} />Passkeys</h2>
      {original.passkeys.map(key => {
        const hidden = () => removed().includes(key.id);
        return <div class="row">
          <span class={hidden() ? "line-through" : ""}>{key.rpId} · <bdi>{key.username}</bdi></span>
          <button type="button" class="text-action shrink-0" onClick={() => setRemoved(hidden()
            ? removed().filter(id => id !== key.id) : [...removed(), key.id])}>{hidden() ? "Undo" : "Remove"}</button>
        </div>;
      })}
      <p class="hint">Removing a passkey here leaves it registered on the site. Keep another way to sign in.</p>
    </section>}
    <label class="field">Notes
      <textarea class={inputClass + " h-auto min-h-16"} placeholder="Optional notes" rows={2} value={description()}
        onInput={event => setDescription(event.currentTarget.value)} />
    </label>
    {!password() && !otp.value && !passkeys()?.length && <p class="hint">Add a password or authenticator to save this login.</p>}
    {error() && <p role="alert">{error()}</p>}
    <div class="flex gap-2">
      <Button type="button" variant="outline" onClick={() => props.close()}>Cancel</Button>
      <Button class="flex-1" disabled={!flow().can({ type: "SAVE", valid: valid() })} type="submit">
        {saving() ? "Saving…" : original ? "Update credential" : "Add credential"}
      </Button>
    </div>
    </fieldset>
  </form>;
}

export const mountLoginForm = mountSolid<EditorProps>(props => <LoginForm {...props()} />);
