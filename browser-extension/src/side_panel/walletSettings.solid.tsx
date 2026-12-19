/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Hex } from "viem";
import { mountSolid } from "@/components/mountSolid";
import { SettingsGroup, Switch } from "@/components/SettingsGroup.solid";
import { Button, CopyButton, Icon, inputClass, SecretInput } from "@/components/controls.solid";
import { createOperation } from "@/components/solidActor";
import { createSelection } from "@/components/solidStore";
import { gitHubReposSectionHelpers as repoSettings } from "@/components/repoSettings";
import { PUBKEY } from "@/constants/hookVariables";
import { GitHubLink, GitHubTokenGuide } from "@/github/GitHubLink.solid";
import { discoverAccounts, type ChainStatus } from "@/utils/discoverAccounts";
import { filterChainStatusesByDevMode } from "@/utils/enabledChainsUtils";
import type { GitHubRepo } from "@/utils/github";

export type WalletOptions = { onCloud?: () => void; onGitHub?: () => void; canMove?: boolean };
type Props = WalletOptions & {
  devMode: boolean;
  enabledChainIds: number[];
  addChain: (id: number) => void;
  removeChain: (id: number) => void;
  addRepo: (repo: GitHubRepo) => Promise<void>;
  removeRepo: (url: string) => Promise<void>;
};

function WalletStorage(props: Props) {
  const wallet = createSelection(PUBKEY, "", value => value);
  const [chains, setChains] = createSignal<ChainStatus[]>([]);
  const discovery = createOperation();
  createEffect(wallet.value, address => {
    setChains([]);
    if (!address || !discovery.begin()) return;
    let active = true;
    discoverAccounts(address as Hex).then(result => {
      if (!active) return;
      setChains(result.allChains);
      discovery.done();
    }, () => { if (active) discovery.fail(); });
    return () => { active = false; discovery.done(); };
  });
  const visible = createMemo(() => filterChainStatusesByDevMode(chains(), props.devMode && import.meta.env.MODE !== "chrome"));

  return <>
    <section class="surface space-y-3">
      <h2 class="flex items-center gap-2"><Icon name="wallet" class="text-violet-300" />Wallet address</h2>
      <div class="row">
        <span class="font-mono text-[13px] text-muted-foreground break-all">{wallet.value() || "No wallet connected"}</span>
        <Show when={wallet.value()}>{address => <CopyButton value={address()} label="Copy wallet address" />}</Show>
      </div>
    </section>
    <section class="surface space-y-2">
      <h2 class="flex items-center gap-2"><Icon name="layers" class="text-violet-300" />Enabled chains</h2>
      {wallet.error() || discovery.failed() ? <p role="alert">Could not check networks. Reopen to retry.</p> :
        !wallet.ready() || discovery.busy() ? <p role="status" class="hint">Discovering chains...</p> :
        <div class="divide-y">
          <For each={visible()} fallback={<p class="hint">No chains discovered. Connect your wallet to discover available chains.</p>}>
            {chain => <div class="flex items-center justify-between py-2">
              <div>
                <label for={"chain-toggle-" + chain.chainId}>{chain.chainName}</label>
                <p class="text-xs text-muted-foreground mt-1">
                  {chain.status === "error" ? "Network unavailable. Reopen to retry." : chain.numEntries === 0
                    ? "No data on this chain" : chain.numEntries + (chain.numEntries === 1 ? " entry" : " entries")}
                </p>
              </div>
              <Switch id={"chain-toggle-" + chain.chainId} label={"Enable " + chain.chainName + " chain"}
                checked={props.enabledChainIds.includes(chain.chainId)}
                onChange={enabled => (enabled ? props.addChain : props.removeChain)(chain.chainId)} />
            </div>}
          </For>
        </div>}
    </section>
    <Repositories {...props} />
    <Show when={props.onGitHub}><section class="surface space-y-3">
      <h2>Change primary storage</h2>
      <p class="hint">Choose a new location for sync and restore. This profile will stop checking blockchains. Existing backups stay in place.</p>
      {!props.canMove && <p class="hint text-amber-200">Check Sync and turn off automatic server sync before switching.</p>}
      <Button class="w-full" variant="secondary" disabled={!props.canMove} onClick={() => props.onGitHub?.()}>Move vault to GitHub</Button>
      <Show when={props.onCloud}><Button class="w-full" variant="secondary" disabled={!props.canMove} onClick={() => props.onCloud?.()}>Move to S3 or Google Drive</Button></Show>
    </section></Show>
  </>;
}

