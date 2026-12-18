import { useOperation } from "../hooks/useOperation";
import { useWorkflow } from "../hooks/useWorkflow";
import { contactTrustMachine } from "../machines/settings.machine";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, ContactRound, KeyRound, Plus, ShieldCheck, ShieldOff } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { View } from "@/components/header";
import { KEYPAIRS, PENDING_CREDS, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal, useStoreSelection } from "@/hooks/useBrowserStore";
import { protectedStore } from "@/sync/browserJournal";
import { sessionExpired, sessionId } from "@/utils/localVault";
import type { ContactCred, Cred, KeypairCred } from "@/utils/credentials";
import {
  appendContact, changeTrust, currentContact, displayFingerprint, labelValid,
  localContacts, maxKeyBytes, newContact, phonebook, trustLabel, type Contact,
} from "@/utils/contacts";
import { contactMessage, readCertificate } from "@/utils/contactKeys";

type Save = (next: ContactCred, base?: ContactCred) => Promise<void>;

function Fingerprint({ value }: { value: string }) {
  return <div className="space-y-1">
    <p className="hint">Key fingerprint</p>
    <code className="block text-sm text-violet-200 leading-6">{displayFingerprint(value)}</code>
  </div>;
}

function AddContact({ save, existing }: { save: Save; existing: Contact[] }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [candidate, setCandidate] = useState<ContactCred>();
  const [error, setError] = useState("");
  const { busy, begin, done } = useOperation();
  async function review(event: FormEvent) {
    event.preventDefault();
    if (busy || !labelValid(name)) return;
    setError("");
    if (!begin()) return;
    try {
      if (candidate) {
        await save(candidate);
        return;
      }
      const key = await readCertificate(text);
      const fingerprint = key.getFingerprint();
      if (existing.some(item => item.row.address === fingerprint)) {
        setError("This key is already in Contacts. Open the saved contact to review trust.");
        return;
      }
      setCandidate(newContact(name, fingerprint, key.armor()));
    } catch {
      setError(candidate ? "Could not save. Reopen Contacts and check for changes." :
        "Use one valid, unexpired OpenPGP public key with encryption support. Never paste a private key.");
    } finally { done(); }
  }
  return <form className="space-y-4" onSubmit={review} autoComplete="off">
    <h1>Add contact</h1>
    {candidate ? <section className="surface space-y-3">
      <h2><bdi>{candidate.name}</bdi></h2>
      <Fingerprint value={candidate.address}/>
      <p className="hint">This key starts unverified. Compare the fingerprint with your contact before sending.</p>
      <button className="text-action" type="button" disabled={busy} onClick={() => setCandidate(undefined)}>Edit details</button>
    </section> : <>
      <label className="field">Contact name
        <Input required disabled={busy} maxLength={100} value={name} placeholder="Name or alias" onChange={e => setName(e.target.value)}/>
      </label>
      <label className="field">Public key
        <Textarea className="font-mono text-xs" rows={6} spellCheck={false} value={text} disabled={busy}
          placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----" maxLength={maxKeyBytes}
          onChange={e => { setText(e.target.value); setError(""); }}/>
      </label>
      <label className="field">Or choose an armored key file
        <Input type="file" accept=".asc,.txt" disabled={busy} onChange={async event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (!begin()) return;
          setError("");
          try {
            if (file.size > maxKeyBytes) throw new Error();
            setText(await file.text());
          } catch { setText(""); setError("Choose a text file up to 128 KiB."); }
          finally { done(); }
        }}/>
      </label>
    </>}
    {error && <p role="alert">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy || !text.trim() || !labelValid(name)}>
      {busy ? "Working…" : candidate ? "Save contact" : "Review key"}
    </Button>
  </form>;
}

