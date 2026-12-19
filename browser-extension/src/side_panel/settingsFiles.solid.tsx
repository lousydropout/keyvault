/** @jsxImportSource @solidjs/web */
import { createSignal, onCleanup, Show } from "solid-js";
import type { EventFrom } from "xstate";
import type { importsMachine } from "@/machines/settings.machine";
import { mountSolid } from "@/components/mountSolid";
import { SettingsGroup, Switch } from "@/components/SettingsGroup.solid";
import { SensitiveExport } from "@/components/SensitiveExport.solid";
import { PrivacyNotice } from "@/components/PrivacyNotice.solid";
import { Button } from "@/components/controls.solid";
import type { Keys } from "@/sync/browserSync";
import { readLatest } from "@/utils/loginIndex";
import { withCurrentLogins } from "@/utils/loginStore";
import { sessionId, sessionExpired } from "@/utils/localVault";
import { credentialsToCSV, encryptLoginBackup, decryptAndParseCSV, isEncryptedCSV, mergeImportedCredentials } from "@/utils/csv";
import { ConnectionFiles } from "./SyncConnections.solid";
import { LogoutSection, type CloudStatus } from "./logout.solid";

export type Props = {
  keys: Keys | null;
  github?: CloudStatus;
  pending: number;
  loaded: boolean;
  busy: boolean;
  open: boolean;
  setOpen: (value: boolean) => void;
  transition: (event: EventFrom<typeof importsMachine>) => boolean;
  modified: () => void;
  prepareBackup?: () => Promise<() => void>;
  devMode: boolean;
  changeDevMode: (enabled: boolean) => void;
  logout: (() => void) | null;
};

function downloadFile(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  } finally { URL.revokeObjectURL(url); }
}

export function downloadJSON(data: unknown, filename: string) {
  downloadFile(JSON.stringify(data, null, 2), "application/json", filename);
}

type ImportStatus =
  | { type: "idle" }
  | { type: "success"; count: number; skipped: number }
  | { type: "error"; message: string };

function CsvExport(props: { disabled: boolean; prepare: () => Promise<() => void> }) {
  const [open, setOpen] = createSignal(false);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary class="hint">Export unencrypted CSV</summary>
    <p class="hint my-2">This file exposes your passwords and notes. It omits extra fields, additional websites, authenticator keys and passkeys.</p>
    <p class="hint my-2">Import the CSV directly into a password manager. Spreadsheet apps can treat saved text as formulas.</p>
    <Show when={open()}>
      <SensitiveExport csv disabled={props.disabled} prepare={props.prepare} />
    </Show>
  </details>;
}

