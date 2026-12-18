import { useOperation } from "../hooks/useOperation";
import { useMachine } from "@xstate/react";
import { cloudSetupMachine } from "../machines/cloudSetup.machine";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, Cloud, Download } from "lucide-react";
import { SecretInput } from "../components/SecretInput";
import { SensitiveExport } from "../components/SensitiveExport";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { failure } from "../github/api";
import { install } from "../github/storage";
import { useCryptoKeyManager } from "../hooks/useCryptoKey";
import { createVaultBackup, openVaultKeys, type VaultBackup } from "../sync/vaultKeys";
import { download } from "../utils/utility";
import { driveScope, driveToken, google, hasDriveClient } from "./drive";
import { location } from "./objects";
import { grant } from "./provider";
import { bucket } from "./s3";
import { StorageError, type CloudAccess, type Destination } from "./types";

const S3Setup = lazy(() => import("./S3Setup"));

export function CloudAccessForm({ kind, target, label, disabled, onConnect, allowSetup }: {
  allowSetup?: boolean;
  kind: Destination["kind"]; target?: Destination; label: string; disabled?: boolean;
  onConnect: (destination: Destination, access: CloudAccess, active: () => boolean) => Promise<void>;
}) {
  const [cli, setCli] = useState(false);
  const [url, setUrl] = useState(target?.kind === "s3" ? target.url : "");
  const [region, setRegion] = useState(target?.kind === "s3" ? target.region : "us-east-1");
  const [manual, setManual] = useState(kind === "drive" && !hasDriveClient());
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const s3 = kind === "s3";
  const canProvision = s3 && allowSetup && !target && import.meta.env.MODE !== "firefox";
  if (canProvision && cli) return <Suspense fallback={<p role="status">Opening S3 setup…</p>}>
    <S3Setup close={() => setCli(false)} disabled={disabled} label={label} onConnect={onConnect}/>
  </Suspense>;
  return <form className="space-y-3" onSubmit={async event => {
    event.preventDefault();
    if (busy || disabled) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    const active = () => mounted.current && form.isConnected;
    if (!begin()) return; setError("");
    try {
      const endpoint = s3 ? bucket(url.trim(), region.trim()) : undefined;
      if (!await chrome.permissions.request(grant(endpoint?.url)) || !active())
        throw new StorageError("Allow access to this storage host to continue.");
      if (endpoint) {
        await onConnect(endpoint, { kind: "s3", id: field("id"), secret: field("secret"), session: field("session") }, active);
      } else {
        const access = { kind: "drive" as const, token: manual ? field("token") : undefined };
        if (!manual) await driveToken(true);
        const destination = target ?? { kind: "drive", account: await google(access, active).account() };
        await onConnect(destination, access, active);
      }
    } catch (reason) { setError(failure(reason)); }
    finally { done(); }
  }}>
    {s3 ? <>
      {canProvision && <Button className="w-full" type="button" variant="secondary" disabled={busy || disabled}
        onClick={() => setCli(true)}>Set up with AWS CLI</Button>}
      <p className="hint">{canProvision ? "Or enter a private bucket manually." : "Use a private bucket."} Use a dedicated path and keys limited to it.</p>
      <details className="hint space-y-2"><summary className="text-action">Required permissions</summary>
        <p>Allow GetObject and PutObject under keyvault-v1/ in that path. S3 may need ListBucket to recognize a new vault. The service must enforce If-Match and If-None-Match and return ETags.</p>
      </details>
      <label className="field">Bucket URL with optional prefix
        <Input type="url" required value={url} disabled={busy || !!target} placeholder="https://bucket.s3.us-east-1.amazonaws.com/vault"
          autoComplete="off" spellCheck={false} onChange={e => setUrl(e.target.value)} />
      </label>
      <label className="field">Signing region
        <Input required value={region} disabled={busy || !!target} onChange={e => setRegion(e.target.value)} />
      </label>
      <p className="hint">Keep this URL and region for restore. Check the host before granting access. It receives signed requests and any session token.</p>
      <SecretInput required id="cloud-id" name="id" label="Access key ID" disabled={busy}/>
      <SecretInput required id="cloud-secret" name="secret" label="Secret access key" disabled={busy}/>
      <SecretInput id="cloud-session" name="session" label="Session token (temporary keys only)" disabled={busy}/>
    </> : <>
      <p className="hint">Keyvault stores encrypted files in hidden Drive app data. Restore needs the same Google account and Google Cloud project.</p>
      {hasDriveClient() && <label className="hint flex items-center gap-2">
        <input type="checkbox" checked={manual} disabled={busy} onChange={e => setManual(e.target.checked)}/>Use a temporary token</label>}
      {manual ? <>
        <p className="hint">Use a temporary OAuth access token from your Drive project. When it expires, reconnect in Sync.</p>
        <details className="hint space-y-2">
          <summary className="text-action">How to get a token</summary>
          <p>Enable the Drive API in Google Cloud. Create a Desktop OAuth client and use it with Google’s OAuth tools to request only the scope below. Paste the access token here. Keep the client file and refresh token private.</p>
          <p>For automatic renewal, build Keyvault with a Chrome Extension OAuth client ID. See the user guide for setup.</p>
        </details>
        <code className="text-xs break-all">{driveScope}</code>
        <SecretInput required id="cloud-token" name="token" label="Drive access token" disabled={busy}/>
      </> : <p className="hint">Continue to Google to allow access to Keyvault’s app data.</p>}
    </>}
    <p className="hint">Access settings are protected locally. Your provider can see file sizes and update times.</p>
    {error && <p role="alert">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy || disabled}>{busy ? "Checking storage…" : label}</Button>
  </form>;
}

