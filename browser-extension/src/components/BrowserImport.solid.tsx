/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js";
import { mountSolid } from "./mountSolid";
import { createActor } from "xstate";
import { createActorSnapshot } from "./solidActor";
import { browserImportMachine } from "@/machines/browserImport.machine";
import { buttonVariants } from "./ui/buttonVariants";
import {
  canUpdate, decision, ImportChanged, planBrowserImport, previewBrowserImport, readBrowserCsv, totals,
  type Decision, type Decisions, type PreviewRow,
} from "@/utils/browserImport";
import { CsvError } from "@/utils/csvRecords";
import type { PasswordAdditionCred as Login } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { sessionExpired, sessionId } from "@/utils/localVault";

export type ImportProps = {
  readLogins: () => Promise<Login[]>;
  github?: { provider?: string; repo: string; status: string };
  close: () => void;
};
type Counts = ReturnType<typeof totals>;
const steps = { choose: "Step 1 of 3", preview: "Step 2 of 3", confirm: "Step 3 of 3", done: "Browser passwords" };
const titles = { choose: "Import passwords", preview: "Preview logins", confirm: "Confirm import", done: "Import complete" };
const filters = { new: "New", conflict: "Conflicts", duplicate: "Duplicates", skipped: "Skipped" };
const kinds = Object.keys(filters) as PreviewRow["kind"][];
const perPage = 10;

const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });
const small = buttonVariants({ variant: "outline", size: "sm" });

function Destination(props: Pick<ImportProps, "github">) {
  return <div class="surface space-y-1">
    <h2>{props.github ? (props.github.provider ?? "GitHub") + " · " + props.github.repo : "Wallet vault"}</h2>
    <p class="hint">{props.github
      ? "After confirmation, Keyvault saves locally and syncs encrypted changes when connected."
      : "After confirmation, changes enter your local queue. Publishing to a blockchain requires your wallet."}</p>
  </div>;
}

function ImportAction(props: { busy: boolean; error?: string; onClick: () => void; label: string; progress: string }) {
  let button!: HTMLButtonElement;
  let scrollAtStart: number;
  // Measure after the previous error disappears. Removing it at the bottom
  // of the page can itself change the scroll position during a retry.
  createEffect(() => props.busy, pending => {
    if (pending) scrollAtStart = window.scrollY;
  });
  return <>
    {/* Moving focus or changing its accessible name can interrupt the error.
        Keep the action stable and report progress separately. */}
    <button ref={node => { button = node; }} class={primary} aria-label={props.label}
      aria-disabled={props.busy ? "true" : undefined}
      onClick={() => { if (!props.busy) props.onClick(); }}
      aria-details={props.error ? "import-error" : undefined}>{props.busy ? props.progress : props.label}</button>
    <span role="status" class="sr-only">{props.busy ? props.progress : ""}</span>
    {/* The alert speaks the error. Changing the focused button's description
        as well can make Orca read it twice. */}
    {props.error && <p id="import-error" role="alert" class="scroll-mb-2" ref={message => queueMicrotask(() => {
      if (!message.isConnected || !document.hasFocus() || window.scrollY !== scrollAtStart) return;
      if (document.activeElement === document.body) button.focus({ preventScroll: true });
      if (document.activeElement === button) message.scrollIntoView?.({ block: "nearest" });
    })}>{props.error}</p>}
  </>;
}

function Choose(props: { load: (file: File) => void; busy: boolean; error?: string }) {
  const [browser, setBrowser] = createSignal("Chrome");
  const [message, setMessage] = createSignal("");
  const address = () => browser().toLowerCase() + "://password-manager/settings";
  let input!: HTMLInputElement;
  createEffect(message, status => {
    if (!status) return;
    const timer = setTimeout(() => setMessage(""), 1800);
    return () => clearTimeout(timer);
  });
  async function copy() {
    try {
      await navigator.clipboard.writeText(address());
      setMessage("Copied");
    } catch { setMessage("Copy failed"); }
  }
  return <>
    <div class="segments" role="group" aria-label="Export instructions">
      {["Chrome", "Brave"].map(name => <button onClick={() => { setBrowser(name); setMessage(""); }}
        aria-pressed={browser() === name ? "true" : "false"}>{name}</button>)}
    </div>
    <div class="space-y-2">
      <p>1. Paste this address into a new {browser()} tab.</p>
      <div class="surface row p-2">
        <code class="text-xs pl-1">{address()}</code>
        <button type="button" class="text-action shrink-0" aria-label="Copy settings address" onClick={copy}>
          <span role="status">{message() || "Copy"}</span>
        </button>
      </div>
      <p>2. Under <strong>Export passwords</strong>, choose <strong>Download file</strong>.</p>
      <p>3. Return here and choose the CSV to preview it locally. Passkeys and authenticator keys stay out of this import.</p>
    </div>
    <p class="text-amber-200 text-[13px]">The CSV exposes your passwords. Keep it outside cloud storage and delete it after importing.</p>
    <input ref={node => { input = node; }} class="hidden" aria-label="Browser password CSV" type="file" accept=".csv,text/csv"
      disabled={props.busy} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) props.load(file);
      }} />
    <ImportAction busy={props.busy} error={props.error} onClick={() => input.click()} label="Choose CSV" progress="Reading…" />
    <p class="hint text-center">UTF-8 CSV · Up to 4 MiB and 10,000 logins</p>
  </>;
}

