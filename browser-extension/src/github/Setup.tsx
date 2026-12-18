import { githubSetupMachine } from "../machines/recovery.machine";
import { useWorkflow } from "../hooks/useWorkflow";
import { SensitiveExport } from "../components/SensitiveExport";
import { GitHubLink } from "./GitHubLink";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Download, Github, LockKeyhole } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useCryptoKeyManager } from "../hooks/useCryptoKey";
import { createVaultBackup, openVaultKeys, type VaultBackup } from "../sync/vaultKeys";
import { download } from "../utils/utility";
import { failure, github, GitHubError, sameRepository, validName, type Repository } from "./api";
import { Connect } from "./Connect";
import { install } from "./storage";

function formatRepoName(value: string) {
  return value.trimStart().replace(/-?\s+/g, "-");
}

export function GitHubSetup({ moving, cancel }: { moving: boolean; cancel: () => void }) {
  const [stored] = useCryptoKeyManager();
  const [flow, transition] = useWorkflow(githubSetupMachine, { input: { moving } });
  const { mode, provision } = flow.context;
  const step = flow.matches("repository") ? "repository" : provision ? "provision" : "connect";
  const busy = flow.matches("reading") || flow.matches("inspecting") || flow.matches("installing") || flow.matches("installed");
  const [created, setCreated] = useState<Repository>();
  const [repoName, setRepoName] = useState("keyvault");
  const [account, setAccount] = useState<{owner: string; token: string}>();
  const [repo, setRepo] = useState<Repository>();
  const [candidate, setCandidate] = useState<VaultBackup>();
  const [receipt, setReceipt] = useState<File>();
  const [unverified, setUnverified] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const active = () => mounted.current;
  const backup = moving ? stored : candidate;
  function saveBackup() {
    if (backup) { download(backup, "keyvault_backup.json"); transition({ type: "DOWNLOADED" }); }
  }
  const creating = mode === "create" || moving;
  const nameValid = validName(repoName);
  const nameField = <div className="space-y-1">
    <label className="field">Repository name
      <Input value={repoName} disabled={busy || !!created} autoComplete="off" maxLength={100} spellCheck={false}
        aria-describedby="repo-name-hint" aria-invalid={!nameValid}
        onChange={event => {
          const input = event.currentTarget;
          const raw = input.value;
          // A typed space starts the next word. Ignore padding around a pasted name.
          const typedSpace = event.nativeEvent instanceof InputEvent && event.nativeEvent.data === " ";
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
    <p id="repo-name-hint" className="hint">{nameValid ? "Spaces become hyphens." :
      "Enter the name only, using letters, numbers, dots, underscores or hyphens."}</p>
  </div>;
  function reset(type: "NEW" | "RESTORE") {
    if (!transition({ type })) return;
    setCreated(undefined); setAccount(undefined);
    setRepo(undefined); setCandidate(undefined); setReceipt(undefined); setUnverified(false); setError("");
  }
  function back() {
    if (!transition({ type: "BACK" })) {
      if (!busy) cancel();
      return;
    }
    setError("");
    if (repo) {
      setRepo(undefined); setCandidate(undefined); setReceipt(undefined); setUnverified(false);
    } else if (account) setAccount(undefined);
    else setCreated(undefined);
  }
  async function run(type: "READ" | "INSPECT" | "INSTALL", task: () => Promise<void>) {
    if (!transition({ type })) return;
    setError("");
    try {
      await task();
      if (type === "READ") transition({ type: "VALIDATED" });
      if (type === "INSTALL") transition({ type: "INSTALLED" });
    } catch (error) {
      transition({ type: "FAILED" });
      setError(failure(error));
    }
  }
  async function selectRepository() {
    if (!account) return;
    const api = github(account.token, active);
    if (provision) {
      const made = await api.create(account.owner, repoName);
      setAccount(undefined);
      setCreated(made);
      setRepoName(made.name);
      transition({ type: "CREATED" });
      return;
    }
    const target = await api.inspect(account.owner, repoName);
    if (created) sameRepository(created, target);
    if (mode === "create") setCandidate(await createVaultBackup());
    setReceipt(undefined); setUnverified(false); setRepo(target); transition({ type: "REPOSITORY" });
  }
  async function fileSelected(file: File) {
    setCandidate(undefined);
    try {
      if (file.size > 16384) throw new Error();
      const parsed = JSON.parse(await file.text());
      await openVaultKeys(parsed, active);
      setCandidate(parsed);
    } catch { throw new GitHubError("Choose your original Keyvault backup or legacy encryption key JSON file."); }
  }
  const title = moving ? "Move to GitHub" : mode === "create" ? "Create a vault" : "Restore your vault";
  return <main className="page mx-auto max-w-md">
    <button className="flex gap-1 items-center text-action w-fit" disabled={busy}
      onClick={back}><ArrowLeft size={15} />Back</button>
    <div className="space-y-2">
      <div className="row"><h1>{title}</h1><Github className="text-violet-300" size={23}/></div>
      <p className="hint">{moving
        ? "Copy the vault on this browser to GitHub. This profile will stop using the wallet and blockchain. Existing remote copies stay in place. Local wallet contacts won’t transfer. Save their public keys before switching."
        : "Store encrypted logins, authenticator keys and passkeys in a private GitHub repository. No wallet required."}</p>
    </div>
    {!moving && !account && !repo && !created && <div className="segments" role="group" aria-label="GitHub vault">
      <button aria-pressed={creating} disabled={busy} onClick={() => reset("NEW")}>New vault</button>
      <button aria-pressed={!creating} disabled={busy} onClick={() => reset("RESTORE")}>Restore</button>
    </div>}
    {step === "repository" && <section className="surface space-y-3">
      <h2>1. Prepare a private repository</h2>
      <p className="hint">GitHub can only limit a token to a repo that already exists. Create one first or enter the name of a private repo you own.</p>
      {nameField}
      {nameValid && <>
        <p className="hint">On GitHub, confirm your personal account and <strong>Private</strong> visibility. Turn on <strong>Add README</strong>, click <strong>Create repository</strong> and return here.</p>
        <GitHubLink page="repository" name={repoName} />
        <details className="hint space-y-2">
          <summary className="text-action">Create with the GitHub CLI on Linux</summary>
          <p>With gh signed in, run <code>bun run keyvault</code> from the Keyvault repository. Choose <strong>Create a private GitHub repository</strong> and enter <strong className="break-all">{repoName}</strong>. Check the owner before confirming.</p>
          <p>Return here to continue with a token limited to the new repository.</p>
        </details>
      </>}
      <Button variant="outline" className="w-full" disabled={!nameValid} onClick={() => transition({ type: "TOKEN" })}>
        My private repo is ready <ArrowRight size={15}/>
      </Button>
      <details className="hint space-y-2">
        <summary className="text-action">Advanced · Create via API</summary>
        <p>Only use this option if you already have a short-lived token for repository creation. The new repo can’t be selected until it exists.</p>
        <Button variant="outline" className="w-full" disabled={!nameValid} onClick={() => transition({ type: "PROVISION" })}>Use a creation token</Button>
      </details>
    </section>}
    {step !== "repository" && !repo && <section className="surface space-y-3">
      {created && <p role="status" className="text-emerald-300">Created {created.owner}/{created.name}. Revoke the setup token and connect with a new repository token.</p>}
      <h2>{provision ? "Create a private repository" : account ? "Confirm repository" : creating ? "2. Give access to one repo" : "Connect your vault repository"}</h2>
      {!creating && !account && <p className="hint">Use the GitHub account that owns your vault and have your private backup file ready.</p>}
      {!account ? <Connect key={mode + step} setup={provision} name={creating ? repoName : undefined} onConnect={value => { if (transition({ type: "CONNECTED" })) setAccount(value); }} /> : <>
        <p className="flex items-center gap-1 text-emerald-300"><Check size={16}/>Connected as {account.owner}</p>
        {nameField}
        {!creating && <label className="flex gap-2 items-start hint"><input type="checkbox" className="mt-1" checked={mode === "legacy"}
          onChange={e => transition({ type: "LEGACY", enabled: e.target.checked })} />Import an older backup with numbered .enc files</label>}
        <Button className="w-full" disabled={busy || !nameValid} onClick={() => run("INSPECT", selectRepository)}>
          <LockKeyhole size={15}/>{busy ? "Working…" : provision ? "Create private repository" : "Check repository"}
        </Button>
      </>}
    </section>}
    {repo && account && <section className="surface space-y-3">
      <p className="flex items-center gap-2 text-emerald-300"><LockKeyhole size={16}/>{repo.owner}/{repo.name}</p>
      {creating ? <>
        <h2>Save your private vault key</h2>
        <p className="hint">Keep this file somewhere safe, outside GitHub. You’ll need it to restore on another device. Anyone with the file and the repository can read your vault.</p>
        {moving ? <SensitiveExport disabled={!backup || busy} download={saveBackup} /> :
          <Button variant="secondary" className="w-full" disabled={!backup || busy} onClick={saveBackup}>
            <Download size={16}/>Download vault backup
          </Button>}
      </> : <>
        <h2>Choose your vault backup</h2>
        <p className="hint">Use the key file from the original browser. Keyvault verifies and decrypts the vault on this device. Keep a separate trusted copy to check that GitHub has the latest edits.</p>
        <Input type="file" aria-label="Vault backup" accept=".json,application/json" disabled={busy}
          onChange={e => { const file = e.target.files?.[0]; if (file) void run("READ", () => fileSelected(file)); }} />
        {mode === "restore" && <>
          <label className="field">Checkpoint receipt (optional)
            <Input type="file" accept=".json,application/json" disabled={busy}
              onChange={event => { transition({ type: "CHECKPOINT", enabled: !!event.target.files?.[0] }); setReceipt(event.target.files?.[0]); setUnverified(false); setError(""); }} />
          </label>
          {receipt ? <p className="hint">Keyvault will check history through the saved revision before restoring. Later edits still need a separate check.</p> :
            <label className="flex gap-2 items-start hint text-amber-200">
              <input type="checkbox" className="mt-1 shrink-0" disabled={busy} checked={unverified}
                onChange={e => { transition({ type: "CHECKPOINT", enabled: e.target.checked }); setUnverified(e.target.checked); }} />
              Restore without a checkpoint. A signed vault can be out of date. I’ll compare my latest edits with a trusted copy.
            </label>}
        </>}
        {mode === "legacy" && <p className="hint">Import the numbered files and create a signed index. The old files stay in place. A missing final file in a legacy backup cannot be detected.</p>}
      </>}
      <p className="hint">{mode === "restore" ? "Restore verifies your encrypted history. The first sync automatically upgrades older GitHub vaults. All browsers will need Keyvault 0.6.1 or later." : "Keyvault will add keyvault.json and numbered encrypted batches under keyvault-entries/."} Changes sync while the panel is open and unlocked. GitHub sees update times and sizes.</p>
      <Button className="w-full" disabled={!backup || !flow.can({ type: "INSTALL" })}
        onClick={() => backup && run("INSTALL", async () => {
          if (receipt && receipt.size > 16384) throw new GitHubError("Choose a Keyvault checkpoint file.");
          await install(mode, repo, account.token, backup, active, await receipt?.text());
        })}>
        {busy ? "Verifying vault…" : moving ? "Switch to GitHub" : creating ? "Create GitHub vault" :
          mode === "legacy" ? "Import and start sync" : "Restore from GitHub"}
      </Button>
    </section>}
    {error && <p role="alert">{error}</p>}
    <Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
  </main>;
}
