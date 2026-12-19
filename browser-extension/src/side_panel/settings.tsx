import { mountWallet, type WalletOptions } from "./walletSettings.solid";
import { useWorkflow } from "../hooks/useWorkflow";
import { importsMachine } from "../machines/settings.machine";
import { VerifyBackups } from "./VerifyBackups";
import { SolidScreen } from "@/components/SolidScreen";
import { mountFiles, downloadJSON } from "./settingsFiles.solid";
import type { CloudStatus } from "./logout.solid";
import { BrowserTransfer } from "./BrowserTransfer";
import { SiteIconSettings } from "./siteIcons";
import { lazy, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { PasskeySettings } from "./passkeys";
import { ProtectionSettings } from "@/components/Protection";
import { LogoutContext } from "./logoutContext";
import { useGitHubRepoActions } from "@/hooks/useGitHubRepoActions";
import {
  CREDS_BY_URL,
  MODIFIED_ENCRYPTEDS,
  PENDING_CREDS,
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

export function Settings({ github, ...wallet }: WalletOptions & { github?: CloudStatus }) {
  const [backup, , cryptoKey, , , keys] = useCryptoKeyManager();
  const [pendingCount, , loaded] = useStoreSelection<Cred[], number>(PENDING_CREDS, [], rowCount);
  const setModifiedEncrypteds = useStoreWriter(MODIFIED_ENCRYPTEDS, false);
  const [devMode, setDevMode] = useBrowserStoreLocal<boolean>("devMode", false);
  const { enabledChainIds, addChain, removeChain } = useEnabledChains();
  const repositories = useGitHubRepoActions();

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
    {!github && <SolidScreen mount={mountWallet} props={{
      ...wallet, devMode, enabledChainIds, addChain, removeChain, ...repositories,
    }} />}
    <SolidScreen mount={mountFiles} props={{
      keys, github, pending: github?.pending ?? pendingCount ?? 0, loaded, busy: isImporting,
      open: transferOpen, setOpen: setTransferOpen, transition, modified: () => void setModifiedEncrypteds(true),
      download: downloadBackup, devMode, changeDevMode: handleDevModeChange, logout,
    }} />
  </main>;
}
