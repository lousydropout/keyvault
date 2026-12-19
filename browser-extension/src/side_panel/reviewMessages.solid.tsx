/** @jsxImportSource @solidjs/web */
import { createSignal, For, onCleanup, onSettled, Show, untrack } from "solid-js";
import { createOperation } from "@/components/solidActor";
import { createSelection, createSessionGuard } from "@/components/solidStore";
import { Button } from "@/components/controls.solid";
import { KEYPAIRS, PENDING_CREDS } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import { currentContact, displayFingerprint, localContacts, phonebook, type Contact } from "@/utils/contacts";
import type { Cred, KeypairCred } from "@/utils/credentials";
import { detectionField, sessionId } from "@/utils/localVault";
import { importPublicKey } from "@/utils/openpgp";
import { decryptBlock, inspect, type Page } from "@/utils/pageMessages";
import { createPublicKey, readMessagePair } from "./messageKeys";

const verified = (rows: Cred[]) => {
  const contacts = phonebook(rows);
  const counts = new Map<string, number>();
  for (const { row } of contacts) counts.set(row.address, (counts.get(row.address) ?? 0) + 1);
  return contacts.filter(c => c.trust === "verified" && counts.get(c.row.address) === 1);
};
const select = "w-full rounded-lg border border-input bg-background p-2 h-10";

export function ReviewMessages(props: { page: Page; revision: string; count: number; github?: boolean }) {
  const field = untrack(() => props.github ? PENDING_CREDS : localContacts);
  const senders = createSelection(field, [] as Cred[], verified);
  const key = createPublicKey();
  const [index, choose] = createSignal(0);
  const [fingerprint, setFingerprint] = createSignal("");
  const sender = () => senders.value()?.find(c => c.row.address === fingerprint());

  return <>
    {senders.error() || key.error() ? <p role="alert">Unable to check message keys.</p> :
    !senders.ready() || !key.ready() ? <p role="status">Checking keys…</p> :
    !key.value() ? <p class="hint">Set up your own key in Tools → Message keys first.</p> :
    !senders.value()?.length ? <p class="hint">Verify the sender’s fingerprint in Tools → Contacts first.</p> : <>
      {props.count > 1 && <label class="field">Message in page order
        <select class={select} value={String(index())} onChange={e => choose(Number(e.currentTarget.value))}>
          {Array.from({ length: props.count }, (_, i) => <option value={String(i)}>Message {i + 1}</option>)}
        </select>
      </label>}
      <label class="field">Expected sender
        <select class={select} value={sender() ? fingerprint() : ""} onChange={e => setFingerprint(e.currentTarget.value)}>
          <option value="">Choose a verified contact</option>
          <For each={senders.value()}>{({ row }) => <option value={row.address}>{row.name} · {row.address.slice(-8).toUpperCase()}</option>}</For>
        </select>
      </label>
      <Show keyed when={sender() && JSON.stringify([sender()!.row, index(), key.value()])}>{selection => selection &&
        <ReadBlock sender={sender()!} field={field} ownKey={key.value()!} page={props.page} revision={props.revision} index={index()}/>}
      </Show>
    </>}
  </>;
}

function ReadBlock(props: {
  sender: Contact; field: string; ownKey: string; page: Page; revision: string; index: number;
}) {
  const { sender, field, ownKey, page, revision, index } = untrack(() => ({ ...props }));
  const [recipient, setRecipient] = createSignal("");
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const [result, setResult] = createSignal<string>();
  const active = createSessionGuard();
  let request: AbortController | undefined;
  onCleanup(() => request?.abort());
  onSettled(() => {
    void importPublicKey(ownKey).then(key => {
      if (active()) setRecipient(key.getFingerprint());
    }).catch(() => { if (active()) setError("Unable to read your public key."); });
  });

  async function read() {
    if (!recipient() || !begin()) return;
    const controller = new AbortController();
    request = controller;
    function check() {
      if (controller.signal.aborted || sessionId() !== page.session || !active()) throw new Error();
    }
    const contacts = protectedStore<Cred[]>(field, []);
    const pairs = protectedStore<KeypairCred[]>(KEYPAIRS, []);
    const settings = protectedStore<string[]>(detectionField, []);
    function checkSender(rows: Cred[]) {
      check();
      const { contact, unique } = currentContact(rows, sender.row);
      if (!unique || contact.trust !== "verified") throw new Error();
    }
    async function allowed() {
      if (!await settings.update(sites => sites.includes(page.origin))) throw new Error();
      await contacts.update(checkSender);
      check();
    }
    setError("");
    try {
      await allowed();
      const { ciphertext } = await inspect(page, revision, index);
      if (!ciphertext) throw new Error();
      const pair = await readMessagePair(ownKey, active);
      check();
      const text = await decryptBlock(sender, pair, ciphertext, controller.signal);
      check();
      await allowed();
      if (!await pairs.update(rows => rows.at(-1)?.publicKey === ownKey)) throw new Error();
      await inspect(page, revision);
      check();
      setResult(text);
    } catch {
      if (!controller.signal.aborted) setError("Unable to verify this message. Check the page, sender and recipient key.");
    } finally { if (!controller.signal.aborted) done(); }
  }

  return <>
    <p class="hint">Sender fingerprint</p>
    <code class="block text-sm">{displayFingerprint(sender.row.address)}</code>
    <p class="hint">Your recipient fingerprint</p>
    <code class="block text-sm">{displayFingerprint(recipient())}</code>
    {error() && <p role="alert">{error()}</p>}
    {result() === undefined ? <Button class="w-full" disabled={!recipient() || busy()} onClick={read}>
      {busy() ? "Verifying…" : "Decrypt and verify"}
    </Button> : <>
      <h2>Verified message from <bdi>{sender.row.name}</bdi></h2>
      <pre class="whitespace-pre-wrap break-all text-sm" dir="auto">{result()}</pre>
      <Button variant="outline" class="w-full" onClick={() => setResult(undefined)}>Clear message</Button>
    </>}
  </>;
}
