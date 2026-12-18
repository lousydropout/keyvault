import { useOperation } from "../hooks/useOperation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { KEYPAIRS, PENDING_CREDS } from "@/constants/hookVariables";
import { useStoreSelection } from "@/hooks/useBrowserStore";
import { protectedStore } from "@/sync/browserJournal";
import { currentContact, displayFingerprint, localContacts, phonebook, type Contact } from "@/utils/contacts";
import type { Cred, KeypairCred } from "@/utils/credentials";
import { detectionField, sessionExpired, sessionId } from "@/utils/localVault";
import { importPublicKey } from "@/utils/openpgp";
import { decryptBlock, inspect, type Page, type Snapshot } from "@/utils/pageMessages";

const verified = (rows: Cred[]) => {
  const contacts = phonebook(rows);
  const counts = new Map<string, number>();
  for (const { row } of contacts) counts.set(row.address, (counts.get(row.address) ?? 0) + 1);
  return contacts.filter(c => c.trust === "verified" && counts.get(c.row.address) === 1);
};
const publicKey = (pairs: KeypairCred[]) => pairs.at(-1)?.publicKey;
const select = "w-full rounded-lg border border-input bg-background p-2 h-10";

export function ReviewMessages({ page, snapshot, github }: { page: Page; snapshot: Snapshot; github?: boolean }) {
  const field = github ? PENDING_CREDS : localContacts;
  const [senders, , ready, error] = useStoreSelection(field, [], verified);
  const [key, , keysReady, keyError] = useStoreSelection(KEYPAIRS, [], publicKey);
  const [index, choose] = useState(0);
  const [fingerprint, setFingerprint] = useState("");
  const sender = senders?.find(c => c.row.address === fingerprint);

  if (error || keyError) return <p role="alert">Unable to check message keys.</p>;
  if (!ready || !keysReady) return <p role="status">Checking keys…</p>;
  if (!key) return <p className="hint">Set up your own key in Tools → Message keys first.</p>;
  if (!senders?.length) return <p className="hint">Verify the sender’s fingerprint in Tools → Contacts first.</p>;
  return <>
    {snapshot.count > 1 && <label className="field">Message in page order
      <select className={select} value={index} onChange={e => choose(Number(e.target.value))}>
        {Array.from({ length: snapshot.count }, (_, i) => <option key={i} value={i}>Message {i + 1}</option>)}
      </select>
    </label>}
    <label className="field">Expected sender
      <select className={select} value={sender ? fingerprint : ""} onChange={e => setFingerprint(e.target.value)}>
        <option value="">Choose a verified contact</option>
        {senders.map(({ row }) => <option key={row.id} value={row.address}>{row.name} · {row.address.slice(-8).toUpperCase()}</option>)}
      </select>
    </label>
    {sender && <ReadBlock key={[sender.row.id, sender.row.timestamp, index, key].join("/")}
      sender={sender} field={field} ownKey={key} page={page} revision={snapshot.revision} index={index}/>}
  </>;
}

function ReadBlock({ sender, field, ownKey, page, revision, index }: {
  sender: Contact; field: string; ownKey: string; page: Page; revision: string; index: number;
}) {
  const [recipient, setRecipient] = useState("");
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const [result, setResult] = useState<string>();
  const request = useRef<AbortController>();
  useEffect(() => {
    let alive = true;
    void importPublicKey(ownKey).then(key => {
      if (alive) setRecipient(key.getFingerprint());
    }).catch(() => { if (alive) setError("Unable to read your public key."); });
    return () => { alive = false; request.current?.abort(); };
  }, [ownKey]);

  async function read() {
    if (!recipient || !begin()) return;
    const controller = new AbortController();
    request.current = controller;
    function check() {
      if (controller.signal.aborted || sessionId() !== page.session || sessionExpired()) throw new Error();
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
      const pair = await pairs.update(rows => rows.at(-1));
      check();
      if (!pair || pair.publicKey !== ownKey) throw new Error();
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
    <p className="hint">Sender fingerprint</p>
    <code className="block text-sm">{displayFingerprint(sender.row.address)}</code>
    <p className="hint">Your recipient fingerprint</p>
    <code className="block text-sm">{displayFingerprint(recipient)}</code>
    {error && <p role="alert">{error}</p>}
    {result === undefined ? <Button className="w-full" disabled={!recipient || busy} onClick={read}>
      {busy ? "Verifying…" : "Decrypt and verify"}
    </Button> : <>
      <h2>Verified message from <bdi>{sender.row.name}</bdi></h2>
      <pre className="whitespace-pre-wrap break-all text-sm" dir="auto">{result}</pre>
      <Button variant="outline" className="w-full" onClick={() => setResult(undefined)}>Clear message</Button>
    </>}
  </>;
}