// These labels are immutable. Avoid a reactive text cache holding account
// metadata after the preview closes while the browser releases detached controls.
function previewLabel(value: string) {
  const label = document.createElement("bdi");
  label.textContent = value;
  onCleanup(() => { label.textContent = ""; });
  return label;
}

function Secret(props: { label: string; password: string; note: string }) {
  const [visible, reveal] = createSignal(false);
  const action = () => (visible() ? "Hide " : "Show ") + props.label.toLowerCase() + " details";
  createEffect(visible, shown => {
    if (!shown) return;
    const hide = () => reveal(false);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  });
  return <div>
    <div class="flex items-center gap-2">
      <span class="hint">{props.label}</span>
      <bdi class="min-w-0 flex-1 font-mono whitespace-pre-wrap">{!props.password ? "No password" : visible() ? props.password : "••••••••"}</bdi>
      <button type="button" class="icon-button" title={action()} aria-label={action()}
        onMouseDown={event => event.preventDefault()} onClick={() => reveal(value => !value)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>
          {visible() && <path d="M3 3L21 21"/>}
        </svg>
      </button>
    </div>
    {visible() && props.note && <p class="hint whitespace-pre-wrap"><bdi>{props.note}</bdi></p>}
  </div>;
}

function RecordCard(props: {
  row: PreviewRow; choice: Decision; choose: (value: Decision) => void; targets: Set<number>;
}) {
  // Each card is keyed by its immutable preview row. Choices can change.
  const row = untrack(() => props.row);
  if (row.kind === "skipped") return <article class="surface">
    <h2>Line {row.line}</h2><p class="hint">{row.reason}</p>
  </article>;
  const matches = row.matches.filter(saved => canUpdate(row, saved));
  // Detached controls may outlive this card. Their getters use indices so
  // cleanup can drop every reference without changing the wizard's matches.
  onCleanup(() => { matches.length = 0; });
  return <article class="surface space-y-2">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <h2>{previewLabel(row.url)}</h2>
        {previewLabel(row.username || "No username")}
      </div>
      <span class="hint shrink-0">Line {row.line}</span>
    </div>
    {row.href.startsWith("http:") && <p class="text-amber-200 text-xs">HTTP only · No automatic fill</p>}
    {row.reason && <p class="hint">{row.reason}</p>}
    {row.kind !== "duplicate" && <Secret label="From file" password={row.password} note={row.note || row.name} />}
    {row.kind === "new" && <label class="flex items-center gap-2">
      <input type="checkbox" checked={props.choice === "add"} onChange={e => props.choose(e.currentTarget.checked ? "add" : "skip")} />
      Import line {row.line}
    </label>}
    {row.kind === "conflict" && <>
      {matches.map((_, i) => <Secret password={matches[i].password} note={matches[i].description}
        label={matches.length === 1 ? "Saved" : "Saved " + (i + 1)} />)}
      <label class="field">Action for line {row.line}
        <select value={String(props.choice)} class="rounded-lg border border-input bg-background p-2 h-10"
          onChange={e => {
            const value = e.currentTarget.value;
            props.choose(value === "add" || value === "skip" ? value : Number(value));
          }}>
          <option value="skip">{row.matches.length ? "Keep saved login" : "Skip this row"}</option>
          {matches.map(({ id }, i) => <option value={id}
            disabled={props.targets.has(id) && id !== props.choice}>
            {matches.length === 1 ? "Update saved login" : "Update saved login " + (i + 1)}
          </option>)}
          <option value="add">{row.matches.length ? "Keep both as separate logins" : "Import as new login"}</option>
        </select>
      </label>
      {typeof props.choice === "number" && <p class="hint">Uses the file password and appends any new note. Saved notes, passkeys and authenticators stay intact.</p>}
    </>}
  </article>;
}

function Preview(props: {
  rows: PreviewRow[]; choices: Decisions; change: (value: Decisions) => void; next: () => void;
}) {
  const rows = untrack(() => props.rows);
  const [kind, setKind] = createSignal<PreviewRow["kind"]>(rows.some(row => row.kind === "conflict") ? "conflict" : rows[0].kind);
  const [query, setQuery] = createSignal("");
  const [page, setPage] = createSignal(0);
  const filtered = createMemo(() => {
    const search = query().trim().toLowerCase();
    return rows.filter(row => row.kind === kind() && (!search || row.kind === "skipped" ||
      row.url.toLowerCase().includes(search) || row.username.toLowerCase().includes(search)));
  });
  const targets = createMemo(() => new Set([...props.choices.values()].filter((id): id is number => typeof id === "number")));
  const counts = createMemo(() => totals(rows, props.choices));
  const pages = () => Math.ceil(filtered().length / perPage);
  const all = () => filtered().every(row => decision(row, props.choices) === "add");
  function move(next: number) {
    setPage(next);
    window.scrollTo(0, 0);
  }
  return <>
    <div role="group" class="grid grid-cols-2 gap-2" aria-label="Filter import">
      {kinds.map(key => {
        const count = rows.filter(row => row.kind === key).length;
        return <button aria-pressed={kind() === key ? "true" : "false"} disabled={!count}
          class={"row rounded-lg border px-3 py-2 text-[13px] " + (kind() === key ? "bg-accent border-violet-400 text-violet-100" : "bg-card")}
          onClick={() => { setKind(key); setPage(0); setQuery(""); }}>
          {filters[key]} <strong>{count}</strong>
        </button>;
      })}
    </div>
    <p class="hint">New logins are selected. Conflicts are skipped unless you choose an action.</p>
    <Show when={kind() !== "skipped" && (!!query() || filtered().length > 1)}>
      <input aria-label="Search preview" placeholder="Search sites or usernames" value={query()}
        class="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm"
        autocomplete="off" spellcheck={false} onInput={e => { setQuery(e.currentTarget.value); setPage(0); }} />
    </Show>
    <Show when={kind() === "new" && filtered().length > 0}>
      <button class="text-action self-start" onClick={() => {
        const result = new Map(props.choices);
        const action = all() ? "skip" : "add";
        for (const row of filtered()) result.set(row.line, action);
        props.change(result);
      }}>{all() ? "Deselect" : "Select"} all ({filtered().length})</button>
    </Show>
    <For each={filtered().slice(page() * perPage, (page() + 1) * perPage)}
      fallback={<p class="hint">No matches in this category.</p>}>
      {row => <RecordCard row={row} choice={decision(row, props.choices)} targets={targets()}
        choose={value => props.change(new Map(props.choices).set(row.line, value))} />}
    </For>
    {pages() > 1 && <div class="row">
      <button class={small} disabled={!page()} onClick={() => move(page() - 1)}>Previous</button>
      <span>{page() + 1} / {pages()}</span>
      <button class={small} disabled={page() + 1 === pages()} onClick={() => move(page() + 1)}>Next</button>
    </div>}
    <div class={"bg-background border-t py-3 space-y-2 " + (filtered().length > 1 ? "sticky bottom-0" : "")}>
      <p class="hint text-center">{counts().added} to add · {counts().updated} to update</p>
      <button class={primary + " w-full"} disabled={!counts().added && !counts().updated} onClick={props.next}>Review changes</button>
    </div>
  </>;
}

function Summary(props: { counts: Counts }) {
  return <div class="surface space-y-2">
    <div class="row">New logins <strong>{props.counts.added}</strong></div>
    <div class="row">Updated logins <strong>{props.counts.updated}</strong></div>
    <div class="row">Skipped rows <strong>{props.counts.skipped}</strong></div>
  </div>;
}

export function Wizard(props: ImportProps) {
  const actor = createActor(browserImportMachine);
  const state = createActorSnapshot(actor);
  const send = actor.send;
  const step = createMemo(() => {
    const phase = state().value;
    return phase === "reading" ? "choose" : phase === "saving" ? "confirm" : phase;
  });
  const [resultVisible, setResultVisible] = createSignal(false);
  const finishing = () => step() === "done" && !resultVisible();
  const busy = () => state().matches("reading") || state().matches("saving") || finishing();
  const [choices, setChoices] = createSignal<Decisions>(new Map());
  // A stale preview returns to the heading. Retryable errors stay by the action.
  const [restarting, setRestarting] = createSignal(false);
  const session = sessionId();
  let rows: PreviewRow[] = [];
  function discardPreview() {
    for (const row of rows) {
      if (row.kind === "skipped") continue;
      row.matches = [];
      row.password = row.note = row.name = "";
      row.username = row.url = row.href = row.account = "";
    }
    rows = [];
  }
  onCleanup(discardPreview);
  let heading!: HTMLHeadingElement;
  const active = () => actor.getSnapshot().status === "active" && sessionId() === session && !sessionExpired();
  createEffect(step, next => {
    window.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
    if (next !== "done") return;
    // Keep the unavailable Confirm button for one frame after focus moves.
    // Removing it in the same update can silence the heading in Orca.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setResultVisible(true));
    });
    return () => cancelAnimationFrame(frame);
  });

  async function load(file: File) {
    if (!active() || !actor.getSnapshot().matches("choose")) return;
    send({ type: "LOAD" });
    setRestarting(false);
    let input;
    try {
      input = await readBrowserCsv(file);
    } catch (cause) {
      if (active()) send({ type: "INVALID", message: cause instanceof CsvError ? cause.message :
        "Could not read this file. Select a browser password CSV." });
      return;
    }
    if (!active()) return;
    try {
      // Only keep matches in the preview. Recheck their revisions at commit.
      const logins = await props.readLogins();
      if (!active()) return;
      rows = previewBrowserImport(input, logins);
      send({ type: "PARSED" });
    } catch {
      if (active()) send({ type: "INVALID", message: "Cannot read saved logins. Reopen the vault." });
    }
  }

  async function save() {
    if (!active() || !actor.getSnapshot().matches("confirm")) return;
    send({ type: "SAVE" });
    try {
      await withCurrentLogins((current, append) => {
        if (!active()) throw new ImportChanged();
        const changes = planBrowserImport(rows, choices(), current);
        for (const change of changes) append(change.next, change.base);
      }, active);
      if (!active()) return;
      send({ type: "SAVED" });
      discardPreview();
      setChoices(new Map());
    } catch (cause) {
      if (!active()) return;
      if (cause instanceof ImportChanged) {
        discardPreview();
        setChoices(new Map());
        setRestarting(true);
        send({ type: "STALE" });
      } else send({ type: "FAILED" });
    }
  }

  return <main class="page">
    <div class="row">
      <span class="hint">{steps[step()]}</span>
      {step() !== "done" && <button class="text-action" disabled={busy()} onClick={() => props.close()}>Cancel import</button>}
    </div>
    <h1 ref={node => { heading = node; }} tabindex={-1} class="focus-visible:ring-0">{titles[step()]}</h1>
    <Show when={step() === "choose"}>
      {restarting() && state().context.error && <p role="alert">{state().context.error}</p>}
      <Destination github={props.github} />
      <Choose load={load} busy={busy()} error={restarting() ? undefined : state().context.error} />
    </Show>
    <Show when={step() === "preview"}>
      <Preview rows={rows} choices={choices()} change={setChoices}
        next={() => send({ type: "REVIEW", counts: totals(rows, choices()) })} />
    </Show>
    <Show when={(step() === "confirm" || finishing()) && state().context.counts}>
      {counts => <>
        <Summary counts={counts()} />
        <Destination github={props.github} />
        <ImportAction busy={busy()} error={state().context.error} onClick={save} label="Confirm import" progress="Saving…" />
        <button class={secondary} disabled={busy()} onClick={() => send({ type: "BACK" })}>Back to preview</button>
      </>}
    </Show>
    <Show when={resultVisible() && state().context.counts}>
      {counts => <>
        <p role="status" class="flex items-center gap-2 text-emerald-300">
          {props.github ? props.github.status : "Saved locally. Open Sync to publish."}
        </p>
        <Summary counts={counts()} />
        <p>Check your logins in Vault. Delete the plaintext CSV and empty the trash.</p>
        <button class={primary} onClick={() => props.close()}>Done</button>
      </>}
    </Show>
  </main>;
}

export const mountBrowserImport = mountSolid<ImportProps>(props => <Wizard {...props()} />);