export function CloudSetup({ moving, cancel }: { moving: boolean; cancel: () => void }) {
  const [stored] = useCryptoKeyManager();
  const [state, send, actor] = useMachine(cloudSetupMachine, { input: { moving } });
  const { kind, mode, checkpoint, keyReady, error } = state.context;
  const restore = mode === "restore";
  const busy = !state.matches("editing");
  const [candidate, setCandidate] = useState<VaultBackup>();
  const [receipt, setReceipt] = useState<File>();
  const name = kind === "s3" ? "S3" : "Google Drive";
  const backup = moving ? stored : candidate;
  function save(key: VaultBackup) {
    download(key, "keyvault_backup.json");
    send({ type: "DOWNLOADED" });
  }
  return <main className="page mx-auto max-w-md">
    <button className="text-action flex gap-1 items-center" disabled={busy} onClick={cancel}><ArrowLeft size={15}/>Back</button>
    <h1 className="flex gap-2 items-center"><Cloud size={22}/>{moving ? "Move vault" : "Cloud storage"}</h1>
    <div className="grid grid-cols-2 gap-2">{(["s3","drive"] as const).map(option =>
      <Button key={option} disabled={busy} aria-pressed={option === kind} variant={option === kind ? "default" : "secondary"}
        onClick={() => { if (kind !== option) { setReceipt(undefined); send({ type: "PROVIDER", kind: option }); } }}>{option === "s3" ? "S3 compatible" : "Google Drive"}</Button>)}</div>
    <section className="surface space-y-3">
      {moving ? <p className="hint">Copy this browser’s history to a new location. Sync here will switch to {name}. Other devices and old copies stay in place. Wallet-only contacts stay local.</p> :
        <div className="grid grid-cols-2 gap-2">{[false,true].map(value =>
          <Button key={String(value)} disabled={busy} aria-pressed={value === restore} variant={value === restore ? "default" : "ghost"}
            onClick={() => {
              if (restore === value) return;
              setCandidate(undefined); setReceipt(undefined);
              send({ type: "MODE", mode: value ? "restore" : "create" });
            }}>{value ? "Restore" : "Create"}</Button>)}</div>}
      <h2>{restore ? "1. Open your vault backup" : "1. Save your vault key"}</h2>
      {restore ? <>
        <label className="field">Vault backup
          <Input type="file" disabled={busy} onChange={async e => {
            const file = e.target.files?.[0];
            if (!actor.getSnapshot().can({ type: "READ" })) return;
            setCandidate(undefined);
            if (!file) return send({ type: "CLEAR" });
            send({ type: "READ" });
            try {
              if (file.size > 16384) throw new Error();
              const selected = JSON.parse(await file.text());
              await openVaultKeys(selected);
              setCandidate(selected);
              send({ type: "VALIDATED" });
            } catch { send({ type: "INVALID" }); }
          }}/>
        </label>
        <label className="field">Signed checkpoint (optional)
          <Input type="file" disabled={!state.can({ type: "CHECKPOINT", choice: "selected" })} key={kind} onChange={e => {
            const file = e.target.files?.[0];
            setReceipt(file);
            send({ type: "CHECKPOINT", choice: file ? "selected" : "missing" });
          }}/>
        </label>
        {!receipt && <label className="hint flex gap-2 items-start"><input type="checkbox" disabled={!state.can({ type: "CHECKPOINT", choice: "skipped" })} checked={checkpoint === "skipped"}
          onChange={e => send({ type: "CHECKPOINT", choice: e.target.checked ? "skipped" : "missing" })}/>Restore without a checkpoint. An older copy could be missing recent changes.</label>}
      </> : <>
        <p className="hint">Keep this private key separate from storage. You need it to restore, even if you remember your passphrase.</p>
        {moving ? <SensitiveExport disabled={!backup || busy} download={() => backup && save(backup)}/> :
          <Button className="w-full" variant="secondary" disabled={busy} onClick={async () => {
            if (!actor.getSnapshot().can({ type: "PREPARE" })) return;
            send({ type: "PREPARE" });
            try { const key = backup ?? await createVaultBackup(); setCandidate(key); save(key); }
            catch { send({ type: "INVALID" }); }
          }}><Download size={15}/>Download vault backup</Button>}
        {keyReady && <p className="hint" role="status">Download requested. Check that you have the file before continuing.</p>}
      </>}
      {error && <p role="alert">{error}</p>}
    </section>
    <section className="surface space-y-3">
      <h2>2. Connect {name}</h2>
      <CloudAccessForm allowSetup={!restore} key={kind + restore} kind={kind} disabled={!backup || !state.can({ type: "CONNECT" })}
        label={moving ? "Move to " + name : restore ? "Restore from " + name : "Create " + name + " vault"}
        onConnect={async (target, access, active) => {
          if (!backup || !active()) return;
          if (actor.getSnapshot() !== state || !state.can({ type: "CONNECT" }))
            throw new StorageError("Setup changed. Review your choices and connect again.");
          if (receipt && receipt.size > 16384) throw new StorageError("Choose a Keyvault checkpoint file.");
          send({ type: "CONNECT" });
          try {
            await install(mode, await location(target), access, backup, active, await receipt?.text());
            send({ type: "INSTALLED" });
            cancel();
          } catch (reason) {
            send({ type: "FAILED" });
            throw reason;
          }
        }}/>
    </section>
  </main>;
}
