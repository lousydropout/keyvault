/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { createActor } from "xstate";
import type { Hex } from "viem";
import { CHAIN_CONFIGS, getDappUrlWithChain } from "@/constants/chains";
import { githubSyncMachine } from "@/machines/githubSync.machine";
import { calculateDeltaEntries, multiChainSyncMachine, type ChainSyncStatus } from "@/machines/multiChainSync.machine";
import { filterChainIdsByDevMode } from "@/utils/enabledChainsUtils";
import type { Encrypted } from "@/utils/encryption";
import type { GitHubRepo } from "@/utils/github";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { preparePending } from "@/utils/loginIndex";
import { Button, Icon } from "./controls.solid";
import { gitHubReposSectionHelpers } from "./repoSettings";
import { SettingsGroup } from "./SettingsGroup.solid";
import { createOperation, createWorkflow } from "./solidActor";
import { createSelection } from "./solidStore";
import { multiChainSyncHelpers as statusUI } from "./syncStatusHelpers";
import { tones } from "./syncTones";

type UploadProps = {
  entries: Encrypted[];
  pending: number;
  cryptoKey: CryptoKey | null;
  refresh: number;
};

// Recheck the source and destination after async encryption. Switching tabs,
// locking the vault or rediscovering a target invalidates a prepared upload.
function createPreparation(props: UploadProps) {
  const operation = createOperation();
  const [error, setError] = createSignal("");
  async function run(current: () => boolean, send: (entries: Encrypted[]) => void) {
    if (!current() || !operation.begin()) return;
    setError("");
    const session = sessionId();
    const { entries, pending, cryptoKey } = props;
    try {
      const batch = await preparePending(cryptoKey, pending);
      if (session === sessionId() && !sessionExpired() && cryptoKey === props.cryptoKey &&
          pending === props.pending && entries === props.entries && current()) send(batch);
    } catch {
      setError("Could not encrypt pending changes. Check your vault key.");
    } finally { operation.done(); }
  }
  return { run, busy: operation.busy, error, setError };
}

// A refresh or storage change during a push must wait for the current write.
// Don't rediscover on every actor update or erase its success/error message.
function watchDiscovery<T>(source: () => T, writing: () => boolean, discover: () => void) {
  const request = createMemo(source);
  const busy = createMemo(writing);
  let handled: T | undefined;
  createEffect(() => busy() ? undefined : request(), next => {
    if (next !== undefined && next !== handled) {
      handled = next;
      discover();
    }
  });
}

function Summary(props: { primary?: boolean; off?: boolean; busy: boolean; unavailable: boolean; behind: boolean }) {
  const tone = () => props.off ? "off" : props.busy ? "working" : props.unavailable || props.behind ? "warning" : "active";
  return <span class={"flex items-center gap-2 " + tones[tone()]}>
    <span aria-hidden="true" class="size-2 shrink-0 rounded-full bg-current" />
    <span>{props.primary && "Primary · "}{props.off ? "No enabled chains" : props.busy ? "Checking…" :
      props.unavailable ? (props.primary ? "Check networks" : "Needs attention") :
      props.behind ? "Upload pending" : "Manual uploads"}</span>
  </span>;
}

