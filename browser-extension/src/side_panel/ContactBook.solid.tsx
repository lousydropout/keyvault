/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { createActor } from "xstate";
import { createOperation, createWorkflow } from "@/components/solidActor";
import { createSelection, createSessionGuard } from "@/components/solidStore";
import { mountSolid } from "@/components/mountSolid";
import { Button, CopyButton, Icon, inputClass, textareaClass } from "@/components/controls.solid";
import { contactTrustMachine } from "@/machines/settings.machine";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import { createPublicKey, readMessagePair, type Navigate } from "./messageKeys";
import type { ContactCred, Cred } from "@/utils/credentials";
import {
  appendContact, changeTrust, currentContact, displayFingerprint, labelValid,
  localContacts, maxKeyBytes, newContact, phonebook, trustLabel, type Contact,
} from "@/utils/contacts";
import { contactMessage, readCertificate } from "@/utils/contactKeys";

type Save = (next: ContactCred, base?: ContactCred) => Promise<void>;

function Fingerprint({ value }: { value: string }) {
  return <div class="space-y-1">
    <p class="hint">Key fingerprint</p>
    <code class="block text-sm text-violet-200 leading-6">{displayFingerprint(value)}</code>
  </div>;
}

function AddContact(props: { save: Save; existing: Contact[] }) {
  const [name, setName] = createSignal("");
  const [text, setText] = createSignal("");
  const [candidate, setCandidate] = createSignal<ContactCred>();
  const [error, setError] = createSignal("");
  const { busy, begin, done } = createOperation();
  const active = createSessionGuard();
  async function review(event: SubmitEvent) {
    event.preventDefault();
    if (busy() || !labelValid(name())) return;
    setError("");
    if (!begin()) return;
    try {
      if (candidate()) {
        await props.save(candidate()!);
        return;
      }
      const key = await readCertificate(text());
      if (!active()) return;
      const fingerprint = key.getFingerprint();
      if (props.existing.some(item => item.row.address === fingerprint)) {
        setError("This key is already in Contacts. Open the saved contact to review trust.");
        return;
      }
      setCandidate(newContact(name(), fingerprint, key.armor()));
    } catch {
      setError(candidate() ? "Could not save. Reopen Contacts and check for changes." :
        "Use one valid, unexpired OpenPGP public key with encryption support. Never paste a private key.");
    } finally { done(); }
  }
  return <form class="space-y-4" onSubmit={review} autocomplete="off">
    <h1>Add contact</h1>
    {candidate() ? <section class="surface space-y-3">
      <h2><bdi>{candidate()!.name}</bdi></h2>
      <Fingerprint value={candidate()!.address}/>
      <p class="hint">This key starts unverified. Compare the fingerprint with your contact before sending.</p>
      <button class="text-action" type="button" disabled={busy()} onClick={() => setCandidate(undefined)}>Edit details</button>
    </section> : <>
      <label class="field">Contact name
        <input class={inputClass} required disabled={busy()} maxlength={100} value={name()} placeholder="Name or alias" onInput={e => setName(e.currentTarget.value)}/>
      </label>
      <label class="field">Public key
        <textarea class={textareaClass + " font-mono text-xs"} rows={6} spellcheck={false} value={text()} disabled={busy()}
          placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----" maxlength={maxKeyBytes}
          onInput={e => { setText(e.currentTarget.value); setError(""); }}/>
      </label>
      <label class="field">Or choose an armored key file
        <input class={inputClass} type="file" accept=".asc,.txt" disabled={busy()} onChange={async event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          if (!begin()) return;
          setError("");
          try {
            if (file.size > maxKeyBytes) throw new Error();
            const armor = await file.text();
            if (active()) setText(armor);
          } catch { setText(""); setError("Choose a text file up to 128 KiB."); }
          finally { done(); }
        }}/>
      </label>
    </>}
    {error() && <p role="alert">{error()}</p>}
    <Button class="w-full" type="submit" disabled={busy() || !text().trim() || !labelValid(name())}>
      {busy() ? "Working…" : candidate() ? "Save contact" : "Review key"}
    </Button>
  </form>;
}

