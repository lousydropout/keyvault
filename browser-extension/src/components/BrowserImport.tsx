import { useMachine } from "@xstate/react";
import { browserImportMachine } from "@/machines/browserImport.machine";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, FileUp, ShieldAlert } from "lucide-react";
import {
  canUpdate, decision, ImportChanged, planBrowserImport, previewBrowserImport, readBrowserCsv, totals,
  type Decision, type Decisions, type PreviewRow,
} from "@/utils/browserImport";
import { CsvError } from "@/utils/csvRecords";
import type { PasswordAdditionCred as Login } from "@/utils/credentials";
import { withCurrentLogins } from "@/utils/loginStore";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { CopyButton } from "./CopyButton";
import { useSecretVisibility } from "./SecretInput";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Props = {
  logins: Login[];
  github?: { provider?: string; repo: string; status: string };
  close: () => void;
};
type Counts = ReturnType<typeof totals>;
const titles = { choose: "Import passwords", preview: "Preview logins", confirm: "Confirm import", done: "Import complete" };
const filters = { new: "New", conflict: "Conflicts", duplicate: "Duplicates", skipped: "Skipped" };
const kinds = Object.keys(filters) as PreviewRow["kind"][];
const perPage = 10;

function Destination({ github }: Pick<Props, "github">) {
  return <div className="surface space-y-1">
    <h2>{github ? (github.provider ?? "GitHub") + " · " + github.repo : "Wallet vault"}</h2>
    <p className="hint">{github
      ? "After confirmation, Keyvault saves locally and syncs encrypted changes when connected."
      : "After confirmation, changes enter your local queue. Publishing to a blockchain requires your wallet."}</p>
  </div>;
}

function Choose({ load, busy }: { load: (file: File) => void; busy: boolean }) {
  const [browser, setBrowser] = useState("Chrome");
  const input = useRef<HTMLInputElement>(null);
  const address = browser.toLowerCase() + "://password-manager/settings";
  return <>
    <div className="segments" role="group" aria-label="Export instructions">
      {["Chrome", "Brave"].map(name => <button key={name} onClick={() => setBrowser(name)}
        aria-pressed={browser === name}>{name}</button>)}
    </div>
    <div className="space-y-2">
      <p>1. Paste this address into a new {browser} tab.</p>
      <div className="surface row p-2">
        <code className="text-xs pl-1">{address}</code>
        <CopyButton label="Copy settings address" value={address} />
      </div>
      <p>2. Under <strong>Export passwords</strong>, choose <strong>Download file</strong>.</p>
      <p>3. Return here and choose the CSV to preview it locally. Passkeys and authenticator keys stay out of this import.</p>
    </div>
    <div className="flex items-start gap-2 text-amber-200 text-[13px]">
      <ShieldAlert size={17} />The CSV exposes your passwords. Keep it outside cloud storage and delete it after importing.
    </div>
    <input ref={input} className="hidden" aria-label="Browser password CSV" type="file" accept=".csv,text/csv"
      disabled={busy} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) load(file);
      }} />
    <Button disabled={busy} onClick={() => input.current?.click()}><FileUp size={16} />{busy ? "Reading…" : "Choose CSV"}</Button>
    <p className="hint text-center">UTF-8 CSV · Up to 4 MiB and 10,000 logins</p>
  </>;
}

function Secret({ label, password, note }: { label: string; password: string; note: string }) {
  const { visible, toggle } = useSecretVisibility(label + " details");
  return <div>
    <div className="flex items-center gap-2">
      <span className="hint">{label}</span>
      <bdi className="min-w-0 flex-1 font-mono whitespace-pre-wrap">{!password ? "No password" : visible ? password : "••••••••"}</bdi>
      {toggle}
    </div>
    {visible && note && <p className="hint whitespace-pre-wrap"><bdi>{note}</bdi></p>}
  </div>;
}

