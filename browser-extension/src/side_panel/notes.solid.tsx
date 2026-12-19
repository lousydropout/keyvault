/** @jsxImportSource @solidjs/web */
import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import { createActor } from "xstate";
import { editorMachine } from "../machines/credentials.machine";
import { operationMachine } from "../machines/operation.machine";
import { createWorkflow } from "@/components/solidActor";
import { mountSolid } from "@/components/mountSolid";
import { Button, Icon } from "@/components/controls.solid";
import { focusCancel, startPage } from "@/components/panelFocus";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { protectedStore } from "@/sync/browserJournal";
import { appendItem, currentItems } from "@/utils/cloudItems";
import type { CloudItem, Cred } from "@/utils/credentials";
import { sessionExpired, sessionId } from "@/utils/localVault";

type Props = {
  notes?: Pick<CloudItem, "title" | "id" | "timestamp">[];
  ready: boolean;
  error: Error | null;
};

const fieldClass = "flex w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function Notes(props: Props) {
  const [selected, select] = createSignal<CloudItem | "new">();
  const [query, setQuery] = createSignal("");
  const { state, transition } = createWorkflow(createActor(operationMachine));
  const busy = () => state().matches("working");
  const session = sessionId();

  async function open(id: number) {
    if (!transition({ type: "BEGIN" })) return;
    try {
      const note = await protectedStore<Cred[]>(PENDING_CREDS, []).update(rows =>
        currentItems(rows, 4).find(item => item.id === id));
      if (!note || sessionExpired() || session !== sessionId()) throw new Error();
      if (transition({ type: "DONE" })) select(note);
    } catch { transition({ type: "FAILED" }); }
  }

  const matches = () => props.notes?.filter(n => n.title.toLowerCase().includes(query().trim().toLowerCase()));
  return <Show keyed when={selected()} fallback={
    <main class="page">
      <div class="row flex-wrap">
        <h1 ref={startPage} tabindex={-1}>Secure notes</h1>
        <Button size="sm" disabled={!props.ready || busy() || !!props.error} onClick={() => select("new")}><Icon name="plus"/>New note</Button>
      </div>
      <p class="hint">Encrypted with your vault and included in cloud sync and backups. Keep a separate record of where to restore your vault.</p>
      {props.error || state().matches("failed") ? <p role="alert">Couldn’t read the note. Reopen Secure notes to try again.</p> :
        !props.ready || busy() ? <p role="status">Opening notes…</p> :
        !props.notes?.length ? <div class="surface text-center space-y-2 py-6">
          <Icon name="note" size={24} class="mx-auto text-violet-300"/>
          <h2>No notes yet</h2>
          <p class="hint">Try a list of your backup locations or details you want to keep private.</p>
        </div> : <>
          <input class={fieldClass + " h-10"} type="search" aria-label="Search note titles" placeholder="Search note titles"
            value={query()} onInput={e => setQuery(e.currentTarget.value)}/>
          <For each={matches()} fallback={<p class="hint" role="status">No matching notes.</p>}>
            {note => <button class="row surface text-left" onClick={() => open(note.id)}>
              <span class="min-w-0"><strong><bdi>{note.title}</bdi></strong>
                <span class="hint block">{new Date(note.timestamp).toLocaleDateString()}</span></span>
              <Icon name="right"/>
            </button>}
          </For>
        </>}
    </main>
  }>
    {selection => <NoteEditor note={selection === "new" ? undefined : selection}
      close={() => { select(undefined); setQuery(""); }}/>}
  </Show>;
}

function NoteEditor(props: { note?: CloudItem; close: () => void }) {
  const note = untrack(() => props.note);
  const [title, setTitle] = createSignal(note?.title ?? "");
  const [body, setBody] = createSignal(note?.body ?? "");
  const session = sessionId();
  const { state, transition } = createWorkflow(createActor(editorMachine));
  const confirm = () => state().matches("confirm") || state().matches("deleting");
  const busy = () => !state().matches("editing") && !state().matches("confirm");
  const [failed, setFailed] = createSignal(false);
  let review!: HTMLElement;
  let cancelButton!: HTMLButtonElement;
  let deleteButton!: HTMLButtonElement;
  let returning = false;
  createEffect(confirm, visible => {
    if (visible) focusCancel(cancelButton, review);
    else if (returning) deleteButton.focus();
    returning = false;
  });
  function cancelDelete() {
    if (!busy()) returning = transition({ type: "BACK" });
  }
  async function save(remove: boolean) {
    const values = { title: title().trim(), body: body() };
    if (remove) {
      if (!transition({ type: "CONFIRM" })) return;
    } else {
      if (!transition({ type: "SAVE", valid: !!values.title && !!values.body.trim() })) return;
      transition({ type: "PREPARED" });
    }
    try {
      await protectedStore<Cred[]>(PENDING_CREDS, []).update(rows => {
        if (sessionExpired() || session !== sessionId()) throw new Error();
        appendItem(rows, 4, note, remove ? undefined : values);
      });
      transition({ type: "SAVED" });
      props.close();
    } catch { transition({ type: "FAILED" }); setFailed(true); }
  }
  return <form class="page" autocomplete="off" onSubmit={event => {
    event.preventDefault();
    if (!confirm()) void save(false);
  }}>
    <button type="button" class="text-action flex gap-2 items-center" disabled={busy()} onClick={() => props.close()}>
      <Icon name="back" size={16}/>All notes
    </button>
    <h1 ref={startPage} tabindex={-1}>{note ? "Edit note" : "New note"}</h1>
    <label class="field">Title
      <input class={fieldClass + " h-10"} value={title()} maxlength={120} required spellcheck={false} disabled={busy()}
        onInput={e => setTitle(e.currentTarget.value)}/>
    </label>
    <label class="field">Note
      <textarea class={fieldClass} rows={10} required value={body()} maxlength={32768} disabled={busy()}
        autocorrect="off" spellcheck={false} onInput={e => setBody(e.currentTarget.value)}/>
    </label>
    <p class="hint">Save before leaving. Unsaved text is cleared on lock.</p>
    {failed() && <p role="alert">Couldn’t save. Check for a newer version or available storage. Your edits are still here.</p>}
    {confirm() ? <section ref={node => { review = node; }} class="surface space-y-3 scroll-mb-2"
      aria-label="Delete this note?" onKeyDown={event => { if (event.key === "Escape") cancelDelete(); }}>
      <h2>Delete this note?</h2>
      <p id="note-delete-warning" class="hint">Earlier versions may remain in encrypted history and backups.</p>
      <div class="row max-[280px]:flex-col max-[280px]:items-stretch">
        <Button ref={node => { cancelButton = node; }} aria-describedby="note-delete-warning" type="button" disabled={busy()} variant="outline" onClick={cancelDelete}>Cancel</Button>
        <Button type="button" aria-describedby="note-delete-warning" disabled={busy()} variant="destructive" onClick={() => save(true)}>Confirm delete</Button>
      </div>
    </section> : <>
      <Button type="submit" disabled={busy() || !title().trim() || !body().trim() ||
        (title() === note?.title && body() === note?.body)}>Save note</Button>
      {note && <button type="button" ref={node => { deleteButton = node; }} disabled={busy()} class="text-rose-300 text-sm" onClick={() => transition({ type: "DELETE" })}>Delete note</button>}
    </>}
  </form>;
}

export const mountNotes = mountSolid<Props>(props => <Notes {...props()} />);
