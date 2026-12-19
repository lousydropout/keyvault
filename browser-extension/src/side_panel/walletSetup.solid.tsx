/** @jsxImportSource @solidjs/web */
import { startPage } from "@/components/panelFocus";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { createActor } from "xstate";
import { isAddress } from "viem/utils";
import type { Hex } from "viem";
import { Button, Icon, inputClass, textareaClass } from "@/components/controls.solid";
import { mountSolid } from "@/components/mountSolid";
import { SensitiveExport } from "@/components/SensitiveExport.solid";
import { createOperation, createWorkflow } from "@/components/solidActor";
import { createSelection, createSessionGuard } from "@/components/solidStore";
import { CHAIN_CONFIGS } from "@/constants/chains";
import { PUBKEY } from "@/constants/hookVariables";
import { WELCOME } from "@/constants/steps";
import { walletSetupMachine } from "@/machines/wallet.machine";
import { readBackup } from "@/storage/setupSession";
import { createVaultBackup, openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import { chainSelectionHelpers as selection } from "@/utils/chainSelection";
import { discoverAccounts, type DiscoveryResult } from "@/utils/discoverAccounts";
import { getSourceChainFromAccounts } from "@/utils/sourceChainUtils";
import { download } from "@/utils/utility";
import { SetupChanged, updateSetup } from "./walletSetup";

type Props = {
  step: number;
  onCloud: () => void;
  onRestore: () => void;
  onGitHub: () => void;
};

function Welcome(props: Props & { wallet: string }) {
  const active = createSessionGuard();
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  let input!: HTMLInputElement;

  async function save(value?: string) {
    if (!active() || !begin()) return;
    setError("");
    try {
      await updateSetup(props.wallet, value === undefined ? { type: "confirm" } : { type: "address", value }, active);
    } catch { setError("Could not save your wallet address. Please retry."); }
    finally { done(); }
  }

  return <div class="page">
    <Show when={props.wallet} fallback={<>
      <h1 ref={startPage} tabindex={-1}>Choose your storage</h1>
      <Button class="w-full" variant="outline" onClick={() => props.onRestore()}>Restore from connections file</Button>
      <section class="surface space-y-3">
        <h2 class="flex gap-2 items-center"><Icon name="github" size={18} class="text-violet-300" />GitHub</h2>
        <p class="hint">Create or restore an encrypted vault in a private repository. No wallet required.</p>
        <Button class="w-full" onClick={() => props.onGitHub()}>Use GitHub</Button>
      </section>
      <section class="surface space-y-3">
        <h2 class="flex gap-2 items-center"><Icon name="cloud" size={18} class="text-violet-300" />Cloud storage</h2>
        <p class="hint">Use a private S3-compatible bucket with your own access keys.</p>
        <Button class="w-full" variant="secondary" onClick={() => props.onCloud()}>Use S3</Button>
      </section>
      <form class="surface space-y-3" onSubmit={event => {
        event.preventDefault();
        const value = input.value.trim();
        if (!isAddress(value, { strict: false })) setError("Enter a valid wallet address.");
        else void save(value);
      }}>
        <h2 class="flex gap-2 items-center"><Icon name="wallet" size={18} class="text-violet-300" />Blockchain</h2>
        <p class="hint">
          Keyvault checks your public address with Astar and Base. Publishing makes encrypted records and transaction details public. Never enter a private key or seed phrase.
        </p>
        <input ref={node => { input = node; }} id="pubkey" aria-label="Wallet address" placeholder="0x..." class={inputClass}
          disabled={busy()} onInput={() => setError("")} />
        <Button type="submit" disabled={busy()} variant="secondary" class="w-full">Confirm</Button>
      </form>
    </>}>
      <h1>Connect a wallet</h1>
      <h2>Confirm your wallet address</h2>
      <p class="break-all font-mono text-sm">{props.wallet}</p>
      <div class="flex gap-4 justify-around">
        <Button variant="outline" disabled={busy()} onClick={() => save("")}>Cancel</Button>
        <Button disabled={busy()} onClick={() => save()}>Continue</Button>
      </div>
    </Show>
    {error() && <p role="alert">{error()}</p>}
  </div>;
}

function KeySetup(props: { wallet: string }) {
  const active = createSessionGuard();
  const backup = createSelection("jwk", null as VaultBackup | null, value => value);
  const { state, transition } = createWorkflow(createActor(walletSetupMachine));
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const [freshKey, setFreshKey] = createSignal<string>();
  const [result, setResult] = createSignal<DiscoveryResult>();
  const [enabled, setEnabled] = createSignal(new Set<number>());
  const accounts = () => result()?.accounts ?? [];
  const source = createMemo(() => getSourceChainFromAccounts(accounts(), [...enabled()]));
  const incomplete = () => !!result()?.errors.length && !accounts().length;
  const importing = () => state().matches("restore") || state().matches("import");

  // Back remounts the original action in either the account or the fresh-key view.
  let returningFromImport = false;
  function importAction(button: HTMLButtonElement) {
    if (!returningFromImport) return;
    returningFromImport = false;
    queueMicrotask(() => {
      if (button.isConnected && document.activeElement === document.body) button.focus();
    });
  }

  async function discover() {
    if (!active() || !transition({ type: "DISCOVER" })) return;
    try {
      const found = await discoverAccounts(props.wallet as Hex);
      if (!active()) return;
      setResult(found);
      setEnabled(selection.getInitialSelection(found.accounts));
      transition({ type: "FOUND", count: found.accounts.length });
    } catch { if (active()) transition({ type: "FAILED" }); }
  }
  onSettled(() => { void discover(); });

  async function save(action: "generate" | "finish" | "back", file?: File | string) {
    if (!active() || !begin()) return;
    setError("");
    try {
      if (action === "back") return await updateSetup(props.wallet, { type: "back" }, active);
      if (action === "generate") {
        const candidate = await createVaultBackup();
        await updateSetup(props.wallet, { type: "generate", backup: candidate }, active);
        if (active()) setFreshKey(candidate.publicKey);
        return;
      }
      const expected = backup.value() ?? null;
      let candidate: VaultBackup | undefined;
      if (typeof file === "string") {
        candidate = JSON.parse(file) as VaultBackup;
        await openVaultKeys(candidate, active);
      } else if (file) candidate = await readBackup(file, active);
      if (!active() || (accounts().length && !source())) return;
      await updateSetup(props.wallet, { type: "finish", expected, backup: candidate, source: source(), enabled: [...enabled()] }, active);
    } catch (reason) {
      if (active()) setError(reason instanceof SetupChanged ? "Setup changed in another panel. Review your wallet and key before retrying." :
        reason instanceof SyntaxError ? "Invalid JSON format" :
        file !== undefined ? "Unable to import this backup. Check the file and try again." : "Unable to save setup. Please retry.");
    } finally { done(); }
  }

  return <div class="page">
    <Show when={state().matches("loading")}>
      <h1>Searching for existing accounts</h1>
      <For each={Object.values(CHAIN_CONFIGS)}>{config => <div class="surface row">
        {config.name}<Icon name="refresh" class="animate-spin" />
      </div>}</For>
    </Show>
    <Show when={state().matches("failed")}>
      <p role="alert">Could not check your wallet for existing accounts.</p>
      <Button onClick={discover}>Retry</Button>
    </Show>
    <Show when={result()?.errors.length && !importing() && !state().matches("loading") && !state().matches("failed")}>
      <p role="alert">Some networks were unavailable. Import your existing backup if you already have a vault.</p>
      <Button disabled={busy()} onClick={discover}>Retry</Button>
    </Show>
    <Show when={state().matches("select")}>
      <h1>Enable Chains</h1>
      <p class="hint">Choose the networks to use. Keyvault reads from the selected network with the most entries.</p>
      <For each={accounts()}>{account => <label class="surface row cursor-pointer">
        <input type="checkbox" checked={enabled().has(account.chainId)}
          onChange={() => setEnabled(previous => selection.toggleChainInSet(previous, account.chainId))} />
        <span class="flex-1">{account.chainName}</span><span>{account.numEntries} entries</span>
      </label>}</For>
      <p role="status">{selection.getSelectionSummary(enabled().size, accounts().length)}</p>
      <Button disabled={!selection.canContinue(enabled().size)} onClick={() => transition({ type: "CONTINUE" })}>Continue</Button>
    </Show>
    <Show when={state().matches("single") || state().matches("account")}>
      <h1>{state().matches("single") ? "Accounts search" : "Account found"}</h1>
      <For each={result()?.allChains}>{chain => <div class="surface row">
        {chain.chainName}
        <span class="hint">{chain.status === "error" ? "Unavailable" : chain.status === "not_found" ? "No account" :
          !enabled().has(chain.chainId) ? "Off" : chain.numEntries === 1 ? "1 entry" : chain.numEntries + " entries"}</span>
      </div>}</For>
      <p>Using {source()?.chainName}</p>
      <Button ref={importAction} onClick={() => transition({ type: "IMPORT" })}>Import vault backup</Button>
      <Button variant="outline" onClick={() => transition({ type: "RESET" })}>Reset account</Button>
    </Show>
    <Show when={state().matches("fresh") || state().matches("reset")}>
      <Show when={!incomplete()}>
        <h1>{state().matches("fresh") ? "No account was detected" : "Account reset"}</h1>
      </Show>
      {state().matches("reset") && <p class="hint">A new key cannot decrypt previous entries. They remain on the blockchain.</p>}
      {backup.error() && <p role="alert">Unable to read your saved key. Reopen the panel to retry.</p>}
      <Show keyed when={backup.value()} fallback={
        !incomplete() && <Button disabled={!backup.ready() || busy()} onClick={() => save("generate")}>Generate new vault key</Button>
      }>{key => <>
        <p class="hint">Save this unencrypted backup somewhere safe. Anyone with the file can read your vault and sign sync updates.</p>
        {"format" in key && key.publicKey === freshKey() ?
          <Button onClick={() => download(key, "keyvault_backup.json")}>Download vault backup</Button> :
          <SensitiveExport download={() => download(key, "format" in key ? "keyvault_backup.json" : "encryption_key.json")} />}
        <Button disabled={busy()} onClick={() => save("finish")}>Done with setup</Button>
      </>}</Show>
      {state().matches("fresh") && <Button ref={importAction} variant="outline" disabled={busy()} onClick={() => {
        setError("");
        transition({ type: "IMPORT" });
      }}>Import existing backup</Button>}
    </Show>
    <Show when={importing()}>
      <h1>Import vault backup</h1>
      <label class="field">Select your vault backup or legacy encryption key JSON file.
        <input type="file" id="backup-file-selector" class="cursor-pointer w-full" disabled={busy()} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void save("finish", file);
        }} />
      </label>
      <form class="space-y-3" onSubmit={event => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("backup");
        if (typeof value === "string") void save("finish", value);
      }}>
        <label class="field">Or paste the contents of your backup here.
          <textarea name="backup" id="backupInput" autocomplete="off" spellcheck={false} disabled={busy()}
            class={textareaClass + " min-h-24"} />
        </label>
        <Button class="w-full" type="submit" disabled={busy()}>Import key</Button>
      </form>
      <Button variant="ghost" disabled={busy()} onClick={() => {
        setError("");
        returningFromImport = true;
        transition({ type: "BACK" });
      }}>← Back</Button>
    </Show>
    {error() && <p role="alert">{error()}</p>}
    {!importing() && <Button variant="ghost" disabled={busy()} onClick={() => save("back")}>← Use a different wallet</Button>}
  </div>;
}

export function WalletSetup(props: Props) {
  const wallet = createSelection(PUBKEY, "", value => value);
  return <>
    {wallet.error() && <p role="alert">Could not read your wallet address.</p>}
    <Show when={wallet.ready()}>
      {props.step === WELCOME ? <Welcome {...props} wallet={wallet.value() ?? ""} /> :
        <Show keyed when={wallet.value()} fallback={<p role="alert">No wallet address saved. Reopen the panel to retry.</p>}>
          {address => <KeySetup wallet={address} />}
        </Show>}
    </Show>
  </>;
}

export const mountWalletSetup = mountSolid<Props>(props => <WalletSetup {...props()} />);