function UploadRow(props: {
  chainId?: number; repoUrl?: string; name: string; status?: ChainSyncStatus;
  busy: boolean; pushing: boolean; complete?: boolean; onPush: () => void;
}) {
  const disabled = () => props.complete || statusUI.isSyncDisabled(props.status, props.busy);
  function destination() {
    if (!props.repoUrl) return props.name;
    // Display names can repeat, even across different repositories.
    const repo = gitHubReposSectionHelpers.resolveDisplayName("", props.repoUrl);
    return "GitHub backup " + (props.name === repo ? repo : `${props.name} (${repo})`);
  }
  function label() {
    if (props.complete) return "Push complete";
    if (!props.status) return "Unavailable";
    if (!props.repoUrl) return statusUI.getStatusText(props.status);
    const n = props.status.numEntries;
    return n + (n === 1 ? " file" : " files") + " on GitHub";
  }
  return <div class="surface row flex-wrap" data-chain-id={props.chainId} data-repo-url={props.repoUrl}>
    <div class="flex items-center gap-2 min-w-0">
      <div class={"w-2 h-2 shrink-0 rounded-full " + (props.complete ? "bg-green-500" : statusUI.getStatusColorClass(props.status))} />
      <div class="min-w-0">
        <div class="text-white font-medium break-all">{props.name}</div>
        <div role="status" class={"text-[13px] " + (props.complete ? "text-green-400" : statusUI.getStatusTextColorClass(props.status))}>{label()}</div>
      </div>
    </div>
    <div class="flex gap-2">
      <Show when={props.chainId}>{id =>
        <Button variant="outline" size="sm" disabled={disabled()} class="px-2.5"
          aria-label={"Open wallet website for " + props.name}
          onClick={() => chrome.tabs.create({ url: getDappUrlWithChain(id()) })}>Open</Button>}
      </Show>
      <Button size="sm" onClick={props.onPush} disabled={disabled()} class="px-2.5"
        aria-label={(props.pushing ? "Pushing to " : "Push to ") + destination()}>
        {props.pushing ? "Pushing..." : "Push"}
      </Button>
    </div>
  </div>;
}

function Retry(props: { error: string; retry: () => void }) {
  return <div class="surface space-y-2">
    <p role="alert">{props.error}</p>
    <Button variant="outline" size="sm" onClick={props.retry}>Retry</Button>
  </div>;
}

export function MultiChainSync(props: UploadProps & { wallet: string; onRefresh: () => void }) {
  const saved = createSelection("enabledChainIds", [] as number[], ids => ids);
  const dev = createSelection("devMode", false, value => value);
  const ids = createMemo(() => filterChainIdsByDevMode(saved.value() ?? [], import.meta.env.MODE !== "chrome" && !!dev.value()));
  const actor = createActor(multiChainSyncMachine, { input: { enabledChainIds: [] } });
  const { state, transition } = createWorkflow(actor);
  const prep = createPreparation(props);
  // All pending edits share a single batch. Another edit during a push must
  // not trigger rediscovery that immediately clears its receipt error.
  const count = createMemo(() => props.entries.length + Number(props.pending > 0));
  function discover() {
    prep.setError("");
    // Chain discovery doesn't accept DISCOVER while looking up an older wallet.
    if (!props.wallet || !ids().length || state().matches("discovering")) transition({ type: "RESET" });
    if (props.wallet && ids().length) transition({
      type: "DISCOVER", pubkey: props.wallet as Hex, enabledChainIds: ids(), localCredentialCount: count(),
    });
  }
  watchDiscovery(() => [props.wallet, ids(), count(), props.refresh], () => state().matches("syncing"), discover);

  function push(id: number) {
    const snapshot = actor.getSnapshot();
    const target = snapshot.context.chainStatuses.get(id);
    const address = props.wallet as Hex;
    if (!snapshot.matches("ready") || !address || target?.status !== "behind") return;
    if (target.numEntries > props.entries.length || snapshot.context.pubkey !== address) {
      prep.setError("Local chain history is incomplete. Refresh before publishing.");
      return;
    }
    void prep.run(() => actor.getSnapshot() === snapshot && address === props.wallet && ids().includes(id), batch => {
      const deltaEntries = calculateDeltaEntries(props.entries, target.numEntries);
      deltaEntries.push(...batch);
      transition({ type: "SYNC", targetChainId: id, address, deltaEntries, prefix: props.entries.slice(0, target.numEntries) });
    });
  }

  const statuses = () => state().context.chainStatuses;
  const loading = () => !saved.ready() || !dev.ready() || state().matches("discovering");
  const busy = () => loading() || prep.busy() || state().matches("syncing");
  const error = () => prep.error() || state().context.error;
  return <SettingsGroup title="Blockchain" icon="layers" defaultOpen detail={
    <Summary primary off={saved.ready() && !ids().length} busy={busy()}
      unavailable={!!error() || ids().some(id => !statuses().has(id))}
      behind={!!props.pending || ids().some(id => statuses().get(id)?.status === "behind")} />}>
    <section class="space-y-3">
      <div class="row">
        <h2>Enabled chains</h2>
        <button class="text-action flex gap-1.5 items-center py-1" onClick={props.onRefresh} disabled={busy()}>
          <Icon name="refresh" size={14} />Refresh status
        </button>
      </div>
      {saved.error() || dev.error() ? <p role="alert">Unable to load chain settings.</p> :
        loading() ? <p class="hint" role="status">Checking chains…</p> :
        !ids().length ? <p class="hint">To publish on-chain, enable a chain in Settings.</p> :
        error() ? <Retry error={error()!} retry={discover} /> : <>
          <p class="hint">Counts alone cannot verify history. Open the wallet page and choose Push. Keyvault checks the encrypted history before requesting wallet approval.</p>
          <For each={ids()}>{id => CHAIN_CONFIGS[id] && <UploadRow chainId={id} name={CHAIN_CONFIGS[id].name}
            status={statuses().get(id)} busy={busy() || !state().matches("ready")}
            pushing={state().matches("syncing") && state().context.syncTargetChainId === id}
            onPush={() => push(id)} />}</For>
        </>}
    </section>
  </SettingsGroup>;
}