function RecordCard({ row, choice, choose, targets }: {
  row: PreviewRow; choice: Decision; choose: (value: Decision) => void; targets: Set<number>;
}) {
  if (row.kind === "skipped") return <article className="surface">
    <h2>Line {row.line}</h2><p className="hint">{row.reason}</p>
  </article>;
  const matches = row.matches.filter(saved => canUpdate(row, saved));
  return <article className="surface space-y-2">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h2><bdi>{row.url}</bdi></h2>
        <bdi>{row.username || "No username"}</bdi>
      </div>
      <span className="hint shrink-0">Line {row.line}</span>
    </div>
    {row.href.startsWith("http:") && <p className="text-amber-200 text-xs">HTTP only · No automatic fill</p>}
    {row.reason && <p className="hint">{row.reason}</p>}
    {row.kind !== "duplicate" && <Secret label="From file" password={row.password} note={row.note || row.name} />}
    {row.kind === "new" && <label className="flex items-center gap-2">
      <input type="checkbox" checked={choice === "add"} onChange={e => choose(e.target.checked ? "add" : "skip")} />
      Import line {row.line}
    </label>}
    {row.kind === "conflict" && <>
      {matches.map((saved, i) => <Secret key={saved.id} password={saved.password} note={saved.description}
        label={matches.length === 1 ? "Saved" : "Saved " + (i + 1)} />)}
      <label className="field">Action for line {row.line}
        <select value={choice} className="rounded-lg border border-input bg-background p-2 h-10"
          onChange={e => {
            const value = e.target.value;
            choose(value === "add" || value === "skip" ? value : Number(value));
          }}>
          <option value="skip">{row.matches.length ? "Keep saved login" : "Skip this row"}</option>
          {matches.map((saved, i) => <option key={saved.id} value={saved.id}
            disabled={targets.has(saved.id) && saved.id !== choice}>
            {matches.length === 1 ? "Update saved login" : "Update saved login " + (i + 1)}
          </option>)}
          <option value="add">{row.matches.length ? "Keep both as separate logins" : "Import as new login"}</option>
        </select>
      </label>
      {typeof choice === "number" && <p className="hint">Uses the file password and appends any new note. Saved notes, passkeys and authenticators stay intact.</p>}
    </>}
  </article>;
}

function Preview({ rows, choices, change, next }: {
  rows: PreviewRow[]; choices: Decisions; change: (value: Decisions) => void; next: () => void;
}) {
  const [kind, setKind] = useState(() => rows.some(row => row.kind === "conflict") ? "conflict" : rows[0].kind);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const search = query.trim().toLowerCase();
  const filtered = rows.filter(row => row.kind === kind && (!search || row.kind === "skipped" ||
    row.url.toLowerCase().includes(search) || row.username.toLowerCase().includes(search)));
  const targets = new Set([...choices.values()].filter((id): id is number => typeof id === "number"));
  const { added, updated } = totals(rows, choices);
  const pages = Math.ceil(filtered.length / perPage);
  const all = filtered.every(row => decision(row, choices) === "add");
  return <>
    <div role="group" className="grid grid-cols-2 gap-2" aria-label="Filter import">
      {kinds.map(key => {
        const count = rows.filter(row => row.kind === key).length;
        return <button key={key} aria-pressed={kind === key} disabled={!count}
          className={"row rounded-lg border px-3 py-2 text-[13px] " + (kind === key ? "bg-accent border-violet-400 text-violet-100" : "bg-card")}
          onClick={() => { setKind(key); setPage(0); setQuery(""); }}>
          {filters[key]} <strong>{count}</strong>
        </button>;
      })}
    </div>
    <p className="hint">New logins are selected. Conflicts are skipped unless you choose an action.</p>
    {kind !== "skipped" && (query || filtered.length > 1) && <Input aria-label="Search preview" placeholder="Search sites or usernames" value={query}
      autoComplete="off" spellCheck={false} onChange={e => { setQuery(e.target.value); setPage(0); }} />}
    {kind === "new" && filtered.length > 0 && <button className="text-action self-start" onClick={() => {
      const result = new Map(choices);
      for (const row of filtered) result.set(row.line, all ? "skip" : "add");
      change(result);
    }}>{all ? "Deselect" : "Select"} all ({filtered.length})</button>}
    {filtered.length === 0 && <p className="hint">No matches in this category.</p>}
    {filtered.slice(page * perPage, (page + 1) * perPage).map(row =>
      <RecordCard key={row.line} row={row} choice={decision(row, choices)} targets={targets}
        choose={value => change(new Map(choices).set(row.line, value))} />)}
    {pages > 1 && <div className="row">
      <Button size="sm" variant="outline" disabled={!page} onClick={() => { setPage(page - 1); window.scrollTo(0, 0); }}>Previous</Button>
      <span>{page + 1} / {pages}</span>
      <Button size="sm" variant="outline" disabled={page + 1 === pages} onClick={() => { setPage(page + 1); window.scrollTo(0, 0); }}>Next</Button>
    </div>}
    <div className={"bg-background border-t py-3 space-y-2 " + (filtered.length > 1 ? "sticky bottom-0" : "")}>
      <p className="hint text-center">{added} to add · {updated} to update</p>
      <Button className="w-full" disabled={!added && !updated} onClick={next}>Review changes <ArrowRight size={16} /></Button>
    </div>
  </>;
}