function Conversation({ contact, pair, field }: { contact: Contact; pair: KeypairCred; field: string }) {
  const trusted = contact.trust === "verified";
  const [encrypt, setEncrypt] = useState(trusted);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState("");
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const [session] = useState(sessionId);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !message.trim()) return;
    if (!begin()) return;
    setError("");
    setResult("");
    try {
      const store = protectedStore<Cred[]>(field, []);
      const output = await contactMessage(contact, pair, message, encrypt);
      // A sync or another panel can withdraw trust while encryption is running.
      await store.update(rows => {
        const { unique } = currentContact(rows, contact.row);
        if (!unique || !form.current?.isConnected || sessionId() !== session || sessionExpired()) throw new Error();
        setResult(output);
        setMessage("");
      });
    } catch {
      setError(encrypt ? "Could not encrypt. Check the current contact and key." :
        "Could not decrypt and verify this message. Check the sender and the signed message.");
    } finally { done(); }
  }

  return <form className="space-y-3" ref={form} onSubmit={submit}>
    {trusted && <div className="segments">
      {[true, false].map(mode => <button type="button" key={String(mode)} disabled={busy}
        aria-pressed={encrypt === mode} onClick={() => {
          if (mode === encrypt) return;
          setEncrypt(mode); setMessage(""); setResult(""); setError("");
        }}>{mode ? "Encrypt" : "Decrypt"}</button>)}
    </div>}
    {encrypt ? <p className="hint">Only the recipient can decrypt this copy. Paste the encrypted text into your email or chat.</p> :
      <p className="hint">Paste a signed, encrypted message from this key. The result stays in Keyvault unless you copy it.</p>}
    <label className="field">{encrypt ? "Private message" : "Encrypted message"}
      <Textarea rows={5} disabled={busy} spellCheck={false} autoComplete="off" autoCorrect="off"
        value={message} onChange={e => { setMessage(e.target.value); setResult(""); setError(""); }}/>
    </label>
    {error && <p role="alert">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy || !message.trim()}>
      {busy ? "Working…" : encrypt ? "Sign and encrypt" : "Decrypt and check signature"}
    </Button>
    {result && <div className="surface space-y-2">
      <div className="row"><h2>{encrypt ? "Encrypted message" : trusted ? "Verified message" : "Signature matches this key"}</h2>
        <CopyButton value={result} label="Copy message"/></div>
      {!encrypt && !trusted && <p className="text-amber-200 text-sm">Sender identity is not trusted. Do not rely on this message for recovery.</p>}
      <pre className="text-sm break-all whitespace-pre-wrap" dir="auto">{result}</pre>
      <button type="button" className="text-action" onClick={() => setResult("")}>Clear message</button>
    </div>}
  </form>;
}