export function GitHubSync(props: UploadProps) {
  const repos = createSelection("githubRepos", [] as GitHubRepo[], rows => rows);
  const actor = createActor(githubSyncMachine, { input: { githubRepos: [] } });
  const { state, transition } = createWorkflow(actor);
  const prep = createPreparation(props);
  function discover() {
    prep.setError("");
    if (!repos.value()?.length) { transition({ type: "RESET" }); return; }
    transition({ type: "DISCOVER", confirmedEntries: props.entries,
      hasPendingCreds: props.pending > 0, githubRepos: repos.value() ?? [] });
  }
  watchDiscovery(() => [repos.value(), props.entries, props.pending, props.refresh],
    () => state().matches("syncing"), discover);

  // A GitHub copy never retires work that still needs chain confirmation.
  function push(url: string) {
    const snapshot = actor.getSnapshot();
    if (snapshot.context.repoStatuses.get(url)?.status !== "behind" ||
        !(snapshot.matches("ready") || (snapshot.matches("success") && snapshot.context.syncTargetUrl !== url))) return;
    void prep.run(() => actor.getSnapshot() === snapshot && snapshot.context.githubRepos === repos.value(),
      newEntries => transition({ type: "SYNC", targetUrl: url, confirmedEntries: props.entries, newEntries }));
  }

  const busy = () => prep.busy() || state().matches("discovering") || state().matches("syncing");
  const error = () => prep.error() || state().context.error;
  const status = (url: string) => state().context.repoStatuses.get(url);
  return <Show when={!repos.error()} fallback={<p role="alert">Unable to load GitHub backups.</p>}>
    <Show when={repos.value()?.length}>
      <SettingsGroup title="GitHub backups" icon="github" detail={
        <Summary busy={busy()} unavailable={!!error() || !!repos.value()?.some(repo => !status(repo.url))}
          behind={!!repos.value()?.some(repo => status(repo.url)?.status === "behind")} />}>
        <Show when={state().matches("discovering")}><p class="hint" role="status">Discovering repository statuses...</p></Show>
        <Show when={error()}>{message => <Retry error={message()} retry={discover} />}</Show>
        <p class="hint">Push requires a private, non-fork repository. File counts alone cannot verify the backup. To import these files, use GitHub → Restore in a new profile.</p>
        <p class="hint">Changes stay pending for the blockchain. Pushing again can create duplicates. Limit of 999 files per backup.</p>
        <For each={repos.value()}>{repo => <UploadRow repoUrl={repo.url} name={repo.name || repo.url}
          status={status(repo.url)} busy={busy() || !!error()}
          pushing={state().matches("syncing") && state().context.syncTargetUrl === repo.url}
          complete={state().matches("success") && state().context.syncTargetUrl === repo.url}
          onPush={() => push(repo.url)} />}</For>
      </SettingsGroup>
    </Show>
  </Show>;
}
