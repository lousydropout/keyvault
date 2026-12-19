/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, onCleanup, Show } from "solid-js";
import { getChainConfig, getDappUrlWithChain } from "../constants/chains";
import { browserJournal } from "../sync/browserJournal";
import { fromIntent, type Outbox } from "../sync/publication";
import { SyncProtocol, type Journal } from "../sync/protocol";
import { sessionExpired, sessionId } from "../utils/localVault";
import { Button } from "./controls.solid";
import { createOperation } from "./solidActor";
import { createSelection } from "./solidStore";

export function PublicationRecovery(props: { cryptoKey: CryptoKey | null; wallet: string }) {
  const outbox = createSelection("publicationV1", {} as Outbox, value => value.pending);
  const journal = createSelection("syncJournalV1", null as Journal | null, value => value);
  const job = createMemo(() => outbox.value() ?? journal.value()?.intents.find(i =>
    !i.block && i.startIndex !== undefined && i.wallet === props.wallet.toLowerCase()));
  const matches = () => job()?.wallet.toLowerCase() === props.wallet.toLowerCase();
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  let disposed = false;
  onCleanup(() => { disposed = true; });

  async function resume() {
    const current = job();
    if (!current || !matches() || !begin()) return;
    setError("");
    const session = sessionId();
    const key = props.cryptoKey;
    const saved = journal.value();
    try {
      const protocol = saved && key ? new SyncProtocol(saved.scope, key, browserJournal(saved.scope)) : undefined;
      const request = outbox.value() ?? (protocol && await fromIntent(protocol, current.id));
      if (!request) throw new Error("Unlock the journal first.");
      const { publishToBrowser } = await import("../sync/browserPublication");
      if (disposed || sessionId() !== session || sessionExpired() || key !== props.cryptoKey ||
          !matches() || job() !== current) return;
      await publishToBrowser(request, protocol);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to check publication.");
    } finally { done(); }
  }

  return <Show when={!outbox.error() && !journal.error()} fallback={<p role="alert">Unable to open the saved publication.</p>}>
    <Show when={outbox.ready() && journal.ready() && job()}>{current => {
      const count = () => {
        const item = current();
        return "entries" in item ? item.entries.length : item.operations.length;
      };
      return <section class="surface space-y-2">
        <h2 class="font-semibold">Saved publication · {getChainConfig(current().chainId).name}</h2>
        <p class="text-sm">{count()} {count() === 1 ? "entry" : "entries"} starting at index {current().startIndex}</p>
        <Show when={matches()} fallback={<p>Switch back to the original wallet to continue.</p>}>
          <div class="flex flex-wrap gap-2">
            <Show when={!current().hash}>
              <Button size="sm" onClick={() => chrome.tabs.create({ url: getDappUrlWithChain(current().chainId) })}>Open website</Button>
            </Show>
            <Button size="sm" disabled={busy()} onClick={resume}>{busy() ? "Checking…" : current().hash ? "Check confirmation" : "Resume"}</Button>
          </div>
        </Show>
        <Show when={error()}><p role="alert" class="text-sm text-red-200">{error()}</p></Show>
      </section>;
    }}</Show>
  </Show>;
}