function Details({ contact, save, field, pair, duplicate, openKeys }: {
  contact: Contact; save: Save; field: string; pair?: KeypairCred; duplicate: boolean; openKeys: () => void;
}) {
  const [flow, transition] = useWorkflow(contactTrustMachine);
  const action = flow.context.action;
  const busy = flow.matches("saving");
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  const { row, trust, certificate } = contact;
  const verified = trust === "verified";
  async function confirm() {
    if (!action || !transition({ type: "CONFIRM", checked })) return;
    try {
      if (action === "verify") {
        if (!checked) throw new Error();
        await readCertificate(certificate, row.address);
      }
      await save(changeTrust(row, action === "verify" ? "verified" : action === "delete" ? "deleted" : "untrusted"), row);
      transition({ type: "DONE" });
    } catch { transition({ type: "FAILED" }); setError("Could not update this contact. Check its key and reopen Contacts."); }
  }
  return <>
    <section className="surface space-y-3">
      <h1><bdi>{row.name}</bdi></h1>
      <div className={"flex gap-1.5 items-center text-sm " + (verified ? "text-emerald-300" : "text-amber-200")}>
        {verified ? <ShieldCheck size={16}/> : <ShieldOff size={16}/>}{trustLabel[trust]}
      </div>
      <Fingerprint value={row.address}/>
      <CopyButton value={certificate} label="Copy contact public key" text="Copy public key"/>
      {!verified && <p className="hint">Sending is blocked. You can still check signatures on earlier messages.</p>}
      {duplicate && <p role="alert">The same key appears more than once. Remove the duplicate before messaging.</p>}
      {action ? <div className="space-y-3 border-t pt-3">
        {action === "verify" ? <>
          <p>Compare every group above with your contact in person or on a call you trust.</p>
          <label className="flex gap-2 items-start">
            <input type="checkbox" checked={checked} className="shrink-0 mt-1" onChange={e => setChecked(e.target.checked)}/>
            I compared the full fingerprint and it matches
          </label>
        </> : <p>{action === "remove"
          ? "Keep the key and block new messages to it. " + (field === localContacts
            ? "This affects only this browser." : "Other devices need to sync before they see this change.")
          : "Remove this contact and its saved key? Earlier encrypted revisions may remain in your vault history."}</p>}
        <Button className="w-full" disabled={busy || (action === "verify" && !checked)} onClick={confirm}>
          {action === "verify" ? "Trust this key" : action === "remove" ? "Confirm removal of trust" : "Confirm delete"}
        </Button>
        <Button className="w-full" variant="ghost" disabled={busy} onClick={() => { transition({ type: "CANCEL" }); setChecked(false); }}>Cancel</Button>
      </div> : <div className="row border-t pt-3">
        <Button variant="outline" disabled={duplicate && !verified} onClick={() => transition({ type: "SELECT", action: verified ? "remove" : "verify" })}>
          {verified ? "Remove trust" : "Verify fingerprint"}
        </Button>
        <button type="button" className="text-sm text-rose-300" onClick={() => transition({ type: "SELECT", action: "delete" })}>Delete contact</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </section>
    {!action && !duplicate && (pair ? <Conversation contact={contact} pair={pair} field={field}/> :
      <Button variant="secondary" onClick={openKeys}>Set up message keys</Button>)}
  </>;
}

const contactsOnly = (rows: Cred[]) => rows.filter(row => row.type === 3);

export default function ContactBook({ github = false, blocked = false }: { github?: boolean; blocked?: boolean }) {
  const field = github ? PENDING_CREDS : localContacts;
  const [rows = [], , ready, failure] = useStoreSelection(field, [], contactsOnly);
  const [pairs, , keysReady, keyFailure] = useBrowserStoreLocal<KeypairCred[]>(KEYPAIRS, []);
  const [, setView] = useBrowserStore<View>(VIEW, "Contacts");
  const [selected, select] = useState<number | "new">();
  const [query, setQuery] = useState("");
  const [session] = useState(sessionId);
  useEffect(() => { window.scrollTo(0, 0); }, [selected]);
  const openKeys = () => void setView("Generate Keypair");
  if (failure || keyFailure) return <main className="page" role="alert">Could not read contacts or message keys.</main>;
  if (!ready || !keysReady) return <main className="page" role="status">Opening contacts…</main>;
  if (blocked) return <main className="page" role="alert">Resolve the contact conflict under Sync before using contacts.</main>;
  let contacts: Contact[];
  try { contacts = phonebook(rows); }
  catch { return <main className="page" role="alert">Contact data is invalid. Messaging is blocked.</main>; }
  const contact = contacts.find(c => c.row.id === selected);
  async function save(next: ContactCred, base?: ContactCred) {
    await protectedStore<Cred[]>(field, []).update(current => {
      if (sessionId() !== session || sessionExpired()) throw new Error();
      appendContact(current, next, base);
    });
    select(next.id);
  }
  const matches = contacts.filter(({ row }) => (row.name + " " + row.address).toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="page">
    {selected === "new" || contact ? <>
      <button className="text-action flex items-center gap-2" onClick={() => select(undefined)}>
        <ArrowLeft size={16}/>All contacts
      </button>
      {contact ? <Details key={contact.row.id + ":" + contact.row.timestamp + ":" + contact.trust}
        contact={contact} field={field} save={save} pair={pairs.at(-1)} openKeys={openKeys}
        duplicate={contacts.some(c => c !== contact && c.row.address === contact.row.address)}/> :
        <AddContact existing={contacts} save={save}/>}
    </> : <>
      <div className="row"><h1>Contacts</h1>
        <Button size="sm" onClick={() => { setQuery(""); select("new"); }}><Plus size={15}/>Add contact</Button>
      </div>
      <p className="hint">{github ? "Encrypted with your synced vault. Search stays on this device." :
        "Encrypted on this browser only. Contacts are excluded from blockchain publication."}</p>
      <button className="text-action flex gap-2 items-center" onClick={openKeys}><KeyRound size={15}/>My message keys</button>
      {contacts.length === 0 ? <div className="surface text-center py-7 space-y-2">
        <ContactRound className="mx-auto text-violet-300" size={28}/>
        <h2>Your private address book</h2>
        <p className="hint">Add someone’s OpenPGP public key to send signed, encrypted messages.</p>
      </div> : <>
        <Input type="search" placeholder="Search contacts" aria-label="Search contacts" value={query} onChange={e => setQuery(e.target.value)}/>
        {!matches.length && <p className="hint">No matching contacts.</p>}
        {matches.map(({ row, trust }) => <button key={row.id} className="surface text-left row" onClick={() => select(row.id)}>
          <span className="min-w-0"><strong><bdi>{row.name}</bdi></strong>
            <span className="hint block">{trustLabel[trust]} · {row.address.slice(-8).toUpperCase()}</span></span>
          <ChevronRight size={16}/>
        </button>)}
      </>}
    </>}
  </main>;
}
