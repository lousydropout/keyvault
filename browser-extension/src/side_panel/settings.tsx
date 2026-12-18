import { useOperation } from "../hooks/useOperation";
import { useWorkflow } from "../hooks/useWorkflow";
import { importsMachine } from "../machines/settings.machine";
import { VerifyBackups } from "./VerifyBackups";
import { ConnectionFiles } from "./SyncConnections";
import { BrowserTransfer } from "./BrowserTransfer";
import { SiteIconSettings } from "./siteIcons";
import { SettingsGroup } from "@/components/SettingsGroup";
import { lazy, Suspense } from "react";
import { SensitiveExport } from "../components/SensitiveExport";
import { PasskeySettings } from "./passkeys";
import { ProtectionSettings } from "@/components/Protection";
import { readLatest } from "@/utils/loginIndex";
import { sessionId, sessionExpired, vaultFrequency } from "@/utils/localVault";
import { PrivacyNotice } from "@/components/PrivacyNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CopyButton } from "@/components/CopyButton";
import { Database, Download, Globe, Wallet, Layers, LogOut } from "lucide-react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { LogoutContext } from "./logoutContext";
import { GitHubReposSection } from "@/components/GitHubReposSection";
import { useGitHubRepos } from "@/hooks/useGitHubRepos";
import { Switch } from "@/components/ui/switch";
import { EnabledChainsSection } from "@/components/EnabledChainsSection";
import {
  CREDS_BY_URL,
  MODIFIED_ENCRYPTEDS,
  PENDING_CREDS,
  PUBKEY,
} from "@/constants/hookVariables";
import { useBrowserStoreLocal, useStoreSelection } from "@/hooks/useBrowserStore";
import { useCryptoKeyManager } from "@/hooks/useCryptoKey";
import { useEnabledChains } from "@/hooks/useEnabledChains";
import {
  Cred,
  isPasswordAdditionCred,
  CredsByUrl,
  flattenCredsByUrl,
  getCredsByUrl,
  mergeCredsByUrl,
} from "@/utils/credentials";
import {
  credentialsToCSV,
  encryptLoginBackup,
  decryptAndParseCSV,
  isEncryptedCSV,
  mergeImportedCredentials,
} from "@/utils/csv";
import { discoverAccounts, ChainStatus } from "@/utils/discoverAccounts";
import { Hex } from "viem";
import { hardhat } from "viem/chains";
import { ChangeEvent, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

const BrowserImport = lazy(() => import("../components/BrowserImport"));
const AuthenticatorTransfer = lazy(async () => ({
  default: (await import("../components/AuthenticatorTransfer")).AuthenticatorTransfer,
}));

const downloadJSON = (data: unknown, filename: string) => {
  const jsonString = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonString], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const downloadCSV = (content: string, filename: string) => {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

type ImportStatus =
  | { type: "idle" }
  | { type: "success"; count: number; skipped: number }
  | { type: "error"; message: string };

type GitHubStatus = { provider?: string; repo: string; pending: number; status: string };

function LogoutSection({ github, pending, download }: {
  github?: GitHubStatus;
  pending: number;
  download?: () => void;
}) {
  const logout = useContext(LogoutContext);
  const [accepted, setAccepted] = useState<number>();
  if (!logout) return null;
  return <SettingsGroup title="Log out" icon={LogOut} detail="Clears the vault from this browser">
    <p className="hint">Logging out removes local data, including unsynced changes, and returns you to setup. {vaultFrequency() !== "device" && <>To keep your data here, use <strong>Lock vault</strong> instead.</>}</p>
    <AlertDialog onOpenChange={() => setAccepted(undefined)}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="w-full text-rose-300">Review logout</Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="w-[calc(100%-2rem)] max-w-sm max-h-[90vh] overflow-y-auto rounded-xl p-4">
        <AlertDialogTitle>Log out of this browser?</AlertDialogTitle>
        <AlertDialogDescription>
          This clears Keyvault’s logins, authenticator keys, passkeys, contacts, message keys, vault keys, tokens, received secrets and settings from this browser profile. Remote copies stay in place.
          {!github && " Wallet contacts exist only here. Logging out permanently removes this address book."}
        </AlertDialogDescription>
        <div className="rounded-lg bg-card p-3 space-y-2">
          {github && <div>
            <p className="font-medium">{github.repo}</p>
            <p className="hint">{github.provider ?? "GitHub"} · {github.status}</p>
          </div>}
          {pending > 0 && <p className="text-amber-200">
            {pending === 1 ? "1 pending change" : pending + " pending changes"}. Cancel and sync first to keep your latest edits.
          </p>}
          <p className="hint">{github
            ? "To restore, you’ll need the vault backup file and access to the same " + (github.provider ?? "GitHub") + " storage. A local recovery code cannot restore cleared data."
            : "Save your vault backup file and export your logins before logging out. A local recovery code cannot restore cleared data."}</p>
          {download && <SensitiveExport download={download} />}
        </div>
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 mt-0.5 shrink-0" checked={accepted === pending}
            onChange={event => setAccepted(event.target.checked ? pending : undefined)} />
          I understand that unsynced changes will be lost.
        </label>
        <div className="flex flex-col gap-2">
          <Button variant="destructive" disabled={accepted !== pending} onClick={logout}>Log out and clear local vault</Button>
          <AlertDialogCancel className="mt-0">Cancel</AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  </SettingsGroup>;
}

const rowCount = (rows: Cred[]) => rows.length;

// Only the explicit import/transfer workflow needs a live comparison against
// existing records. Unmount it on close to release both collections.
function ImportLogins({ children }: { children: (logins: import("@/utils/credentials").PasswordAdditionCred[]) => React.ReactNode }) {
  const [confirmed, , ready, failure] = useBrowserStoreLocal<CredsByUrl>(CREDS_BY_URL, {});
  const [pending, , loaded, error] = useBrowserStoreLocal<Cred[]>(PENDING_CREDS, []);
  const logins = useMemo(() => flattenCredsByUrl(mergeCredsByUrl(confirmed, getCredsByUrl(pending)))
    .filter(isPasswordAdditionCred), [confirmed, pending]);
  if (failure || error) return <p role="alert">Cannot read saved logins. Reopen the vault.</p>;
  return ready && loaded ? children(logins) : <p role="status">Checking logins…</p>;
}

export const Settings = ({github, onGitHub, onCloud, canMove}: {onCloud?: () => void; github?: GitHubStatus; onGitHub?: () => void; canMove?: boolean}) => {
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [backup, , cryptoKey, , , keys] = useCryptoKeyManager();
  const [pendingCount, setPendingCreds, loaded] = useStoreSelection<Cred[], number>(PENDING_CREDS, [], rowCount);
  const [, setModifiedEncrypteds] = useBrowserStoreLocal<boolean>(
    MODIFIED_ENCRYPTEDS,
    false
  );
  const [devMode, setDevMode] = useBrowserStoreLocal<boolean>("devMode", false);
  const { removeChain } = useEnabledChains();

  const handleDevModeChange = useCallback(
    (enabled: boolean) => {
      setDevMode(enabled);
      if (!enabled) {
        removeChain(hardhat.id);
      }
    },
    [setDevMode, removeChain]
  );

  const [walletOpen, setWalletOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [imports, transition] = useWorkflow(importsMachine);
  const wizard = imports.value === "passwords" || imports.value === "authenticators" ? imports.value : undefined;
  const [importStatus, setImportStatus] = useState<ImportStatus>({
    type: "idle",
  });
  const isImporting = imports.matches("reading") || imports.matches("merging");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Chain discovery state
  const [chainStatuses, setChainStatuses] = useState<ChainStatus[]>([]);
  const { busy: isDiscovering, begin, done } = useOperation();

  const walletMode = !github;
  // Only contact RPC providers when the wallet section is requested.
  useEffect(() => {
    if (!walletMode || !pubkey || !walletOpen) {
      setChainStatuses([]);
      return;
    }

    let active = true;
    const discover = async () => {
      if (!begin()) return;
      try {
        const result = await discoverAccounts(pubkey as Hex);
        if (active) setChainStatuses(result.allChains);
      } catch {
        if (active) setChainStatuses([]);
      } finally {
        if (active) done();
      }
    };

    discover();
    return () => { active = false; done(); };
  }, [walletMode, pubkey, walletOpen, begin, done]);

  const prepareCSV = async () => {
    const csv = credentialsToCSV(await readLatest());
    const timestamp = new Date().toISOString().split("T")[0];
    return () => downloadCSV(csv, `keyvault_credentials_${timestamp}.csv`);
  };

  const handleExportEncryptedJSON = async () => {
    if (!cryptoKey) {
      return;
    }
    const session = sessionId();
    const encrypted = await encryptLoginBackup(cryptoKey, await readLatest());
    if (sessionId() !== session || sessionExpired()) return;
    const timestamp = new Date().toISOString().split("T")[0];
    downloadJSON(encrypted, `keyvault_credentials_${timestamp}.encrypted.json`);
  };

  const handleFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    if (!transition({ type: "JSON" })) return;
    setImportStatus({ type: "idle" });

    try {
      const content = await file.text();

      if (!isEncryptedCSV(content)) {
        setImportStatus({ type: "error", message: "Choose an encrypted Keyvault JSON export. For CSV files, use Import from Chrome or Brave." });
        return;
      }
      if (!cryptoKey) {
        setImportStatus({ type: "error", message: "Encryption key unavailable. Reopen the vault and retry." });
        return;
      }
      const result = await decryptAndParseCSV(cryptoKey, content);
      if (!result.success) {
        setImportStatus({ type: "error", message: result.error });
        return;
      }
      const importedCreds = result.credentials;

      if (importedCreds.length === 0) {
        setImportStatus({
          type: "error",
          message: "No credentials found in the file.",
        });
        return;
      }

      if (!transition({ type: "MERGE" })) return;
      const newCreds = mergeImportedCredentials(await readLatest(), importedCreds);
      const skippedCount = importedCreds.length - newCreds.length;

      if (newCreds.length === 0) {
        setImportStatus({
          type: "success",
          count: 0,
          skipped: skippedCount,
        });
        return;
      }

      await setPendingCreds((prev) => [...prev, ...newCreds]);
      setModifiedEncrypteds(true);

      setImportStatus({
        type: "success",
        count: newCreds.length,
        skipped: skippedCount,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to import file";
      setImportStatus({ type: "error", message });
    } finally {
      transition({ type: "FINISH" });
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const repositories = useGitHubRepos();
  const [exportError, setExportError] = useState(false);
  const downloadBackup = backup && cryptoKey
    ? () => downloadJSON(backup, "format" in backup ? "keyvault_backup.json" : "encryption_key.json")
    : undefined;
  function closeWizard() {
    const trigger = wizard;
    transition({ type: "CLOSE" });
    requestAnimationFrame(() => document.getElementById("import-" + trigger)?.focus());
  }
  if (wizard) return <ImportLogins>{logins => wizard === "authenticators" ? <Suspense fallback={<p role="status">Loading authenticators…</p>}><AuthenticatorTransfer logins={logins}
    repo={github?.repo} vaultKey={cryptoKey} download={downloadJSON}
    close={closeWizard} /></Suspense> :
    <Suspense fallback={<p role="status">Loading password import…</p>}>
      <BrowserImport logins={logins} github={github} close={closeWizard} />
    </Suspense>}</ImportLogins>;
  return <main className="page">
    <div>
      <h1>Settings</h1>
      <p className="hint mt-1">{github ? (github.provider ?? "GitHub") + " · " + github.status : "Wallet vault"}{loaded && !!(github?.pending ?? pendingCount) && " · Changes pending"}</p>
    </div>
    <ProtectionSettings />
    <PasskeySettings />
    {import.meta.env.MODE !== "firefox" && <BrowserTransfer vaultKey={cryptoKey} keys={github ? keys : null} />}
    {github && <SiteIconSettings />}
    {github && keys && import.meta.env.MODE !== "firefox" && <VerifyBackups keys={keys}/>}
    {!github && <SettingsGroup title="Wallet and storage" icon={Wallet} open={walletOpen} onChange={setWalletOpen}
      detail="Check networks or change storage">
    <section className="surface space-y-3">
      <h2 className="flex items-center gap-2"><Wallet size={16} className="text-violet-300" />Wallet address</h2>
      <div className="row">
        <span className="font-mono text-[13px] text-muted-foreground">{pubkey || "No wallet connected"}</span>
        {pubkey && <CopyButton value={pubkey} label="Copy wallet address" />}
      </div>
    </section>
    <section className="surface space-y-2">
      <h2 className="flex items-center gap-2"><Layers size={16} className="text-violet-300" />Enabled chains</h2>
      <EnabledChainsSection chainStatuses={chainStatuses} isLoading={isDiscovering} devMode={devMode} />
    </section>
    <GitHubReposSection {...repositories} />
    {onGitHub && <section className="surface space-y-3">
      <h2>Change primary storage</h2>
      <p className="hint">Choose a new location for sync and restore. This profile will stop checking blockchains. Existing backups stay in place.</p>
      {!canMove && <p className="hint text-amber-200">Check Sync and turn off automatic server sync before switching.</p>}
      <Button className="w-full" variant="secondary" disabled={!canMove} onClick={onGitHub}>Move vault to GitHub</Button>
      {onCloud && <Button className="w-full" variant="secondary" disabled={!canMove} onClick={onCloud}>Move to S3 or Google Drive</Button>}
    </section>}
    </SettingsGroup>}
    <SettingsGroup title="Import and export" icon={Database} open={transferOpen} onChange={setTransferOpen}
      detail={isImporting ? "Import in progress…" : github ? "Logins, authenticators and sync connections" : "Browser logins, authenticators and JSON"}>
      <p className="hint">Import into {github ? github.repo : "this wallet vault"}. Check your destination before saving.</p>
      <Button className="w-full" id="import-passwords" disabled={!loaded || isImporting}
        onClick={() => { setImportStatus({type: "idle"}); transition({ type: "PASSWORDS" }); }}>Import from Chrome or Brave</Button>
      <p className="hint">Preview a password CSV and choose which logins to save.</p>
      <Button variant="outline" className="w-full" id="import-authenticators" disabled={!loaded || isImporting}
        onClick={() => transition({ type: "AUTHENTICATORS" })}>Transfer authenticators</Button>
      <p className="hint">Scan a setup QR, move accounts from Google Authenticator or back up just your codes.</p>
      <p className="hint">Encrypted JSON includes passwords, additional websites, authenticator keys and passkeys. It excludes sync connections. Keep your vault backup separately to decrypt it.</p>
      <Button variant="secondary" className="w-full" disabled={!cryptoKey || !loaded}
        onClick={() => { setExportError(false); void handleExportEncryptedJSON().catch(() => setExportError(true)); }}>
        Export encrypted JSON
      </Button>
      {exportError && <p role="alert">Could not export logins.</p>}
      <Input ref={fileInputRef} type="file" accept=".json" onChange={handleFileSelect}
        className="hidden" aria-label="Select encrypted JSON" />
      <Button variant="outline" className="w-full" onClick={handleImportClick} disabled={isImporting || !loaded}>
        {isImporting ? "Importing…" : "Import encrypted JSON"}
      </Button>
      {importStatus.type === "success" && <p role="status" className="text-emerald-300">
        Imported {importStatus.count}. Skipped {importStatus.skipped} duplicates.
      </p>}
      {importStatus.type === "error" && <p role="alert">{importStatus.message}</p>}
      <details>
        <summary className="hint">Export unencrypted CSV</summary>
        <p className="hint my-2">This file exposes your passwords and omits additional websites, authenticator keys and passkeys.</p>
        <SensitiveExport csv disabled={!loaded} prepare={prepareCSV} />
      </details>
      {github && keys && <ConnectionFiles keys={keys} download={downloadJSON}/>}
    </SettingsGroup>
    {!transferOpen && (exportError || importStatus.type === "error") && <p role="alert">Open Import and export to review the error.</p>}
    <SettingsGroup title="Vault backup" icon={Download} detail="Download your key file for recovery">
      <p className="hint">Store this key file securely. Anyone with it can read encrypted vault data and sign sync updates. Export your logins separately.</p>
      <SensitiveExport download={downloadBackup} />
    </SettingsGroup>
    {!github && import.meta.env.MODE !== "chrome" && <section className="surface row">
      <div>
        <label htmlFor="dev-mode" className="flex items-center gap-2 font-medium"><Globe size={16} />Developer mode</label>
        <p className="hint mt-1">Enable localhost for testing.</p>
      </div>
      <Switch id="dev-mode" checked={devMode} onCheckedChange={handleDevModeChange} />
    </section>}
    <details className="hint space-y-2">
      <summary className="py-1 text-violet-300">Privacy and site access</summary>
      <PrivacyNotice />
    </details>
    <LogoutSection github={github} pending={github?.pending ?? pendingCount ?? 0} download={downloadBackup} />
  </main>;
};