function Repositories(props: Props) {
  const repos = createSelection("githubRepos", [] as GitHubRepo[], rows => rows.map(({ url, name }) => ({ url, name })));
  const [showForm, setShowForm] = createSignal(false);
  const remove = createOperation();

  async function disconnect(url: string) {
    if (!window.confirm("Disconnect this repository? Files on GitHub will remain there.") || !remove.begin()) return;
    try { await props.removeRepo(url); remove.done(); }
    catch { remove.fail(); }
  }

  return <section class="surface space-y-3">
    <h2 class="flex items-center gap-2"><Icon name="github" class="text-violet-300" />GitHub repositories</h2>
    <Show when={repos.error()}><p role="alert">Could not load repository settings.</p></Show>
    <Show when={repos.ready()}>
      <For each={repos.value()} fallback={!showForm() && <p class="hint">Add a private repository to back up encrypted entries.</p>}>
        {repo => <div class="row" data-repo-url={repo.url}>
          <span class="flex-1 min-w-0 break-all">{repo.name}</span>
          <Button variant="ghost" class="shrink-0 text-rose-300" size="sm" disabled={remove.busy()}
            onClick={() => disconnect(repo.url)} aria-label={"Remove repository " + repo.name}>Remove</Button>
        </div>}
      </For>
    </Show>
    <Show when={remove.failed()}><p role="alert">Could not remove repository.</p></Show>
    <details class="hint">
      <summary class="text-violet-300">How to set up a GitHub backup</summary>
      <ol class="list-decimal pl-5 mt-2 space-y-2">
        <li>Create a private repository for encrypted backups.<GitHubLink page="repository" /></li>
        <li>Make a fine-grained token for that repository.<GitHubTokenGuide /></li>
        <li>Add the URL and token below. Open Sync and choose Push under GitHub backups.</li>
      </ol>
    </details>
    <Show when={showForm() && repos.ready()} fallback={
      <Button variant="secondary" disabled={!repos.ready()} class="w-full" onClick={() => setShowForm(true)}>
        <Icon name="plus" />Add repository
      </Button>}>
      <RepositoryForm add={props.addRepo} close={() => setShowForm(false)} />
    </Show>
  </section>;
}

function RepositoryForm(props: { add: Props["addRepo"]; close: () => void }) {
  const [url, setUrl] = createSignal("");
  const [pat, setPat] = createSignal("");
  const [displayName, setDisplayName] = createSignal("");
  const { busy, failed, begin, done, fail } = createOperation();
  const validation = createMemo(() => repoSettings.validateForm(url().trim(), pat().trim()));
  const invalid = () => !!validation().urlError || !!validation().patError;
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (invalid() || !begin()) return;
    try {
      const name = repoSettings.resolveDisplayName(displayName(), url().trim());
      await props.add({ name, url: url().trim(), pat: pat().trim() });
      done();
      props.close();
    } catch { fail(); }
  }
  return <form onSubmit={save} class="space-y-3" autocomplete="off">
    <label class="field">Repository URL<input class={inputClass} required type="url" placeholder="https://github.com/owner/repo"
      disabled={busy()} value={url()} onInput={e => setUrl(e.currentTarget.value)} /></label>
    {url() && validation().urlError && <p role="alert">{validation().urlError}</p>}
    <SecretInput id="github-token" label="Personal access token" required disabled={busy()}
      value={pat()} onInput={e => setPat(e.currentTarget.value)} />
    {pat() && validation().patWarning && <p class="hint">{validation().patWarning}</p>}
    <label class="field">Display name<input class={inputClass} disabled={busy()} placeholder="Optional"
      value={displayName()} onInput={e => setDisplayName(e.currentTarget.value)} /></label>
    <div class="row">
      <Button variant="outline" disabled={busy()} onClick={props.close}>Cancel</Button>
      <Button type="submit" disabled={busy() || invalid()}>Save repository</Button>
    </div>
    <Show when={failed()}><p role="alert">Could not save repository settings.</p></Show>
  </form>;
}

// Mount discovery and storage subscriptions only while the section is open.
export const mountWallet = mountSolid<Props>(props =>
  <SettingsGroup title="Wallet and storage" icon="wallet" detail="Check networks or change storage">
    <WalletStorage {...props()} />
  </SettingsGroup>);
