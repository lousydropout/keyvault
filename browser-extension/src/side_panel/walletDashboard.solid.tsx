/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { hardhat } from "viem/chains";
import { AutomaticSync } from "@/components/AutomaticSync.solid";
import { Header } from "@/components/header.solid";
import { createField, createSelection, createSessionGuard } from "@/components/solidStore";
import { ENCRYPTEDS, NUM_ENTRIES, PENDING_CREDS, PUBKEY } from "@/constants/hookVariables";
import { cacheField, type Connection } from "@/sync/browserSync";
import type { Cred } from "@/utils/credentials";
import { filterChainIdsByDevMode } from "@/utils/enabledChainsUtils";
import type { Encrypted } from "@/utils/encryption";
import { AutomaticPasskeys, PanelPages } from "./pages.solid";
import { createNavigation, createVaultKeys } from "./panelState";
import { createSourceChain } from "./sourceChain";
import { Sync } from "./sync.solid";
import { loadHistory, rebuildCategories } from "./walletHistory";

type Props = { onGitHub: () => void; onCloud: () => void; logout: () => void };

export function WalletDashboard(props: Props) {
  const active = createSessionGuard();
  const { view, navigate } = createNavigation();
  const wallet = createField(PUBKEY, "");
  const vault = createVaultKeys();
  const count = createField(NUM_ENTRIES, -1);
  const history = createField<Encrypted[]>(ENCRYPTEDS, []);
  const pending = createSelection(PENDING_CREDS, [] as Cred[], rows => ({ count: rows.length }));
  const dev = createField("devMode", false);
  const networks = createField<number[]>("enabledChainIds", []);
  const connection = createField<Connection | null>(cacheField, null);
  const [blocked, setBlocked] = createSignal(true);
  const [errors, setErrors] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  const [retry, setRetry] = createSignal(0);

  const enabled = createMemo(() => networks.ready() && dev.ready()
    ? filterChainIdsByDevMode(networks.value(), import.meta.env.MODE !== "chrome" && dev.value()) : []);
  createEffect(() => dev.ready() && networks.ready() && !dev.value() && networks.value().includes(hardhat.id),
    remove => { if (remove) void networks.save(current => current.filter(id => id !== hardhat.id)); });
  const key = createMemo(() => vault.keys()?.key ?? null);
  const ready = createMemo(() => connection.ready() && pending.ready() && history.ready() && !!wallet.value());
  const automatic = createMemo(() => !!connection.value());

  // Discovery and download must use the same enabled network and count.
  // A saved setup chain may be disabled or may have been empty at startup.
  const source = createSourceChain(() => ready() && key() ? wallet.value() : "", enabled, count.save,
    async ({ chainId: chain, numEntries: count }, current) => {
      const keys = key();
      if (!keys) return;
      const result = await loadHistory({ wallet: wallet.value(), key: keys, chain, count,
        cached: history.value(), automatic: automatic() }, () => current() && key() === keys);
      if (current() && result) setErrors(result.length);
    });
  const chain = createMemo(() => source.source()?.chainId ?? null);

  // Pending edits can change non-login categories even without a chain read.
  createEffect(() => [ready(), key(), history.value(), pending.value(), automatic(), retry()] as const,
    ([ready, key, entries, , automatic]) => {
      if (!ready || !key || !automatic) return;
      setFailed(false);
      let current = true;
      const alive = () => current && active();
      void rebuildCategories(key, entries, alive).catch(() => { if (alive()) setFailed(true); });
      return () => { current = false; };
    });

  return <>
    <Header view={view()} setView={navigate}/>
    <AutomaticPasskeys/>
    {connection.error() && <p role="alert">Unable to open automatic sync settings.</p>}
    {view() === "Sync" && <div class="px-4 pt-5 pb-4 space-y-1">
      <h1>Sync</h1>
      <p class="hint">Your edits save locally first.</p>
    </div>}
    <Show keyed when={ready() && vault.keys() && wallet.value() + vault.keys()!.scope.vault}>
      {id => id && <AutomaticSync keys={vault.keys()!} wallet={wallet.value()} chainId={chain()} history={history.value()}
        pending={pending.value()} connection={connection.value()} visible={view() === "Sync"} save={connection.save}
        refresh={source.refresh} report={setBlocked}/>}
    </Show>
    {view() === "Sync" && connection.ready() && (!automatic() || !blocked()) && <Sync cryptoKey={key()}/>}
    <Show when={source.error() || failed() || errors() > 0}>
      <div role="alert" class="bg-red-900/20 border border-red-500 p-2 rounded-md text-sm text-red-400 mx-4 mt-2">
        {source.error() || failed() ? "Could not load wallet history." : errors() + " credential(s) failed to decrypt."}
        <button class="ml-2 underline hover:text-red-300" onClick={() => { setRetry(value => value + 1); void source.refresh(); }}>Retry</button>
      </div>
    </Show>
    <PanelPages {...props} view={view()} navigate={navigate} keys={vault.keys()}
      refreshWallet={wallet.value() ? () => source.refresh(true) : undefined}
      canMove={connection.ready() && !connection.error() && !automatic()}/>
  </>;
}