function Summary({ counts }: { counts: Counts }) {
  return <div className="surface space-y-2">
    <div className="row">New logins <strong>{counts.added}</strong></div>
    <div className="row">Updated logins <strong>{counts.updated}</strong></div>
    <div className="row">Skipped rows <strong>{counts.skipped}</strong></div>
  </div>;
}

export function BrowserImport({ logins, github, close }: Props) {
  const [state, send, actor] = useMachine(browserImportMachine);
  const { counts: result, error } = state.context;
  const busy = state.matches("reading") || state.matches("saving");
  const step = state.value === "reading" ? "choose" : state.value === "saving" ? "confirm" : state.value;
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [choices, setChoices] = useState<Decisions>(new Map());
  const [session] = useState(sessionId);
  const live = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  const active = () => live.current && sessionId() === session && !sessionExpired();

  async function load(file: File) {
    if (!active() || !actor.getSnapshot().matches("choose")) return;
    send({ type: "LOAD" });
    try {
      const input = await readBrowserCsv(file);
      if (!active()) return;
      setRows(previewBrowserImport(input, logins));
      send({ type: "PARSED" });
    } catch (cause) {
      if (active()) send({ type: "INVALID", message: cause instanceof CsvError ? cause.message :
        "Could not read this file. Select a browser password CSV." });
    }
  }

  async function save() {
    if (!active() || !actor.getSnapshot().matches("confirm")) return;
    send({ type: "SAVE" });
    try {
      await withCurrentLogins((current, append) => {
        if (!active()) throw new ImportChanged();
        const changes = planBrowserImport(rows, choices, current);
        for (const change of changes) append(change.next, change.base);
      });
      if (!active()) return;
      send({ type: "SAVED" });
      setRows([]);
      setChoices(new Map());
    } catch (cause) {
      if (!active()) return;
      if (cause instanceof ImportChanged) {
        setRows([]);
        setChoices(new Map());
        send({ type: "STALE" });
      } else send({ type: "FAILED" });
    }
  }

  return <main className="page">
    <div className="row">
      <span className="hint">{step === "done" ? "Browser passwords" : "Step " + ({ choose: 1, preview: 2, confirm: 3 }[step]) + " of 3"}</span>
      {step !== "done" && <button className="text-action" disabled={busy} onClick={close}>Cancel import</button>}
    </div>
    <h1 ref={heading} tabIndex={-1} className="focus-visible:ring-0">{titles[step]}</h1>
    {error && <p role="alert">{error}</p>}
    {step === "choose" && <>
      <Destination github={github} />
      <Choose load={load} busy={busy} />
    </>}
    {step === "preview" && <Preview rows={rows} choices={choices} change={setChoices} next={() => send({ type: "REVIEW", counts: totals(rows, choices) })} />}
    {step === "confirm" && result && <>
      <Summary counts={result} />
      <Destination github={github} />
      <Button disabled={busy} onClick={save}>{busy ? "Saving…" : "Confirm import"}</Button>
      <Button variant="outline" disabled={busy} onClick={() => send({ type: "BACK" })}>
        <ArrowLeft size={16} />Back to preview
      </Button>
    </>}
    {step === "done" && result && <>
      <p role="status" className="flex items-center gap-2 text-emerald-300"><CheckCircle2 size={18} />
        {github ? github.status : "Saved locally. Open Sync to publish."}
      </p>
      <Summary counts={result} />
      <p>Check your logins in Vault. Delete the plaintext CSV and empty the trash.</p>
      <Button onClick={close}>Done</Button>
    </>}
  </main>;
}
