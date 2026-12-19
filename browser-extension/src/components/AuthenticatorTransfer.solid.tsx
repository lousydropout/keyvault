/** @jsxImportSource @solidjs/web */
import { revealError } from "./panelFocus";
import { mountSolid } from "./mountSolid";
import { createEffect, createMemo, createSignal, For } from "solid-js";
import { createActor } from "xstate";
import { createWorkflow } from "./solidActor";
import { authenticatorMachine } from "../machines/settings.machine";
import { Icon, Button } from "./controls.solid";
import { QrScanner } from "./QrScanner.solid";
import type { PasswordAdditionCred as Login } from "@/utils/credentials";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { withCurrentLogins } from "@/utils/loginStore";
import {
  addPart, duplicates, exportAuthenticators, importAuthenticators, loginEntry, maxBackupBytes,
  parseTransfer, planTransfer, type Entry, type Part, type Target,
} from "@/utils/otpTransfer";

export type Props = {
  logins: Login[];
  vaultKey: CryptoKey | null;
  repo?: string;
  download: (data: object, name: string) => void;
  close: () => void;
};

const pageSize = 8;
type Preview = { entries: Entry[]; blocked: boolean[]; available: Login[]; targets: Target[] };

export function AuthenticatorTransfer(props: Props) {
  const session = sessionId();
  const [parts, setParts] = createSignal<Part[]>([]);
  const [preview, setPreview] = createSignal<Preview>();
  const targets = () => preview()?.targets ?? [];
  const [offset, setOffset] = createSignal(0);
  const [error, setError] = createSignal("");
  const { state, transition } = createWorkflow(createActor(authenticatorMachine));
  const busy = () => state().matches("saving") || state().matches("reading") || state().matches("exporting");
  const [saved, setSaved] = createSignal(0);
  let file!: HTMLInputElement;
  let page!: HTMLElement;
  const factors = createMemo(() => props.logins.filter(row => row.otp));
  const count = () => targets().filter(target => target !== "skip").length;
  createEffect(offset, () => window.scrollTo(0, 0));
  createEffect(() => preview()?.entries, () => window.scrollTo(0, 0));
  const valid = () => page.isConnected && session === sessionId() && !sessionExpired();

  function review(entries: Entry[]) {
    const { logins } = props;
    const blocked = duplicates(entries, logins);
    const targets: Target[] = blocked.map(skip => skip ? "skip" : "new");
    if (!transition({ type: "REVIEW" })) return;
    setPreview({ entries, blocked, targets, available: logins.filter(row => !row.otp) });
    setError("");
    setParts([]);
  }

  function scan(text: string) {
    try {
      const batch = addPart(parts(), parseTransfer(text));
      setError("");
      if (batch.length === batch[0].size) review(batch.flatMap(part => part.entries));
      else setParts(batch);
    } catch {
      setError(parts().length ? "Scan a different QR from this same transfer, or start over." :
        "This QR is invalid or unsupported. Use a website setup QR or a Google Authenticator export.");
    }
  }

  async function backup(source?: File) {
    const { vaultKey, download } = props;
    if (!vaultKey || busy()) return;
    if (!transition({ type: source ? "READ" : "EXPORT" })) return;
    setError("");
    try {
      if (source) {
        if (source.size > maxBackupBytes) throw new Error();
        const entries = await importAuthenticators(vaultKey, await source.text());
        if (valid()) review(entries);
      } else {
        const encrypted = await exportAuthenticators(vaultKey, factors().map(loginEntry));
        if (valid()) download(encrypted, "keyvault-authenticators.json");
        transition({ type: "EXPORTED" });
      }
    } catch {
      transition({ type: "FAILED" });
      setError(source ? "Choose an intact authenticator backup encrypted with this vault’s key." :
        "Could not export authenticators. Use the full encrypted login export instead.");
    }
  }

  async function save() {
    const draft = preview(), amount = count();
    if (!draft || !amount || busy()) return;
    if (!transition({ type: "SAVE", count: amount })) return;
    try {
      await withCurrentLogins((current, append) => {
        if (!valid()) throw new Error();
        for (const { next, base } of planTransfer(draft.entries, draft.targets, current)) append(next, base);
      });
      setError("");
      transition({ type: "SAVED" });
      setSaved(amount);
      setPreview(undefined);
    } catch { transition({ type: "FAILED" }); setError("Could not save. Check for newer changes and start over."); }
  }

  const targetValue = (target: Target) => typeof target === "string" ? target : target.id;
  return <main ref={node => { page = node; }} class="page">
    <button type="button" class="text-action flex gap-2 items-center" disabled={busy()} onClick={() => props.close()}>
      <Icon name="back" size={16}/>Back to Settings
    </button>
    <h1>{saved() ? "Transfer complete" : preview() ? "Review authenticators" : "Transfer authenticators"}</h1>
    {saved() ? <section class="surface space-y-3">
      <p role="status">Saved {saved()} {saved() === 1 ? "authenticator" : "authenticators"}.</p>
      <p>Check a code on each site before removing your old app. Generate HOTP codes on one device only.</p>
      <Button class="w-full" onClick={() => props.close()}>Done</Button>
    </section> : preview() ? <>
      <p class="hint">Save each code separately or attach it to a login without an authenticator. Check the account name before saving.</p>
      <p class="hint">{props.repo ? "Encrypted changes sync to " + props.repo + " when connected." :
        "Changes stay in the local queue until you sync."}</p>
      {preview()!.entries.some(row => row.otp.type === "hotp") &&
        <p class="hint text-amber-200">Check each HOTP counter. An older backup may be behind the site. Use only one device for HOTP.</p>}
      <For each={preview()!.entries.slice(offset(), offset() + pageSize)}>{({ issuer, account, otp }, index) => {
        const i = offset() + index();
        const target = () => targets()[i];
        return <section class="surface space-y-2 break-words">
          <h2><bdi>{issuer}</bdi></h2>
          <p><bdi>{account}</bdi></p>
          <p class="hint">{otp.type === "totp" ? "TOTP · " + otp.period + "s" : "HOTP · next " + otp.counter} · {otp.digits} digits · {otp.algorithm}</p>
          {preview()!.blocked[i] ? <p class="hint">Duplicate key · skipped. Existing settings and counters stay unchanged.</p> :
            <select class="bg-card border border-input h-10 rounded-lg px-2 w-full min-w-0" disabled={busy()}
              aria-label={"Save " + issuer + " " + account} value={targetValue(target())}
              onChange={event => {
                const value = event.currentTarget.value;
                const next = preview()!.available.find(row => String(row.id) === value) ?? (value === "new" ? "new" : "skip");
                setPreview({ ...preview()!, targets: targets().map((t, n) => n === i ? next : t) });
              }}>
              <option value="new">Save separately</option>
              <option value="skip">Skip</option>
              {!!preview()!.available.length && <optgroup label="Attach to login">
                {preview()!.available.map(row => <option value={row.id}
                  disabled={row !== target() && targets().includes(row)}>{row.url} · {row.username}</option>)}
              </optgroup>}
            </select>}
        </section>;
      }}</For>
      {preview()!.entries.length > pageSize && <div class="row">
        <Button variant="outline" disabled={!offset()} onClick={() => setOffset(offset() - pageSize)}>Previous</Button>
        <span>{offset() + 1}–{Math.min(offset() + pageSize, preview()!.entries.length)} of {preview()!.entries.length}</span>
        <Button variant="outline" disabled={offset() + pageSize >= preview()!.entries.length} onClick={() => setOffset(offset() + pageSize)}>Next</Button>
      </div>}
      <Button disabled={busy() || !count()} onClick={save}>Save {count()} {count() === 1 ? "authenticator" : "authenticators"}</Button>
    </> : <>
      <section class="surface space-y-3">
        <h2>Import from QR</h2>
        {parts().length ? <p role="status">Received {parts().length} of {parts()[0].size}. Scan the remaining QR codes from the same transfer.</p> :
          <p class="hint">In Google Authenticator, choose <strong>Transfer accounts → Export accounts</strong>, select accounts and continue. Or scan a site’s setup QR.</p>}
        {!busy() && <QrScanner onRead={scan}/>}
        <p class="hint">Review accounts before saving. Delete any QR images afterward.</p>
      </section>
      {!parts().length && <section class="surface space-y-3">
        <h2>Encrypted backup · {factors().length}</h2>
        <p class="hint">Includes account labels, setup keys and counters. Restore with the same vault key. Keep the key file separate.</p>
        <Button class="w-full" variant="secondary" disabled={!props.vaultKey || !factors().length || busy()}
          onClick={() => backup()}><Icon name="download" size={15}/>Export authenticators</Button>
        <input ref={node => { file = node; }} type="file" hidden accept=".json" aria-label="Authenticator backup" onChange={event => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) void backup(selected);
        }} />
        <Button class="w-full" variant="outline" disabled={!props.vaultKey || busy()}
          onClick={() => file.click()}><Icon name="upload" size={15}/>Restore authenticators</Button>
        <p class="hint">To move one account to another app, choose <strong>Show setup QR</strong> on its login.</p>
      </section>}
    </>}
    {error() && <p role="alert" ref={message => revealError(message)}>{error()}</p>}
    {(preview() || !!parts().length) && <Button variant="ghost" disabled={busy()} onClick={() => {
      transition({ type: "RESET" });
      setParts([]); setPreview(undefined); setOffset(0); setError("");
    }}>Start over</Button>}
  </main>;
}

export const mountAuthenticatorTransfer = mountSolid<Props>(props => <AuthenticatorTransfer {...props()} />);
