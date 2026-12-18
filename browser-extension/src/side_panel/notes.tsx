import { useOperation } from "../hooks/useOperation";
import { editorMachine } from "../machines/credentials.machine";
import { useWorkflow } from "../hooks/useWorkflow";
import { useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, FileText, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { useStoreSelection } from "@/hooks/useBrowserStore";
import { protectedStore } from "@/sync/browserJournal";
import { appendItem, currentItems } from "@/utils/cloudItems";
import type { CloudItem, Cred } from "@/utils/credentials";
import { sessionExpired, sessionId } from "@/utils/localVault";

const summaries = (rows: Cred[]) => currentItems(rows, 4)
  .map(({ title, id, timestamp }) => ({ title, id, timestamp }))
  .sort((a, b) => b.timestamp - a.timestamp);

export function Notes() {
  const [notes, , ready, error] = useStoreSelection(PENDING_CREDS, [], summaries);
  const [selected, select] = useState<CloudItem | "new">();
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  const { busy, begin, done } = useOperation();
  async function open(id: number) {
    if (!begin()) return;
    setFailed(false);
    try {
      const note = await protectedStore<Cred[]>(PENDING_CREDS, []).update(rows =>
        currentItems(rows, 4).find(item => item.id === id));
      if (!note || sessionExpired()) throw new Error();
      select(note);
    } catch { setFailed(true); }
    finally { done(); }
  }
  if (selected) return <NoteEditor note={selected === "new" ? undefined : selected}
    close={() => { select(undefined); setQuery(""); setFailed(false); }}/>;
  const matches = notes?.filter(n => n.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="page">
    <div className="row">
      <h1>Secure notes</h1>
      <Button size="sm" disabled={!ready || busy || !!error} onClick={() => select("new")}><Plus size={16}/>New note</Button>
    </div>
    <p className="hint">Encrypted with your vault and included in cloud sync and backups. Keep a separate record of where to restore your vault.</p>
    {error || failed ? <p role="alert">Couldn’t read the note. Reopen Secure notes to try again.</p> :
      !ready || busy ? <p role="status">Opening notes…</p> :
      !notes?.length ? <div className="surface text-center space-y-2 py-6">
        <FileText className="mx-auto text-violet-300"/>
        <h2>No notes yet</h2>
        <p className="hint">Try a list of your backup locations or details you want to keep private.</p>
      </div> : <>
        <Input type="search" aria-label="Search note titles" placeholder="Search note titles" value={query}
          onChange={e => setQuery(e.target.value)}/>
        {!matches?.length && <p className="hint">No matching notes.</p>}
        {matches?.map(note => <button key={note.id} className="row surface text-left" onClick={() => open(note.id)}>
          <span className="min-w-0"><strong><bdi>{note.title}</bdi>
            </strong><span className="hint block">{new Date(note.timestamp).toLocaleDateString()}</span></span>
          <ChevronRight size={16}/>
        </button>)}
      </>}
  </main>;
}

function NoteEditor({ note, close }: { note?: CloudItem; close: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [session] = useState(sessionId);
  const [flow, transition] = useWorkflow(editorMachine);
  const confirm = flow.matches("confirm") || flow.matches("deleting");
  const busy = !flow.matches("editing") && !flow.matches("confirm");
  const [failed, setFailed] = useState(false);
  async function save(remove: boolean) {
    if (remove) {
      if (!transition({ type: "CONFIRM" })) return;
    } else {
      if (!transition({ type: "SAVE", valid: !!title.trim() && !!body.trim() })) return;
      transition({ type: "PREPARED" });
    }
    try {
      await protectedStore<Cred[]>(PENDING_CREDS, []).update(rows => {
        if (sessionExpired() || session !== sessionId()) throw new Error();
        appendItem(rows, 4, note, remove ? undefined : { title: title.trim(), body });
      });
      transition({ type: "SAVED" });
      close();
    } catch { transition({ type: "FAILED" }); setFailed(true); }
  }
  return <form className="page" autoComplete="off" onSubmit={(event: FormEvent) => {
    event.preventDefault();
    if (!confirm) void save(false);
  }}>
    <button type="button" className="text-action flex gap-2 items-center" disabled={busy} onClick={close}>
      <ArrowLeft size={16}/>All notes
    </button>
    <h1>{note ? "Edit note" : "New note"}</h1>
    <label className="field">Title
      <Input value={title} maxLength={120} required spellCheck={false} disabled={busy}
        onChange={e => setTitle(e.target.value)}/>
    </label>
    <label className="field">Note
      <Textarea rows={10} required value={body} maxLength={32768} disabled={busy}
        autoCorrect="off" spellCheck={false} onChange={e => setBody(e.target.value)}/>
    </label>
    <p className="hint">Save before leaving. Unsaved text is cleared on lock.</p>
    {failed && <p role="alert">Couldn’t save. Check for a newer version or available storage. Your edits are still here.</p>}
    {confirm ? <section className="surface space-y-3">
      <h2>Delete this note?</h2>
      <p className="hint">Earlier versions may remain in encrypted history and backups.</p>
      <div className="row">
        <Button type="button" disabled={busy} variant="outline" onClick={() => transition({ type: "BACK" })}>Cancel</Button>
        <Button type="button" disabled={busy} variant="destructive" onClick={() => save(true)}>Confirm delete</Button>
      </div>
    </section> : <>
      <Button type="submit" disabled={busy || !title.trim() || !body.trim() ||
        (title === note?.title && body === note.body)}>Save note</Button>
      {note && <button type="button" disabled={busy} className="text-rose-300 text-sm" onClick={() => transition({ type: "DELETE" })}>Delete note</button>}
    </>}
  </form>;
}
