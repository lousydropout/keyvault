import { useMachine } from "@xstate/react";
import { fieldMappingMachine } from "@/machines/fieldMapping.machine";
import { Crosshair, ChevronDown, ListPlus, ScanLine, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { builtin, maxFields, validFields, validTarget, type Detection, type FieldRole,
  type FormField, type Target } from "../../../shared/formFields";
import { activeSite } from "@/utils/activeSite";
import { mappingOrigin } from "@/utils/credentialOrigin";
import { applyDetected, mappingPlan, siteTemplate } from "@/utils/fieldMappings";
import { readLatest } from "@/utils/loginIndex";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/SecretInput";

const kinds = { text: "Text", hidden: "Masked text", checkbox: "Checkbox", select: "Dropdown",
  username: "Username", password: "Password" };
const selectStyle = "w-full min-w-0 rounded-lg border border-input bg-background px-2 h-10";
const attribute = (target: Target) => (["id","name","label","placeholder","autocomplete"] as const)
  .find(key => target[key] !== undefined) ?? "id";

export function useFormFields(url: string, tab: number | undefined, currentOrigin: string | null,
  initial: FormField[] | undefined, creating: boolean) {
  // A removal must not transfer a revealed SecretInput to the next row.
  const [generation, resetInputs] = useState(0);
  const [rows, setRows] = useState(initial ?? []);
  const [suggestion, suggest] = useState<FormField[]>([]);
  const [state, send, actor] = useMachine(fieldMappingMachine);
  const { preview, error, matches } = state.context;
  const busy = !state.matches("editing") && !state.matches("reviewing");
  const [open, setOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const picker = useRef<chrome.runtime.Port>();
  const revision = useRef(0);
  const origin = mappingOrigin(url.trim());
  const [boundOrigin, bind] = useState(origin);
  const changedSite = rows.length > 0 && origin !== boundOrigin;
  const available = !changedSite && !!origin && tab !== undefined && currentOrigin === origin;

  function disconnect() {
    revision.current++;
    picker.current?.disconnect();
    picker.current = undefined;
  }

  function cancel() {
    disconnect();
    send({ type: "RESET" });
  }

  useEffect(() => {
    send({ type: "RESET" });
    return disconnect;
  }, [tab, currentOrigin, origin, send]);

  useEffect(() => {
    suggest([]);
    if (!creating || !origin) return;
    let live = true;
    const timer = setTimeout(() => {
      void readLatest().then(logins => {
        if (live) suggest(siteTemplate(logins, origin));
      }).catch(() => {});
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [origin, creating]);

  useEffect(() => {
    if (!rows.length || !boundOrigin) bind(origin);
  }, [origin, rows.length, boundOrigin]);

  function update(index: number, changes: Partial<FormField>) {
    cancel();
    setRows(previous => previous.map((row, i) => i === index ? { ...row, ...changes } : row));
  }
  function add(role: FieldRole) {
    cancel();
    setRows([...rows, { role, target: {}, fill: true, value: "", label: builtin(role) ? kinds[role] : "" }]);
  }
  const draft = preview ? applyDetected(rows, preview.filter(item => item.selected)) : rows;
  const { specs, labels } = mappingPlan(draft);
  const canTest = available && draft.some(row => row.fill) && draft.every(row => !row.fill || validTarget(row.target));
  async function inspect(index: number | "test" | "detect") {
    const event = { type: index === "test" ? "TEST" : index === "detect" ? "DETECT" : "PICK" } as const;
    if (!available || !actor.getSnapshot().can(event)) return;
    disconnect();
    send(event);
    function fail(message: string) {
      disconnect();
      send({ type: "FAILED", error: message });
    }
    const request = revision.current, session = sessionId();
    const live = () => request === revision.current && session === sessionId() && !sessionExpired();
    async function verify() {
      const active = await activeSite();
      if (!live() || active.origin !== origin || active.id !== tab) throw Error("Changed tab");
    }
    try {
      await verify();
      if (index === "test") {
        const result: unknown = await chrome.tabs.sendMessage(tab, { type: "FROM_EXTENSION",
          action: "checkMappedFields", preview: true, usernameOnly: false, specs, expectedOrigin: origin }, { frameId: 0 });
        await verify();
        if (!Array.isArray(result) || result.length !== specs.length ||
            result.some(value => value !== null && typeof value !== "string"))
          return fail("Couldn’t test fields. Refresh the page and try again.");
        send({ type: "TESTED", matches: result });
        return;
      }
      if (index === "detect") {
        const found: Detection[] = await chrome.tabs.sendMessage(tab, { type: "FROM_EXTENSION",
          action: "detectFields", expectedOrigin: origin }, { frameId: 0 });
        await verify();
        if (!found?.length) return fail("Couldn’t identify one clear sign-in form. Pick fields individually or enter their IDs.");
        const fields = applyDetected(rows, found).slice(rows.length);
        if (!fields.length) return fail("No new fields found. You can test or edit your existing mappings.");
        send({ type: "DETECTED", fields });
        return;
      }
      const port = chrome.tabs.connect(tab, { frameId: 0, name: "keyvault-field-picker" });
      picker.current = port;
      let picked = false;
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (!live() || picked) return;
        fail("Selection ended. Pick a visible field of the right type or enter its ID.");
      });
      const rowIndex = index;
      port.onMessage.addListener(async result => {
        if (!live() || picked) return;
        picked = true;
        try {
          await verify();
          if (!validTarget(result.target)) throw Error("No identifier");
          update(rowIndex, { target: result.target, label: rows[rowIndex].label || result.label });
        } catch { if (live()) fail("The page changed. Pick the field again."); }
      });
      port.postMessage({ origin, role: rows[index].role });
    } catch { if (live()) fail("Check site access and refresh the sign-in page."); }
  }
  const valid = !rows.length || (!!origin && validFields(rows));
  const reusable = !!suggestion.length && !rows.length && !preview;
  const count = rows.filter(row => !builtin(row.role)).length;
  const choices = preview?.filter(row => !builtin(row.role)) ?? [];
  const standards = preview?.filter(row => builtin(row.role)) ?? [];
  const renderFields = (standard: boolean) => rows.map((row, i) => {
    if (builtin(row.role) !== standard) return null;
    const attr = attribute(row.target);
    const name = row.label || "field " + (i + 1);
    const core = builtin(row.role);
    return <div className="border-t pt-3 space-y-2" key={generation + "-" + i}>
      <div className="row">
        <strong>{core ? kinds[row.role] : "Additional field"}</strong>
        <button type="button" aria-label={"Remove " + name} className="icon-button"
          onClick={() => { cancel(); resetInputs(generation + 1); setRows(rows.filter((_, index) => index !== i)); }}><X size={16}/></button>
      </div>
      <label className="field">Maps to
        <select className={selectStyle} value={row.role} onChange={e => {
          const role = e.target.value as FieldRole;
          const text = (kind: FieldRole) => kind === "text" || kind === "hidden";
          if (text(role) && text(row.role)) update(i, { role });
          else update(i, { role, value: "", fill: true, label: row.label || kinds[role] });
        }}>
          {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}
            disabled={builtin(id as FieldRole) && rows.some(other => other !== row && other.role === id)}>{label}</option>)}
        </select>
      </label>
      {!core && <>
        <label className="field">Field label<Input value={row.label} placeholder="Account ID or alias"
          maxLength={128} onChange={e => update(i, { label: e.target.value })}/></label>
        {row.role === "checkbox" ? <label className="field">Checkbox state<select className={selectStyle}
          value={row.value} onChange={e => update(i, { value: e.target.value })}>
          <option value="">Choose a state</option><option value="true">Checked</option><option value="false">Unchecked</option>
        </select></label> : row.role === "hidden" ?
          <SecretInput id={"custom-" + i} label="Field value" maxLength={2048} value={row.value}
            onChange={e => update(i, { value: e.target.value })}/> :
          <label className="field">Field value<Input autoComplete="off" spellCheck={false} value={row.value}
            placeholder={row.role === "select" ? "Exact option value" : "Enter a value"}
            maxLength={2048} onChange={e => update(i, { value: e.target.value })}/></label>}
        {row.role === "hidden" && row.fill && <p className="hint">Masked here. The site can read this value when filled.</p>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={row.fill}
          onChange={e => update(i, { fill: e.target.checked,
            ...(!e.target.checked && !validTarget(row.target) && { target: {} }) })}/>Include when filling</label>
      </>}
      {row.fill && <>
        <button type="button" className="text-action flex items-center gap-2" disabled={!available}
          aria-label={"Pick " + name + " on page"} onClick={() => inspect(i)}><Crosshair size={15}/>Pick on page</button>
        <div className="flex gap-2">
          <select aria-label="Match by" className={selectStyle + " max-w-[42%]"} value={attr}
            onChange={e => update(i, { target: { [e.target.value]: "" } })}>
            <option value="id">ID</option><option value="name">Name</option><option value="label">Label</option>
            <option value="placeholder">Placeholder</option><option value="autocomplete">Autocomplete</option>
          </select>
          <Input aria-label={"Target for " + name} maxLength={128} placeholder="HTML field identifier"
            className="min-w-0" value={row.target[attr] ?? ""}
            onChange={e => update(i, { target: { [attr]: e.target.value } })}/>
        </div>
        {Object.keys(row.target).length > 1 && <p className="hint">Editing this target replaces the detected identifiers.</p>}
      </>}
    </div>;
  });
  const canAdd = rows.length < maxFields;
  return { fields: rows, valid: valid && !changedSite && state.matches("editing"),
    editor: <section className="surface space-y-2">
      <button type="button" aria-expanded={open} className="row w-full text-left font-medium" onClick={() => {
        cancel(); setOpen(!open); setAdvanced(false);
      }}>
        <span>Additional fields{count ? " (" + count + ")" : ""}</span>
        <ChevronDown size={16} className={open ? "rotate-180" : ""}/>
      </button>
      {changedSite && origin && <div className="space-y-1">
        <p className="hint text-amber-300">The website changed. Check the destination before moving these fields and values.</p>
        <button type="button" className="text-action" onClick={() => bind(origin)}>
          Move fields to <bdi>{new URL(origin).host}</bdi>
        </button>
      </div>}
      {reusable && <div className="space-y-1">
        <p className="hint">Reuse fields for {origin && new URL(origin).host}. Enter your own values.</p>
        <button type="button" className="text-action" onClick={() => {
          cancel(); setRows(suggestion); setOpen(true); suggest([]);
        }}>Use site mapping</button>
      </div>}
      {open && <>
        <p className="hint">Map account IDs and other sign-in fields. Fill uses these mappings only on the saved HTTPS site.</p>
        {!available && <p className="hint">Open the matching HTTPS page to detect or pick fields. You can also enter a field ID or name below.</p>}
        {state.matches("picking") && <div role="status" className="sticky top-2 z-10 bg-background p-2 rounded-lg space-y-1 text-violet-200">
          <p>Click the highlighted field on the page within 30 seconds. Press Esc to cancel.</p>
          <button type="button" onClick={cancel} className="text-action">Cancel selection</button>
        </div>}
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {!preview && <Button type="button" variant="outline" size="sm" className="w-full" disabled={!available}
            onClick={() => inspect("detect")}><ScanLine size={16}/>{state.matches("detecting") ? "Detecting…" : "Detect fields on this page"}</Button>}
          {preview && <div className="rounded-lg bg-background p-3 space-y-2">
            <strong>{choices.length ? "Choose additional fields" : "No new additional fields"}</strong>
            {!!standards.length && <p className="hint">Uses your existing {standards.map(item => kinds[item.role].toLowerCase()).join(" and ")}. You can adjust the targets under Advanced field mappings.</p>}
            {preview.map((entry, i) => !builtin(entry.role) && <label key={i} className="flex gap-2 items-center py-1">
              <input type="checkbox" checked={entry.selected} aria-label={entry.label}
                onChange={() => send({ type: "TOGGLE", index: i })}/>
              <bdi className="min-w-0 flex-1 [overflow-wrap:anywhere]">{entry.label}</bdi>
              <span className="hint shrink-0">{kinds[entry.role]}</span>
            </label>)}
          </div>}
          {draft.some(row => row.fill) && <div className="space-y-1">
            <Button type="button" variant="outline" size="sm" disabled={!canTest} className="w-full"
              onClick={() => inspect("test")}>{state.matches("testing") ? "Testing…" : "Test fields"}</Button>
            <p className="hint">Highlights matching inputs on the page. No values are sent or entered.</p>
            {matches && <div role="status" className="rounded-lg bg-background p-3 space-y-1 text-sm">
              <strong>{matches.filter(Boolean).length} of {matches.length} fields matched</strong>
              {matches.map((match, i) => <div className="flex gap-2 [overflow-wrap:anywhere]" key={i}>
                <bdi className="min-w-0">{labels[i] || "Additional field"}</bdi> →
                <bdi className={match ? "text-emerald-300 min-w-0" : "text-amber-300 min-w-0"}>{match || "No unique match"}</bdi>
              </div>)}
            </div>}
          </div>}
          {preview ? <div className="row">
            <button type="button" className="text-action" onClick={cancel}>Discard selection</button>
            <Button type="button" size="sm" disabled={draft.length === rows.length} onClick={() => {
              setRows(draft); cancel();
            }}>Apply selected</Button>
          </div> : <>
            {renderFields(false)}
            {canAdd && <button type="button" className="text-action flex gap-1 items-center" onClick={() => add("text")}><ListPlus size={16}/>Add field</button>}
            <button type="button" className="row w-full text-left text-sm font-medium pt-2 border-t"
              aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
              Advanced field mappings<ChevronDown size={16} className={advanced ? "rotate-180" : ""}/>
            </button>
            {advanced && <>
              <p className="hint">Change where Fill places the username and password you entered above.</p>
              {renderFields(true)}
              {canAdd && <div className="flex flex-wrap gap-3">
                {(["username","password"] as const).map(role => !rows.some(row => row.role === role) &&
                  <button key={role} type="button" className="text-action" onClick={() => add(role)}>Map {role}</button>)}
              </div>}
            </>}
          </>}
        </fieldset>
        {error && <p role="alert">{error}</p>}
      </>}
      {!valid && <p className="hint text-amber-300">Check the site and complete each field with a label, value and unique target, or remove unused rows.</p>}
    </section> };
}
