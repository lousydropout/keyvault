/** @jsxImportSource @solidjs/web */
import { createSignal, Show, untrack } from "solid-js";
import { createActor } from "xstate";
import { githubSetupMachine } from "../machines/recovery.machine";
import { createWorkflow } from "../components/solidActor";
import { mountSolid } from "../components/mountSolid";
import { SensitiveExport } from "../components/SensitiveExport.solid";
import { GitHubLink } from "./GitHubLink.solid";
import { Button, Icon, inputClass } from "../components/controls.solid";
import { createSessionGuard } from "../components/solidStore";
import { createSetupBackup, readBackup, readCheckpoint, type SetupProps } from "../storage/setupSession";
import { createVaultBackup, type VaultBackup } from "../sync/vaultKeys";
import { download } from "../utils/utility";
import { failure, github, GitHubError, sameRepository, validName, type Repository } from "./api";
import { Connect, type Account } from "./Connect.solid";
import { install } from "./storage";

function formatRepoName(value: string) {
  return value.trimStart().replace(/-?\s+/g, "-");
}

export function GitHubSetup(props: SetupProps) {
  const moving = untrack(() => props.moving);
  const { state: flow, transition } = createWorkflow(createActor(githubSetupMachine, { input: { moving } }));
  const active = createSessionGuard();
  const mode = () => flow().context.mode;
  const provision = () => flow().context.provision;
  const busy = () => flow().matches("reading") || flow().matches("inspecting") ||
    flow().matches("installing") || flow().matches("installed");
  const [created, setCreated] = createSignal<Repository>();
  const [repoName, setRepoName] = createSignal("keyvault");
  const [account, setAccount] = createSignal<Account>();
  const [repo, setRepo] = createSignal<Repository>();
  const [candidate, setCandidate] = createSignal<VaultBackup>();
  const [receipt, setReceipt] = createSignal<File>();
  const [error, setError] = createSignal("");
  const backup = createSetupBackup(moving, candidate);
  const creating = () => mode() === "create" || moving;
  const nameValid = () => validName(repoName());
  function saveBackup() {
    const key = backup();
    if (key && active()) {
      download(key, "keyvault_backup.json");
      transition({ type: "DOWNLOADED" });
    }
  }
  const nameField = () => <div class="space-y-1">
    <label class="field">Repository name
      <input class={inputClass} value={repoName()} disabled={busy() || !!created()} autocomplete="off" maxlength={100} spellcheck={false}
        aria-describedby="repo-name-hint" aria-invalid={nameValid() ? "false" : "true"}
        onInput={event => {
          const input = event.currentTarget;
          const raw = input.value;
          // A typed space starts the next word. Ignore padding around a pasted name.
          const typedSpace = event.data === " ";
          const next = formatRepoName(typedSpace ? raw : raw.trimEnd());
          if (raw !== next) {
            // Keep the insertion point when editing the middle of a name.
            const caret = formatRepoName(raw.slice(0, input.selectionStart ?? raw.length)).length;
            input.value = next;
            input.setSelectionRange(caret, caret);
          }
          setRepoName(next);
        }} />
    </label>
    <p id="repo-name-hint" class="hint">{nameValid() ? "Spaces become hyphens." :
      "Enter the name only, using letters, numbers, dots, underscores or hyphens."}</p>
  </div>;
  function clearKey() {
    setRepo(undefined);
    setCandidate(undefined);
    setReceipt(undefined);
  }
  function reset(type: "NEW" | "RESTORE") {
    if (!transition({ type })) return;
    setCreated(undefined);
    setAccount(undefined);
    clearKey();
    setError("");
  }
  function back() {
    if (!transition({ type: "BACK" })) {
      if (!busy()) props.cancel();
      return;
    }
    setError("");
    if (repo()) clearKey();
    else if (account()) setAccount(undefined);
    else setCreated(undefined);
  }
  async function run(type: "READ" | "INSPECT" | "INSTALL", task: () => Promise<void>) {
    if (!active() || !transition({ type })) return;
    setError("");
    try {
      await task();
      if (!active()) return;
      if (type === "READ") transition({ type: "VALIDATED" });
      if (type === "INSTALL") transition({ type: "INSTALLED" });
    } catch (error) {
      if (active() && transition({ type: "FAILED" })) setError(failure(error));
    }
  }
  async function selectRepository() {
    const user = account()!;
    const api = github(user.token, active);
    if (provision()) {
      const made = await api.create(user.owner, repoName());
      if (!active() || !transition({ type: "CREATED" })) return;
      setAccount(undefined);
      setCreated(made);
      setRepoName(made.name);
      return;
    }
    const target = await api.inspect(user.owner, repoName());
    if (!active()) return;
    const expected = created();
    if (expected) sameRepository(expected, target);
    const key = mode() === "create" ? await createVaultBackup() : undefined;
    if (!active() || !transition({ type: "REPOSITORY" })) return;
    setCandidate(key);
    setReceipt(undefined);
    setRepo(target);
  }
  async function fileSelected(file?: File) {
    setCandidate(undefined);
    try {
      if (!file) throw new Error();
      const parsed = await readBackup(file, active);
      if (active()) setCandidate(parsed);
    } catch { throw new GitHubError("Choose your original Keyvault backup or legacy encryption key JSON file."); }
  }
  async function finish() {
    const key = backup()!;
    const target = repo()!;
    const token = account()!.token;
    const proof = await readCheckpoint(receipt());
    if (active() && key === backup()) await install(mode(), target, token, key, active, proof);
    else throw new GitHubError("Setup changed. Review your vault key and try again.");
  }
  const title = () => moving ? "Move to GitHub" : mode() === "create" ? "Create a vault" : "Restore your vault";
  return <main class="page mx-auto max-w-md">
    <button class="flex gap-1 items-center text-action w-fit" disabled={busy()}
      onClick={back}><Icon name="back" size={15} />Back</button>
    <div class="space-y-2">
      <div class="row"><h1>{title()}</h1><Icon name="github" class="text-violet-300" size={23}/></div>
      <p class="hint">{moving
        ? "Copy the vault on this browser to GitHub. This profile will stop using the wallet and blockchain. Existing remote copies stay in place. Local wallet contacts won’t transfer. Save their public keys before switching."
        : "Store encrypted logins, authenticator keys and passkeys in a private GitHub repository. No wallet required."}</p>
    </div>
    {!moving && !account() && !repo() && !created() && <div class="segments" role="group" aria-label="GitHub vault">
      <button aria-pressed={creating() ? "true" : "false"} disabled={busy()} onClick={() => reset("NEW")}>New vault</button>
      <button aria-pressed={creating() ? "false" : "true"} disabled={busy()} onClick={() => reset("RESTORE")}>Restore</button>
    </div>}
    {flow().matches("repository") && <section class="surface space-y-3">
      <h2>1. Prepare a private repository</h2>
      <p class="hint">GitHub can only limit a token to a repo that already exists. Create one first or enter the name of a private repo you own.</p>
      {nameField()}
      {nameValid() && <>
        <p class="hint">On GitHub, confirm your personal account and <strong>Private</strong> visibility. Turn on <strong>Add README</strong>, click <strong>Create repository</strong> and return here.</p>
        <GitHubLink page="repository" name={repoName()} />
        <details class="hint space-y-2">
          <summary class="text-action">Create with the GitHub CLI on Linux</summary>
          <p>With gh signed in, run <code>bun run keyvault</code> from the Keyvault repository. Choose <strong>Create a private GitHub repository</strong> and enter <strong class="break-all">{repoName()}</strong>. Check the owner before confirming.</p>
          <p>Return here to continue with a token limited to the new repository.</p>
        </details>
      </>}
      <Button variant="outline" class="w-full" disabled={!nameValid()} onClick={() => transition({ type: "TOKEN" })}>
        My private repo is ready <Icon name="right" size={15}/>
      </Button>
      <details class="hint space-y-2">
        <summary class="text-action">Advanced · Create via API</summary>
        <p>Only use this option if you already have a short-lived token for repository creation. The new repo can’t be selected until it exists.</p>
        <Button variant="outline" class="w-full" disabled={!nameValid()} onClick={() => transition({ type: "PROVISION" })}>Use a creation token</Button>
      </details>
    </section>}
    {!flow().matches("repository") && !repo() && <section class="surface space-y-3">
      {created() && <p role="status" class="text-emerald-300">Created {created()!.owner}/{created()!.name}. Revoke the setup token and connect with a new repository token.</p>}
      <h2>{provision() ? "Create a private repository" : account() ? "Confirm repository" : creating() ? "2. Give access to one repo" : "Connect your vault repository"}</h2>
      {!creating() && !account() && <p class="hint">Use the GitHub account that owns your vault and have your private backup file ready.</p>}
      {!account() ? <Show keyed when={provision() ? "provision" : mode()}>{step =>
        <Connect setup={step === "provision"} name={creating() ? repoName() : undefined}
          onConnect={value => { if (transition({ type: "CONNECTED" })) setAccount(value); }} />}
      </Show> : <>
        <p class="flex items-center gap-1 text-emerald-300"><Icon name="check" size={16}/>Connected as {account()!.owner}</p>
        {nameField()}
        {!creating() && <label class="flex gap-2 items-start hint"><input type="checkbox" class="mt-1" checked={mode() === "legacy"}
          onChange={e => transition({ type: "LEGACY", enabled: e.currentTarget.checked })} />Import an older backup with numbered .enc files</label>}
        <Button class="w-full" disabled={busy() || !nameValid()} onClick={() => run("INSPECT", selectRepository)}>
          <Icon name="lock" size={15}/>{busy() ? "Working…" : provision() ? "Create private repository" : "Check repository"}
        </Button>
      </>}
    </section>}
    {repo() && account() && <section class="surface space-y-3">
      <p class="flex items-center gap-2 text-emerald-300"><Icon name="lock" size={16}/>{repo()!.owner}/{repo()!.name}</p>
      {creating() ? <>
        <h2>Save your private vault key</h2>
        <p class="hint">Keep this file somewhere safe, outside GitHub. You’ll need it to restore on another device. Anyone with the file and the repository can read your vault.</p>
        {moving ? <SensitiveExport disabled={!backup() || busy()} download={saveBackup} /> :
          <Button variant="secondary" class="w-full" disabled={!backup() || busy()} onClick={saveBackup}>
            <Icon name="download" size={16}/>Download vault backup
          </Button>}
      </> : <>
        <h2>Choose your vault backup</h2>
        <p class="hint">Use the key file from the original browser. Keyvault verifies and decrypts the vault on this device. Keep a separate trusted copy to check that GitHub has the latest edits.</p>
        <input class={inputClass} type="file" aria-label="Vault backup" accept=".json,application/json" disabled={busy()}
          onChange={e => { const file = e.currentTarget.files?.[0]; void run("READ", () => fileSelected(file)); }} />
        {mode() === "restore" && <>
          <label class="field">Checkpoint receipt (optional)
            <input class={inputClass} type="file" accept=".json,application/json" disabled={busy()}
              onChange={event => { transition({ type: "CHECKPOINT", enabled: !!event.currentTarget.files?.[0] }); setReceipt(event.currentTarget.files?.[0]); setError(""); }} />
          </label>
          {receipt() ? <p class="hint">Keyvault will check history through the saved revision before restoring. Later edits still need a separate check.</p> :
            <label class="flex gap-2 items-start hint text-amber-200">
              <input type="checkbox" class="mt-1 shrink-0" disabled={busy()} checked={flow().context.checkpoint}
                onChange={e => { transition({ type: "CHECKPOINT", enabled: e.currentTarget.checked }); }} />
              Restore without a checkpoint. A signed vault can be out of date. I’ll compare my latest edits with a trusted copy.
            </label>}
        </>}
        {mode() === "legacy" && <p class="hint">Import the numbered files and create a signed index. The old files stay in place. A missing final file in a legacy backup cannot be detected.</p>}
      </>}
      <p class="hint">{mode() === "restore" ? "Restore verifies your encrypted history. The first sync automatically upgrades older GitHub vaults. All browsers will need Keyvault 0.6.1 or later." : "Keyvault will add keyvault.json and numbered encrypted batches under keyvault-entries/."} Changes sync while the panel is open and unlocked. GitHub sees update times and sizes.</p>
      <Button class="w-full" disabled={!backup() || !flow().can({ type: "INSTALL" })}
        onClick={() => run("INSTALL", finish)}>
        {busy() ? "Verifying vault…" : moving ? "Switch to GitHub" : creating() ? "Create GitHub vault" :
          mode() === "legacy" ? "Import and start sync" : "Restore from GitHub"}
      </Button>
    </section>}
    {error() && <p role="alert">{error()}</p>}
    <Button variant="ghost" disabled={busy()} onClick={props.cancel}>Cancel</Button>
  </main>;
}

export const mountGitHubSetup = mountSolid<SetupProps>(props => <GitHubSetup {...props()} />);