function Conversation({ contact, publicKey, field }: { contact: Contact; publicKey: string; field: string }) {
  const trusted = contact.trust === "verified";
  const [encrypt, setEncrypt] = createSignal(trusted);
  const [message, setMessage] = createSignal("");
  const [result, setResult] = createSignal("");
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const active = createSessionGuard();
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy() || !message().trim()) return;
    if (!begin()) return;
    setError("");
    setResult("");
    try {
      const store = protectedStore<Cred[]>(field, []);
      const pair = await readMessagePair(publicKey, active);
      const output = await contactMessage(contact, pair, message(), encrypt());
      // A sync or another panel can withdraw trust while encryption is running.
      await store.update(rows => {
        const { unique } = currentContact(rows, contact.row);
        if (!unique || !active()) throw new Error();
        setResult(output);
        setMessage("");
      });
    } catch {
      setError(encrypt() ? "Could not encrypt. Check the current contact and key." :
        "Could not decrypt and verify this message. Check the sender and the signed message.");
    } finally { done(); }
  }

  return <form class="space-y-3" onSubmit={submit}>
    {trusted && <div class="segments">
      {[true, false].map(mode => <button type="button" disabled={busy()}
        aria-pressed={encrypt() === mode ? "true" : "false"} onClick={() => {
          if (mode === encrypt()) return;
          setEncrypt(mode); setMessage(""); setResult(""); setError("");
        }}>{mode ? "Encrypt" : "Decrypt"}</button>)}
    </div>}
    {encrypt() ? <p class="hint">Only the recipient can decrypt this copy. Paste the encrypted text into your email or chat.</p> :
      <p class="hint">Paste a signed, encrypted message from this key. The result stays in Keyvault unless you copy it.</p>}
    <label class="field">{encrypt() ? "Private message" : "Encrypted message"}
      <textarea class={textareaClass} rows={5} disabled={busy()} spellcheck={false} autocomplete="off" autocorrect="off"
        value={message()} onInput={e => { setMessage(e.currentTarget.value); setResult(""); setError(""); }}/>
    </label>
    {error() && <p role="alert">{error()}</p>}
    <Button class="w-full" type="submit" disabled={busy() || !message().trim()}>
      {busy() ? "Working…" : encrypt() ? "Sign and encrypt" : "Decrypt and check signature"}
    </Button>
    {result() && <div class="surface space-y-2">
      <div class="row"><h2>{encrypt() ? "Encrypted message" : trusted ? "Verified message" : "Signature matches this key"}</h2>
        <CopyButton value={result()} label="Copy message"/></div>
      {!encrypt() && !trusted && <p class="text-amber-200 text-sm">Sender identity is not trusted. Do not rely on this message for recovery.</p>}
      <pre class="text-sm break-all whitespace-pre-wrap" dir="auto">{result()}</pre>
      <button type="button" class="text-action" onClick={() => setResult("")}>Clear message</button>
    </div>}
  </form>;
}

function Details({ contact, save, field, publicKey, duplicate, openKeys }: {
  contact: Contact; save: Save; field: string; publicKey?: string; duplicate: boolean; openKeys: () => void;
}) {
  const { state: flow, transition } = createWorkflow(createActor(contactTrustMachine));
  const active = createSessionGuard();
  const action = () => flow().context.action;
  const busy = () => flow().matches("saving");
  const [error, setError] = createSignal("");
  const [checked, setChecked] = createSignal(false);
  const { row, trust, certificate } = contact;
  const verified = trust === "verified";
  async function confirm() {
    const choice = action();
    if (!choice || !active() || !transition({ type: "CONFIRM", checked: checked() })) return;
    try {
      if (choice === "verify") {
        if (!checked()) throw new Error();
        await readCertificate(certificate, row.address);
      }
      if (!active()) return;
      await save(changeTrust(row, choice === "verify" ? "verified" : choice === "delete" ? "deleted" : "untrusted"), row);
      transition({ type: "DONE" });
    } catch { transition({ type: "FAILED" }); setError("Could not update this contact. Check its key and reopen Contacts."); }
  }
  return <>
    <section class="surface space-y-3">
      <h1><bdi>{row.name}</bdi></h1>
      <div class={"flex gap-1.5 items-center text-sm " + (verified ? "text-emerald-300" : "text-amber-200")}>
        <Icon name={verified ? "shield" : "untrusted"} size={16}/>{trustLabel[trust]}
      </div>
      <Fingerprint value={row.address}/>
      <CopyButton value={certificate} label="Copy contact public key" text="Copy public key"/>
      {!verified && <p class="hint">Sending is blocked. You can still check signatures on earlier messages.</p>}
      {duplicate && <p role="alert">The same key appears more than once. Remove the duplicate before messaging.</p>}
      {action() ? <div class="space-y-3 border-t pt-3">
        {action() === "verify" ? <>
          <p>Compare every group above with your contact in person or on a call you trust.</p>
          <label class="flex gap-2 items-start">
            <input type="checkbox" checked={checked()} class="shrink-0 mt-1" onChange={e => setChecked(e.currentTarget.checked)}/>
            I compared the full fingerprint and it matches
          </label>
        </> : <p>{action() === "remove"
          ? "Keep the key and block new messages to it. " + (field === localContacts
            ? "This affects only this browser." : "Other devices need to sync before they see this change.")
          : "Remove this contact and its saved key? Earlier encrypted revisions may remain in your vault history."}</p>}
        <Button class="w-full" disabled={busy() || (action() === "verify" && !checked())} onClick={confirm}>
          {action() === "verify" ? "Trust this key" : action() === "remove" ? "Confirm removal of trust" : "Confirm delete"}
        </Button>
        <Button class="w-full" variant="ghost" disabled={busy()} onClick={() => { transition({ type: "CANCEL" }); setChecked(false); }}>Cancel</Button>
      </div> : <div class="row border-t pt-3">
        <Button variant="outline" disabled={duplicate && !verified} onClick={() => transition({ type: "SELECT", action: verified ? "remove" : "verify" })}>
          {verified ? "Remove trust" : "Verify fingerprint"}
        </Button>
        <button type="button" class="text-sm text-rose-300" onClick={() => transition({ type: "SELECT", action: "delete" })}>Delete contact</button>
      </div>}
      {error() && <p role="alert">{error()}</p>}
    </section>
    {!action() && !duplicate && (publicKey ? <Conversation contact={contact} publicKey={publicKey} field={field}/> :
      <Button variant="secondary" onClick={openKeys}>Set up message keys</Button>)}
  </>;
}

