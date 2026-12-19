/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { mountSolid } from "@/components/mountSolid";
import { createSelection } from "@/components/solidStore";
import { PublicationRecovery } from "@/components/PublicationRecovery.solid";
import { MultiChainSync, GitHubSync } from "@/components/ManualUploads.solid";
import { ENCRYPTEDS, PENDING_CREDS, PUBKEY } from "@/constants/hookVariables";
import type { Encrypted } from "@/utils/encryption";
import type { Cred } from "@/utils/credentials";

type Props = { cryptoKey: CryptoKey | null };

export function Sync(props: Props) {
  const history = createSelection(ENCRYPTEDS, [] as Encrypted[], entries => entries);
  const pending = createSelection(PENDING_CREDS, [] as Cred[], rows => rows.length);
  const wallet = createSelection(PUBKEY, "", value => value);
  const [refresh, setRefresh] = createSignal(0);
  const count = () => pending.value() ?? 0;
  const ready = () => history.ready() && pending.ready() && wallet.ready();
  const failed = () => history.error() || pending.error() || wallet.error();

  return <Show when={ready()} fallback={failed()
    ? <p role="alert" class="page">Unable to load sync data.</p>
    : <p class="page" role="status">Loading sync data…</p>}>
    <main class="page">
      <div class="space-y-1">
        <h2 class="text-lg">Manual uploads</h2>
        <p class="hint">{count()
          ? count() + (count() === 1 ? " change" : " changes") + " awaiting blockchain confirmation"
          : "No pending local changes"}</p>
      </div>
      <PublicationRecovery cryptoKey={props.cryptoKey} wallet={wallet.value()!} />
      <MultiChainSync entries={history.value()!} pending={count()} cryptoKey={props.cryptoKey}
        wallet={wallet.value()!} refresh={refresh()} onRefresh={() => setRefresh(n => n + 1)} />
      <GitHubSync entries={history.value()!} pending={count()} cryptoKey={props.cryptoKey} refresh={refresh()} />
    </main>
  </Show>;
}

export const mountSync = mountSolid<Props>(props => <Sync {...props()} />);
