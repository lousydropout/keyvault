import { useOperation } from "../hooks/useOperation";
import { useState } from "react";
import { useBrowserStoreLocal } from "../hooks/useBrowserStore";
import { getChainConfig, getDappUrlWithChain } from "../constants/chains";
import { PUBKEY } from "../constants/hookVariables";
import { browserJournal } from "../sync/browserJournal";
import { fromIntent, type Outbox } from "../sync/publication";
import { SyncProtocol, type Journal } from "../sync/protocol";
import { Button } from "./ui/button";

export function PublicationRecovery({ cryptoKey }: { cryptoKey: CryptoKey | null }) {
  const [outbox, , loaded, failure] = useBrowserStoreLocal<Outbox>("publicationV1", {});
  const [journal] = useBrowserStoreLocal<Journal | null>("syncJournalV1", null);
  const [wallet] = useBrowserStoreLocal<string>(PUBKEY, "");
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const pending = outbox.pending;
  const intent = journal?.intents.find(i => pending ? i.id === pending.intentId :
    !i.block && i.startIndex !== undefined && i.wallet === wallet.toLowerCase());
  const job = pending ?? intent;
  if (failure) return <p role="alert">Unable to open the saved publication.</p>;
  if (!loaded || !job) return null;
  const count = pending?.entries.length ?? intent!.operations.length;
  const matches = job.wallet.toLowerCase() === wallet.toLowerCase();

  async function resume() {
    if (!job || !matches) return;
    if (!begin()) return;
    setError("");
    try {
      const protocol = journal && cryptoKey
        ? new SyncProtocol(journal.scope, cryptoKey, browserJournal(journal.scope)) : undefined;
      const request = pending ?? (protocol && await fromIntent(protocol, job.id));
      if (!request) throw new Error("Unlock the journal first.");
      const { publishToBrowser } = await import("../sync/browserPublication");
      await publishToBrowser(request, protocol);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to check publication.");
    } finally { done(); }
  }
  return <section className="surface space-y-2">
    <h2 className="font-semibold">Saved publication · {getChainConfig(job.chainId).name}</h2>
    <p className="text-sm">{count} {count === 1 ? "entry" : "entries"} starting at index {job.startIndex}</p>
    {!matches ? <p>Switch back to the original wallet to continue.</p> :
      <div className="flex flex-wrap gap-2">
        {!job.hash && <Button size="sm" onClick={() => chrome.tabs.create({ url: getDappUrlWithChain(job.chainId) })}>Open website</Button>}
        <Button size="sm" disabled={busy} onClick={resume}>{busy ? "Checking…" : job.hash ? "Check confirmation" : "Resume"}</Button>
      </div>}
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
  </section>;
}
