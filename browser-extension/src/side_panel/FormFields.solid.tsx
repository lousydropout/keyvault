/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js";
import { createActor } from "xstate";
import { createActorSnapshot } from "@/components/solidActor";
import { Button, Icon, SecretInput, inputClass } from "@/components/controls.solid";
import { fieldMappingMachine } from "@/machines/fieldMapping.machine";
import { builtin, maxFields, validFields, validTarget, type Detection, type FieldRole,
  type FormField, type Target } from "../../../shared/formFields";
import { activeSite } from "@/utils/activeSite";
import { mappingOrigin } from "@/utils/credentialOrigin";
import { applyDetected, mappingPlan, siteTemplate } from "@/utils/fieldMappings";
import { readLatest } from "@/utils/loginIndex";
import { sessionExpired, sessionId } from "@/utils/localVault";

const kinds = { text: "Text", hidden: "Masked text", checkbox: "Checkbox", select: "Dropdown",
  username: "Username", password: "Password" };
const selectStyle = "w-full min-w-0 rounded-lg border border-input bg-background px-2 h-10";
const attribute = (target: Target) => (["id","name","label","placeholder","autocomplete"] as const)
  .find(key => target[key] !== undefined) ?? "id";

export function createFormFields(url: () => string, tabId: () => number | undefined, currentOrigin: () => string,
  initial: FormField[] | undefined, creating: boolean) {
  // Recreate input rows after removal so a revealed mask cannot move between secrets.
  const [generation, resetInputs] = createSignal(1);
  const [rows, setRows] = createSignal(initial ?? []);
  onCleanup(() => queueMicrotask(() => setRows([])));
  const [suggestion, suggest] = createSignal<FormField[]>([]);
  const actor = createActor(fieldMappingMachine);
  const state = createActorSnapshot(actor);
  const send = actor.send.bind(actor);
  const preview = () => state().context.preview;
  const matches = () => state().context.matches;
  const busy = () => !state().matches("editing") && !state().matches("reviewing");
  const [open, setOpen] = createSignal(false);
  const [advanced, setAdvanced] = createSignal(false);
  let picker: chrome.runtime.Port | undefined;
  let revision = 0;
  const origin = createMemo(() => mappingOrigin(url().trim()));
  const [boundOrigin, bind] = createSignal(untrack(origin));
  const changedSite = () => rows().length > 0 && origin() !== boundOrigin();
  const available = () => !changedSite() && !!origin() && tabId() !== undefined && currentOrigin() === origin();

  function disconnect() {
    revision++;
    picker?.disconnect();
    picker = undefined;
  }

  function cancel() {
    disconnect();
    send({ type: "RESET" });
  }

  createEffect(() => [tabId(), currentOrigin(), origin()], () => {
    send({ type: "RESET" });
    return disconnect;
  });
  createEffect(origin, site => {
    suggest([]);
    if (!creating || !site) return;
    let live = true;
    const timer = setTimeout(() => {
      void readLatest().then(logins => {
        if (live) suggest(siteTemplate(logins, site));
      }).catch(() => {});
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  });
  createEffect(() => [origin(), rows().length, boundOrigin()] as const, ([site, length, bound]) => {
    if (!length || !bound) bind(site);
  });

  function update(index: number, changes: Partial<FormField>) {
    cancel();
    setRows(previous => previous.map((row, i) => i === index ? { ...row, ...changes } : row));
  }
  function add(role: FieldRole) {
    cancel();
    setRows([...rows(), { role, target: {}, fill: true, value: "", label: builtin(role) ? kinds[role] : "" }]);
  }
  // Don't cache a second copy of the filled rows in the preview. The editor
  // only needs descriptors and labels to check the page.
  const draft = () => {
    const fields = preview();
    return fields ? applyDetected(rows(), fields.filter(item => item.selected)) : rows();
  };
  const plan = createMemo(() => {
    const { specs, labels } = mappingPlan(draft());
    return { specs, labels };
  });
  const canTest = () => available() && draft().some(row => row.fill) && draft().every(row => !row.fill || validTarget(row.target));

  async function inspect(index: number | "test" | "detect") {
    const tab = tabId(), site = origin(), fieldsBefore = rows();
    const { specs } = plan();
    const event = { type: index === "test" ? "TEST" : index === "detect" ? "DETECT" : "PICK" } as const;
    if (!available() || !site || tab === undefined || !actor.getSnapshot().can(event)) return;
    disconnect();
    send(event);
    function fail(message: string) {
      disconnect();
      send({ type: "FAILED", error: message });
    }
    const request = revision, session = sessionId();
    const live = () => request === revision && session === sessionId() && !sessionExpired();
    async function verify() {
      const active = await activeSite();
      if (!live() || active.origin !== site || active.id !== tab) throw Error("Changed tab");
    }
    try {
      await verify();
      if (index === "test") {
        const result: unknown = await chrome.tabs.sendMessage(tab, { type: "FROM_EXTENSION",
          action: "checkMappedFields", preview: true, usernameOnly: false, specs, expectedOrigin: site }, { frameId: 0 });
        await verify();
        if (!Array.isArray(result) || result.length !== specs.length ||
            result.some(value => value !== null && typeof value !== "string"))
          return fail("Couldn’t test fields. Refresh the page and try again.");
        send({ type: "TESTED", matches: result });
        return;
      }
      if (index === "detect") {
        const found: Detection[] = await chrome.tabs.sendMessage(tab, { type: "FROM_EXTENSION",
          action: "detectFields", expectedOrigin: site }, { frameId: 0 });
        await verify();
        if (!found?.length) return fail("Couldn’t identify one clear sign-in form. Pick fields individually or enter their IDs.");
        const fields = applyDetected(fieldsBefore, found).slice(fieldsBefore.length);
        if (!fields.length) return fail("No new fields found. You can test or edit your existing mappings.");
        send({ type: "DETECTED", fields });
        return;
      }
      const port = chrome.tabs.connect(tab, { frameId: 0, name: "keyvault-field-picker" });
      picker = port;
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
          update(rowIndex, { target: result.target, label: fieldsBefore[rowIndex].label || result.label });
        } catch { if (live()) fail("The page changed. Pick the field again."); }
      });
      port.postMessage({ origin: site, role: fieldsBefore[index].role });
    } catch { if (live()) fail("Check site access and refresh the sign-in page."); }
  }
  const valid = () => !rows().length || (!!origin() && validFields(rows()));
  const reusable = () => !!suggestion().length && !rows().length && !preview();
  const count = () => rows().filter(row => !builtin(row.role)).length;
  const choices = () => preview()?.filter(row => !builtin(row.role)) ?? [];
  const standards = () => preview()?.filter(row => builtin(row.role)) ?? [];

  // Keep the input DOM (and cursor) stable while a field is being edited.
  const renderFields = (standard: boolean) => <Show keyed when={generation()}>
    {version => <For each={rows()} keyed={false}>
      {(row, i) => {
        const attr = () => attribute(row().target);
        const name = () => row().label || "field " + (i + 1);
        const core = () => builtin(row().role);
        return <Show when={core() === standard}><div class="border-t pt-3 space-y-2">
          <div class="row">
            <strong>{core() ? kinds[row().role] : "Additional field"}</strong>
            <button type="button" aria-label={"Remove " + name()} class="icon-button"
              onClick={() => { cancel(); resetInputs(version + 1); setRows(rows().filter((_, index) => index !== i)); }}><Icon name="close" size={16}/></button>
          </div>
          <label class="field">Maps to
            <select class={selectStyle} value={row().role} onChange={e => {
              const role = e.currentTarget.value as FieldRole;
              const text = (kind: FieldRole) => kind === "text" || kind === "hidden";
              if (text(role) && text(row().role)) update(i, { role });
              else update(i, { role, value: "", fill: true, label: row().label || kinds[role] });
            }}>
              {Object.entries(kinds).map(([id, label]) => <option value={id}
                disabled={builtin(id as FieldRole) && rows().some(other => other !== row() && other.role === id)}>{label}</option>)}
            </select>
          </label>
          {!core() && <>
            <label class="field">Field label<input class={inputClass} value={row().label} placeholder="Account ID or alias"
              maxlength={128} onInput={e => update(i, { label: e.currentTarget.value })}/></label>
            {row().role === "checkbox" ? <label class="field">Checkbox state<select class={selectStyle}
              value={row().value} onChange={e => update(i, { value: e.currentTarget.value })}>
              <option value="">Choose a state</option><option value="true">Checked</option><option value="false">Unchecked</option>
            </select></label> : row().role === "hidden" ?
              <SecretInput id={"custom-" + i} label="Field value" maxlength={2048} value={row().value}
                onInput={e => update(i, { value: e.currentTarget.value })}/> :
              <label class="field">Field value<input class={inputClass} autocomplete="off" spellcheck={false} value={row().value}
                placeholder={row().role === "select" ? "Exact option value" : "Enter a value"}
                maxlength={2048} onInput={e => update(i, { value: e.currentTarget.value })}/></label>}
            {row().role === "hidden" && row().fill && <p class="hint">Masked here. The site can read this value when filled.</p>}
            <label class="flex items-center gap-2"><input type="checkbox" checked={row().fill}
              onChange={e => update(i, { fill: e.currentTarget.checked,
                ...(!e.currentTarget.checked && !validTarget(row().target) && { target: {} }) })}/>Include when filling</label>
          </>}
          {row().fill && <>
            <button type="button" class="text-action flex items-center gap-2" disabled={!available()}
              aria-label={"Pick " + name() + " on page"} onClick={() => inspect(i)}><Icon name="pick" size={15}/>Pick on page</button>
            <div class="flex gap-2">
              <select aria-label="Match by" class={selectStyle + " max-w-[42%]"} value={attr()}
                onChange={e => update(i, { target: { [e.currentTarget.value]: "" } })}>
                <option value="id">ID</option><option value="name">Name</option><option value="label">Label</option>
                <option value="placeholder">Placeholder</option><option value="autocomplete">Autocomplete</option>
              </select>
              <input aria-label={"Target for " + name()} maxlength={128} placeholder="HTML field identifier"
                class={inputClass} value={row().target[attr()] ?? ""}
                onInput={e => update(i, { target: { [attr()]: e.currentTarget.value } })}/>
            </div>
            {Object.keys(row().target).length > 1 && <p class="hint">Editing this target replaces the detected identifiers.</p>}
          </>}
        </div></Show>;
      }}
    </For>}
  </Show>;
  const canAdd = () => rows().length < maxFields;
  return { get fields() { return rows(); }, get valid() { return valid() && !changedSite() && state().matches("editing"); },
    editor: <section class="surface space-y-2">
      <button type="button" aria-expanded={open() ? "true" : "false"} class="row w-full text-left font-medium" onClick={() => {
        cancel(); setOpen(!open()); setAdvanced(false);
      }}>
        <span>Additional fields{count() ? " (" + count() + ")" : ""}</span>
        <Icon name="down" size={16} class={open() ? "rotate-180" : ""}/>
      </button>
      {changedSite() && origin() && <div class="space-y-1">
        <p class="hint text-amber-300">The website changed. Check the destination before moving these fields and values.</p>
        <button type="button" class="text-action" onClick={() => bind(origin())}>
          Move fields to <bdi>{new URL(origin()!).host}</bdi>
        </button>
      </div>}
      {reusable() && <div class="space-y-1">
        <p class="hint">Reuse fields for {origin() && new URL(origin()!).host}. Enter your own values.</p>
        <button type="button" class="text-action" onClick={() => {
          cancel(); setRows(suggestion()); setOpen(true); suggest([]);
        }}>Use site mapping</button>
      </div>}
      {open() && <>
        <p class="hint">Map account IDs and other sign-in fields. Fill uses these mappings only on the saved HTTPS site.</p>
        {!available() && <p class="hint">Open the matching HTTPS page to detect or pick fields. You can also enter a field ID or name below.</p>}
        {state().matches("picking") && <div role="status" class="sticky top-2 z-10 bg-background p-2 rounded-lg space-y-1 text-violet-200">
          <p>Click the highlighted field on the page within 30 seconds. Press Esc to cancel.</p>
          <button type="button" onClick={cancel} class="text-action">Cancel selection</button>
        </div>}
        <fieldset disabled={busy()} class="min-w-0 space-y-3">
          {!preview() && <Button type="button" variant="outline" size="sm" class="w-full" disabled={!available()}
            onClick={() => inspect("detect")}><Icon name="scan" size={16}/>{state().matches("detecting") ? "Detecting…" : "Detect fields on this page"}</Button>}
          {preview() && <div class="rounded-lg bg-background p-3 space-y-2">
            <strong>{choices().length ? "Choose additional fields" : "No new additional fields"}</strong>
            {!!standards().length && <p class="hint">Uses your existing {standards().map(item => kinds[item.role].toLowerCase()).join(" and ")}. You can adjust the targets under Advanced field mappings.</p>}
            {preview()!.map((entry, i) => !builtin(entry.role) && <label class="flex gap-2 items-center py-1">
              <input type="checkbox" checked={entry.selected} aria-label={entry.label}
                onChange={() => send({ type: "TOGGLE", index: i })}/>
              <bdi class="min-w-0 flex-1 [overflow-wrap:anywhere]">{entry.label}</bdi>
              <span class="hint shrink-0">{kinds[entry.role]}</span>
            </label>)}
          </div>}
          {draft().some(row => row.fill) && <div class="space-y-1">
            <Button type="button" variant="outline" size="sm" disabled={!canTest()} class="w-full"
              onClick={() => inspect("test")}>{state().matches("testing") ? "Testing…" : "Test fields"}</Button>
            <p class="hint">Highlights matching inputs on the page. No values are sent or entered.</p>
            {matches() && <div role="status" class="rounded-lg bg-background p-3 space-y-1 text-sm">
              <strong>{matches()!.filter(Boolean).length} of {matches()!.length} fields matched</strong>
              {matches()!.map((match, i) => <div class="flex gap-2 [overflow-wrap:anywhere]">
                <bdi class="min-w-0">{plan().labels[i] || "Additional field"}</bdi> →
                <bdi class={match ? "text-emerald-300 min-w-0" : "text-amber-300 min-w-0"}>{match || "No unique match"}</bdi>
              </div>)}
            </div>}
          </div>}
          {preview() ? <div class="row">
            <button type="button" class="text-action" onClick={cancel}>Discard selection</button>
            <Button type="button" size="sm" disabled={draft().length === rows().length} onClick={() => {
              setRows(draft()); cancel();
            }}>Apply selected</Button>
          </div> : <>
            {renderFields(false)}
            {canAdd() && <button type="button" class="text-action flex gap-1 items-center" onClick={() => add("text")}><Icon name="plus" size={16}/>Add field</button>}
            <button type="button" class="row w-full text-left text-sm font-medium pt-2 border-t"
              aria-expanded={advanced() ? "true" : "false"} onClick={() => setAdvanced(!advanced())}>
              Advanced field mappings<Icon name="down" size={16} class={advanced() ? "rotate-180" : ""}/>
            </button>
            {advanced() && <>
              <p class="hint">Change where Fill places the username and password you entered above.</p>
              {renderFields(true)}
              {canAdd() && <div class="flex flex-wrap gap-3">
                {(["username","password"] as const).map(role => !rows().some(row => row.role === role) &&
                  <button type="button" class="text-action" onClick={() => add(role)}>Map {role}</button>)}
              </div>}
            </>}
          </>}
        </fieldset>
        {state().context.error && <p role="alert">{state().context.error}</p>}
      </>}
      {!valid() && <p class="hint text-amber-300">Check the site and complete each field with a label, value and unique target, or remove unused rows.</p>}
    </section> };
}