export function SettingsFiles(props: Props) {
  const [status, setStatus] = createSignal<ImportStatus>({ type: "idle" });
  const [exportError, setExportError] = createSignal(false);
  let fileInput: HTMLInputElement | undefined;
  const session = sessionId();
  let mounted = true;
  onCleanup(() => { mounted = false; });
  const active = (key: CryptoKey) => mounted && sessionId() === session && !sessionExpired() && props.keys?.key === key;

  const prepareCSV = async () => {
    const csv = credentialsToCSV(await readLatest());
    const timestamp = new Date().toISOString().split("T")[0];
    return () => downloadFile(csv, "text/csv;charset=utf-8", `keyvault_credentials_${timestamp}.csv`);
  };

  async function exportJSON() {
    const key = props.keys?.key;
    if (!key) return;
    setExportError(false);
    try {
      const encrypted = await encryptLoginBackup(key, await readLatest());
      if (!active(key)) return;
      const timestamp = new Date().toISOString().split("T")[0];
      downloadJSON(encrypted, `keyvault_credentials_${timestamp}.encrypted.json`);
    } catch { setExportError(true); }
  }

  async function importJSON(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file || !props.transition({ type: "JSON" })) return;
    setStatus({ type: "idle" });
    try {
      const key = props.keys?.key;
      const content = await file.text();
      if (!isEncryptedCSV(content)) {
        setStatus({ type: "error", message: "Choose an encrypted Keyvault JSON export. For CSV files, use Import from Chrome or Brave." });
        return;
      }
      if (!key || !active(key)) throw Error();
      const result = await decryptAndParseCSV(key, content);
      if (!result.success) {
        setStatus({ type: "error", message: result.error });
        return;
      }
      const imported = result.credentials;
      if (!imported.length) {
        setStatus({ type: "error", message: "No credentials found in the file." });
        return;
      }
      if (!active(key) || !props.transition({ type: "MERGE" })) throw Error();
      // Compare under the same locks as the append. A sync or another panel
      // may have saved an identical login while the file was being read.
      const count = await withCurrentLogins((current, append) => {
        if (!active(key)) throw Error();
        const additions = mergeImportedCredentials(current, imported);
        for (const login of additions) append(login);
        return additions.length;
      }, () => active(key));
      if (count) props.modified();
      setStatus({ type: "success", count, skipped: imported.length - count });
    } catch {
      setStatus({ type: "error", message: "Could not import. Reopen the vault and check the encrypted file." });
    } finally {
      props.transition({ type: "FINISH" });
    }
  }

  const failure = () => {
    const result = status();
    return result.type === "error" ? result.message : "";
  };
  const success = () => {
    const result = status();
    return result.type === "success" ? result : undefined;
  };
  return <>
    <SettingsGroup title="Import and export" icon="database" open={props.open} onChange={props.setOpen}
      detail={props.busy ? "Import in progress…" : props.github ? "Logins, authenticators and sync connections" : "Browser logins, authenticators and JSON"}>
      <p class="hint">Import into {props.github ? props.github.repo : "this wallet vault"}. Check your destination before saving.</p>
      <Button class="w-full" id="import-passwords" disabled={!props.loaded || props.busy}
        onClick={() => { setStatus({type: "idle"}); props.transition({ type: "PASSWORDS" }); }}>Import from Chrome or Brave</Button>
      <p class="hint">Preview a password CSV and choose which logins to save.</p>
      <Button variant="outline" class="w-full" id="import-authenticators" disabled={!props.loaded || props.busy}
        onClick={() => props.transition({ type: "AUTHENTICATORS" })}>Transfer authenticators</Button>
      <p class="hint">Scan a setup QR, move accounts from Google Authenticator or back up just your codes.</p>
      <p class="hint">Encrypted JSON includes passwords, additional websites, authenticator keys and passkeys. It excludes sync connections. Keep your vault backup separately to decrypt it.</p>
      <Button variant="secondary" class="w-full" disabled={!props.keys || !props.loaded}
        onClick={exportJSON}>Export encrypted JSON</Button>
      {exportError() && <p role="alert">Could not export logins.</p>}
      <input ref={node => { fileInput = node; }} type="file" accept=".json" onChange={event => importJSON(event.currentTarget)}
        class="hidden" aria-label="Select encrypted JSON" />
      <Button variant="outline" class="w-full" onClick={() => fileInput?.click()} disabled={props.busy || !props.loaded}>
        {props.busy ? "Importing…" : "Import encrypted JSON"}
      </Button>
      <Show when={success()}>{result => <p role="status" class="text-emerald-300">
        Imported {result().count}. Skipped {result().skipped} duplicates.
      </p>}</Show>
      {failure() && <p role="alert">{failure()}</p>}
      <CsvExport disabled={!props.loaded} prepare={prepareCSV} />
      <Show keyed when={props.github && props.keys}>{keys => <ConnectionFiles keys={keys} download={downloadJSON}/>}</Show>
    </SettingsGroup>
    {!props.open && (exportError() || failure()) && <p role="alert">Open Import and export to review the error.</p>}
    <SettingsGroup title="Vault backup" icon="download" detail="Download your key file for recovery">
      <p class="hint">Store this key file securely. Anyone with it can read encrypted vault data and sign sync updates. Export your logins separately.</p>
      <SensitiveExport prepare={props.prepareBackup} />
    </SettingsGroup>
    {!props.github && import.meta.env.MODE !== "chrome" && <section class="surface row">
      <div>
        <label for="dev-mode" class="flex items-center gap-2 font-medium">Developer mode</label>
        <p class="hint mt-1">Enable localhost for testing.</p>
      </div>
      <Switch id="dev-mode" label="Developer mode" checked={props.devMode} onChange={props.changeDevMode} />
    </section>}
    <details class="hint space-y-2">
      <summary class="py-1 text-violet-300">Privacy and site access</summary>
      <PrivacyNotice />
    </details>
    <Show when={props.logout}>{logout =>
      <LogoutSection github={props.github} pending={props.pending} prepareBackup={props.prepareBackup} logout={logout()} />}
    </Show>
  </>;
}

export const mountFiles = mountSolid<Props>(props => <SettingsFiles {...props()} />);
