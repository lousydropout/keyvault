import { Crosshair, ChevronDown, ListPlus, ScanLine, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { builtin, maxFields, validFields, validTarget, type Detection, type FieldRole,
  type FormField, type Target } from "../../../shared/formFields";
import { activeSite } from "@/utils/activeSite";
import { mappingOrigin } from "@/utils/credentialOrigin";
import { applyDetected, siteTemplate } from "@/utils/fieldMappings";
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
  const [preview, setPreview] = useState<Detection[]>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState<number>();
  const picker = useRef<chrome.runtime.Port>();
  const revision = useRef(0);
  const origin = mappingOrigin(url.trim());
  const [boundOrigin, bind] = useState(origin);
  const changedSite = rows.length > 0 && origin !== boundOrigin;
  const available = !changedSite && !!origin && tab !== undefined && currentOrigin === origin;

  function cancel() {
    revision.current++;
    picker.current?.disconnect();
    picker.current = undefined;
    setPicking(undefined);
  }

  useEffect(() => {
    setPreview(undefined);
    setError("");
    setPicking(undefined);
    return () => {
      revision.current++;
      picker.current?.disconnect();
      picker.current = undefined;
    };
  }, [tab, currentOrigin, origin]);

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
    setRows(previous => previous.map((row, i) => i === index ? { ...row, ...changes } : row));
  }
  function add(role: FieldRole) {
    setRows([...rows, { role, target: {}, fill: true, value: "", label: builtin(role) ? kinds[role] : "" }]);
  }
  async function inspect(index?: number) {
    if (!available) return;
    cancel();
    setError("");
    setPreview(undefined);
    const request = revision.current, session = sessionId();
    const live = () => request === revision.current && session === sessionId() && !sessionExpired();
    async function verify() {
      const active = await activeSite();
      if (!live() || active.origin !== origin || active.id !== tab) throw Error("Changed tab");
    }
    try {
      await verify();
      if (index === undefined) {
        const found: Detection[] = await chrome.tabs.sendMessage(tab, { type: "FROM_EXTENSION",
          action: "detectFields", expectedOrigin: origin }, { frameId: 0 });
        await verify();
        if (!found?.length) return setError("Couldn’t identify one clear sign-in form. Pick fields individually or enter their IDs.");
        setPreview(found);
        return;
      }
      const port = chrome.tabs.connect(tab, { frameId: 0, name: "keyvault-field-picker" });
      picker.current = port;
      setPicking(index);
      let picked = false;
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (!live() || picked) return;
        cancel();
        setError("Selection ended. Pick a visible field of the right type or enter its ID.");
      });
      const rowIndex = index;
      port.onMessage.addListener(async result => {
        if (!live() || picked) return;
        picked = true;
        try {
          await verify();
          if (!validTarget(result.target)) throw Error("No identifier");
          update(rowIndex, { target: result.target, label: rows[rowIndex].label || result.label });
        } catch { if (live()) setError("The page changed. Pick the field again."); }
        finally { if (live()) cancel(); }
      });
      port.postMessage({ origin, role: rows[index].role });
    } catch { if (live()) { cancel(); setError("Check site access and refresh the sign-in page."); } }
  }
  const valid = !rows.length || (!!origin && validFields(rows));
  const reusable = !!suggestion.length && !rows.length;
  const canAdd = rows.length < maxFields;
  return { fields: rows, valid: valid && !changedSite && picking === undefined,
    editor: <section className="surface space-y-2">
      <button type="button" aria-expanded={open} className="row w-full text-left font-medium" onClick={() => {
        cancel(); setOpen(!open); setPreview(undefined);
      }}>
        <span>Additional fields{rows.length ? " (" + rows.length + ")" : ""}</span>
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
          setRows(suggestion); setOpen(true); setPreview(undefined); suggest([]);
        }}>Use site mapping</button>
      </div>}
      {open && <>
        <p className="hint">Map account IDs and other sign-in fields. Fill uses these mappings only on the saved HTTPS site.</p>
        {!available && <p className="hint">Open the matching HTTPS page to detect or pick fields. You can also enter a field ID or name below.</p>}
        {picking !== undefined && <div role="status" className="sticky top-2 z-10 bg-background p-2 rounded-lg space-y-1 text-violet-200">
          <p>Click the highlighted field on the page within 30 seconds. Press Esc to cancel.</p>
          <button type="button" onClick={cancel} className="text-action">Cancel selection</button>
        </div>}
        <fieldset disabled={picking !== undefined} className="min-w-0 space-y-3">
          <Button type="button" variant="outline" size="sm" className="w-full" disabled={!available}
            onClick={() => inspect()}><ScanLine size={16}/>Detect fields on this page</Button>
          {preview && <div className="rounded-lg bg-background p-3 space-y-2">
            <strong>Review detected fields</strong>
            {preview.map((entry, i) => <div key={i} className="row">
              <bdi className="min-w-0 break-words">{entry.label}</bdi><span className="hint shrink-0">{kinds[entry.role]}</span>
            </div>)}
            <p className="hint">Add new mappings, then correct or remove any you don’t need. Existing mappings stay in place.</p>
            <button type="button" className="text-action" onClick={() => {
              const next = applyDetected(rows, preview);
              if (rows.length === next.length) setError("No new mappings. Pick a field below to change an existing one.");
              setRows(next); setPreview(undefined);
            }}>Apply detected fields</button>
          </div>}
          {rows.map((row, i) => {
            const attr = attribute(row.target);
            const name = row.label || "field " + (i + 1);
            const core = builtin(row.role);
            return <div className="border-t pt-3 space-y-2" key={generation + "-" + i}>
              <div className="row">
                <strong>{core ? kinds[row.role] : "Additional field"}</strong>
                <button type="button" aria-label={"Remove " + name} className="icon-button"
                  onClick={() => { resetInputs(generation + 1); setRows(rows.filter((_, index) => index !== i)); }}><X size={16}/></button>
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
          })}
          {canAdd && <div className="flex flex-wrap gap-3">
            <button type="button" className="text-action flex gap-1 items-center" onClick={() => add("text")}><ListPlus size={16}/>Add field</button>
            {(["username","password"] as const).map(role => !rows.some(row => row.role === role) &&
              <button key={role} type="button" className="text-action" onClick={() => add(role)}>Map {role}</button>)}
          </div>}
        </fieldset>
        {error && <p role="alert">{error}</p>}
      </>}
      {!valid && <p className="hint text-amber-300">Check the site and complete each field with a label, value and unique target, or remove unused rows.</p>}
    </section> };
}
