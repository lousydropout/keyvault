import { useOperation } from "../hooks/useOperation";
import { useWorkflow } from "../hooks/useWorkflow";
import { importsMachine } from "../machines/settings.machine";
import { VerifyBackups } from "./VerifyBackups";
import { SolidScreen } from "@/components/SolidScreen";
import { mountFiles, downloadJSON } from "./settingsFiles.solid";
import type { CloudStatus } from "./logout.solid";
import { BrowserTransfer } from "./BrowserTransfer";
import { SiteIconSettings } from "./siteIcons";
import { SettingsGroup } from "@/components/SettingsGroup";
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { PasskeySettings } from "./passkeys";
import { ProtectionSettings } from "@/components/Protection";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/CopyButton";
import { Wallet, Layers } from "lucide-react";
import { LogoutContext } from "./logoutContext";
import { GitHubReposSection } from "@/components/GitHubReposSection";
import { useGitHubRepos } from "@/hooks/useGitHubRepos";
import { EnabledChainsSection } from "@/components/EnabledChainsSection";
import {
  CREDS_BY_URL,
  MODIFIED_ENCRYPTEDS,
  PENDING_CREDS,
  PUBKEY,
} from "@/constants/hookVariables";
import { useBrowserStoreLocal, useStoreSelection, useStoreWriter } from "@/hooks/useBrowserStore";
import { useCryptoKeyManager } from "@/hooks/useCryptoKey";
import { useEnabledChains } from "@/hooks/useEnabledChains";
import {
  type Cred,
  type PasswordAdditionCred,
  isPasswordAdditionCred,
  type CredsByUrl,
  flattenCredsByUrl,
  getCredsByUrl,
  mergeCredsByUrl,
} from "@/utils/credentials";
import { discoverAccounts, ChainStatus } from "@/utils/discoverAccounts";
import { Hex } from "viem";
import { hardhat } from "viem/chains";

const BrowserImport = lazy(() => import("../components/BrowserImport"));
const AuthenticatorTransfer = lazy(async () => ({
  default: (await import("../components/AuthenticatorTransfer")).AuthenticatorTransfer,
}));

const rowCount = (rows: Cred[]) => rows.length;

// Only the explicit import/transfer workflow needs a live comparison against
// existing records. Unmount it on close to release both collections.
function ImportLogins({ children }: { children: (logins: PasswordAdditionCred[]) => ReactNode }) {
  const [confirmed, , ready, failure] = useBrowserStoreLocal<CredsByUrl>(CREDS_BY_URL, {});
  const [pending, , loaded, error] = useBrowserStoreLocal<Cred[]>(PENDING_CREDS, []);
  const logins = useMemo(() => flattenCredsByUrl(mergeCredsByUrl(confirmed, getCredsByUrl(pending)))
    .filter(isPasswordAdditionCred), [confirmed, pending]);
  if (failure || error) return <p role="alert">Cannot read saved logins. Reopen the vault.</p>;
  return ready && loaded ? children(logins) : <p role="status">Checking logins…</p>;
}

type WalletOptions = { onCloud?: () => void; onGitHub?: () => void; canMove?: boolean };

export function Settings({ github, ...wallet }: WalletOptions & { github?: CloudStatus }) {
  const [backup, , cryptoKey, , , keys] = useCryptoKeyManager();
  const [pendingCount, , loaded] = useStoreSelection<Cred[], number>(PENDING_CREDS, [], rowCount);
  const setModifiedEncrypteds = useStoreWriter(MODIFIED_ENCRYPTEDS, false);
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

  const [transferOpen, setTransferOpen] = useState(false);
  const [imports, transition] = useWorkflow(importsMachine);
  const wizard = imports.value === "passwords" || imports.value === "authenticators" ? imports.value : undefined;
  const isImporting = imports.matches("reading") || imports.matches("merging");
  const logout = useContext(LogoutContext);

  const downloadBackup = backup && cryptoKey
    ? () => downloadJSON(backup, "format" in backup ? "keyvault_backup.json" : "encryption_key.json")
    : undefined;
  function closeWizard() {
    const trigger = wizard;
    transition({ type: "CLOSE" });
    requestAnimationFrame(() => document.getElementById("import-" + trigger)?.focus());
  }
  if (wizard) return <ImportLogins>{logins =>
    <Suspense fallback={<p role="status">{wizard === "authenticators" ? "Loading authenticators…" : "Loading password import…"}</p>}>
      {wizard === "authenticators"
        ? <AuthenticatorTransfer logins={logins} repo={github?.repo} vaultKey={cryptoKey} download={downloadJSON} close={closeWizard} />
        : <BrowserImport logins={logins} github={github} close={closeWizard} />}
    </Suspense>}
  </ImportLogins>;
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
    {!github && <SettingsGroup title="Wallet and storage" icon={Wallet}
      detail="Check networks or change storage">
      <WalletStorage {...wallet} devMode={devMode} />
    </SettingsGroup>}
    <SolidScreen mount={mountFiles} props={{
      keys, github, pending: github?.pending ?? pendingCount ?? 0, loaded, busy: isImporting,
      open: transferOpen, setOpen: setTransferOpen, transition, modified: () => void setModifiedEncrypteds(true),
      download: downloadBackup, devMode, changeDevMode: handleDevModeChange, logout,
    }} />
  </main>;
}

// Subscribe to wallet repository tokens and start discovery only while open.
function WalletStorage({ onGitHub, onCloud, canMove, devMode }: WalletOptions & { devMode: boolean }) {
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [chainStatuses, setChainStatuses] = useState<ChainStatus[]>([]);
  const { busy: isDiscovering, begin, done } = useOperation();

  useEffect(() => {
    if (!pubkey) {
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
  }, [pubkey, begin, done]);

  const repositories = useGitHubRepos();
  return <>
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
  </>;
}