type Props = { github?: boolean; blocked?: boolean; navigate: Navigate };

export function ContactBook(props: Props) {
  const field = untrack(() => props.github ? PENDING_CREDS : localContacts);
  const book = createSelection(field, [] as Cred[], phonebook);
  const key = createPublicKey();
  const active = createSessionGuard();
  const [selected, select] = createSignal<number | "new">();
  const [query, setQuery] = createSignal("");
  createEffect(selected, () => { window.scrollTo(0, 0); });
  const openKeys = () => props.navigate("Generate Keypair");
  const contacts = () => book.value() ?? [];
  const contact = createMemo(() => contacts().find(c => c.row.id === selected()));
  const duplicate = () => contacts().some(c => c !== contact() && c.row.address === contact()?.row.address);
  const matches = createMemo(() => {
    const term = query().trim().toLowerCase();
    return contacts().filter(({ row }) => (row.name + " " + row.address).toLowerCase().includes(term));
  });
  // Preserve drafts across unrelated syncs. Any change to the participants
  // or their trust must discard the old form and its pending results.
  const revision = createMemo(() => {
    const item = contact();
    return item && JSON.stringify([item.row, duplicate(), key.value()]);
  });
  async function save(next: ContactCred, base?: ContactCred) {
    const from = selected();
    await protectedStore<Cred[]>(field, []).update(current => {
      if (!active() || props.blocked || selected() !== from) throw new Error();
      appendContact(current, next, base);
    });
    if (active() && selected() === from) select(next.id);
  }

  return <main class="page">
    {book.error() || key.error() ? <p role="alert">Could not read contacts or message keys.</p> :
      !book.ready() || !key.ready() ? <p role="status">Opening contacts…</p> :
      props.blocked ? <p role="alert">Resolve the contact conflict under Sync before using contacts.</p> :
      selected() === "new" || contact() ? <>
        <button class="text-action flex items-center gap-2" onClick={() => select(undefined)}>
          <Icon name="back" size={16}/>All contacts
        </button>
        <Show keyed when={revision()} fallback={<AddContact existing={contacts()} save={save}/>}>
          {version => version && <Details contact={contact()!} field={field} save={save} publicKey={key.value()}
            openKeys={openKeys} duplicate={duplicate()}/>}
        </Show>
      </> : <>
        <div class="row"><h1>Contacts</h1>
          <Button size="sm" onClick={() => { setQuery(""); select("new"); }}><Icon name="plus" size={15}/>Add contact</Button>
        </div>
        <p class="hint">{props.github ? "Encrypted with your synced vault. Search stays on this device." :
          "Encrypted on this browser only. Contacts are excluded from blockchain publication."}</p>
        <button class="text-action flex gap-2 items-center" onClick={openKeys}><Icon name="key" size={15}/>My message keys</button>
        {!contacts().length ? <div class="surface text-center py-7 space-y-2">
          <Icon name="user" class="mx-auto text-violet-300" size={28}/>
          <h2>Your private address book</h2>
          <p class="hint">Add someone’s OpenPGP public key to send signed, encrypted messages.</p>
        </div> : <>
          <input class={inputClass} type="search" placeholder="Search contacts" aria-label="Search contacts"
            value={query()} onInput={e => setQuery(e.currentTarget.value)}/>
          {!matches().length && <p class="hint">No matching contacts.</p>}
          <For each={matches()}>{({ row, trust }) => <button class="surface text-left row" onClick={() => select(row.id)}>
            <span class="min-w-0"><strong><bdi>{row.name}</bdi></strong>
              <span class="hint block">{trustLabel[trust]} · {row.address.slice(-8).toUpperCase()}</span></span>
            <Icon name="right" size={16}/>
          </button>}</For>
        </>}
      </>}
  </main>;
}

export const mountContacts = mountSolid<Props>(props => <ContactBook {...props()}/>);
