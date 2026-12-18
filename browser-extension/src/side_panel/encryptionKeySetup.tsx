import { SensitiveExport } from "../components/SensitiveExport";
import { CustomSeparator } from "@/components/CustomSeparator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChainSelectionScreen } from "@/components/ChainSelectionScreen";
import { NUM_ENTRIES, PUBKEY } from "@/constants/hookVariables";
import { DASHBOARD, WELCOME } from "@/constants/steps";
import { CHAIN_CONFIGS } from "@/constants/chains";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useCryptoKeyManager } from "@/hooks/useCryptoKey";
import { useEnabledChains, getChainWithMostEntries } from "@/hooks/useEnabledChains";
import { useChain } from "@/side_panel/chain";
import { logger } from "@/utils/logger";
import { openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import { discoverAccounts, ChainAccountInfo, ChainStatus } from "@/utils/discoverAccounts";
import { download } from "@/utils/utility";
import { useEffect, useState } from "react";
import { Hex } from "viem";
import { CheckCircle2, XCircle, AlertCircle, Loader2 } from "lucide-react";

type DiscoveryState = "loading" | "complete";
type UserAction = "pending" | "chainSelection" | "import" | "reset";

type EncryptionKeySetupProps = {
  setStep: (step: number) => void;
};
export const EncryptionKeySetup = ({ setStep }: EncryptionKeySetupProps) => {
  const [pubkey, setPubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [backup, setBackup, _, generateKeyHandler, keyLoaded] = useCryptoKeyManager();
  const [numOnChain, setNumOnChain] = useBrowserStoreLocal<number>(
    NUM_ENTRIES,
    -1
  );
  const { chainId, switchChain } = useChain();
  const { setEnabledChainIds } = useEnabledChains();

  // Multi-chain discovery state
  const [discoveryState, setDiscoveryState] = useState<DiscoveryState>("loading");
  const [allChainStatuses, setAllChainStatuses] = useState<ChainStatus[]>([]);
  const [discoveredAccounts, setDiscoveredAccounts] = useState<ChainAccountInfo[]>([]);
  const [userAction, setUserAction] = useState<UserAction>("pending");
  const [selectedChain, setSelectedChain] = useState<ChainAccountInfo | null>(null);

  // Go back to pubkey entry step
  const handleBack = () => {

    // Clear pubkey to allow re-entry
    setPubkey("");
    // Go back to welcome step
    setStep(WELCOME);
  };

  // Discover accounts across all chains (runs once per pubkey)
  useEffect(() => {
    if (!pubkey) {
      return;
    }

    let cancelled = false;
    setDiscoveryState("loading");

    discoverAccounts(pubkey as Hex).then((result) => {
      if (cancelled) return;
      setAllChainStatuses(result.allChains);
      setDiscoveredAccounts(result.accounts);
      setDiscoveryState("complete");

      // If single account found, auto-select and auto-enable it
      if (result.accounts.length === 1) {
        const singleAccount = result.accounts[0];
        setSelectedChain(singleAccount);
        setEnabledChainIds([singleAccount.chainId]);
        switchChain(singleAccount.chainId, true);
        setNumOnChain(singleAccount.numEntries);
      }
    }).catch(() => {
      if (!cancelled) setKeyError("Discovery failed. Reopen the panel to retry.");
    });
    return () => { cancelled = true; };
  }, [pubkey]);

  // Generating a key requires a deliberate action after the encrypted store loads.
  const [freshKey, setFreshKey] = useState<string>();
  const [keyError, setKeyError] = useState("");
  const [generating, setGenerating] = useState(false);

  type CreatingOrResetingAccountProps = {
    isNew: boolean;
  };

  const CreatingOrResetingAccount = ({
    isNew,
  }: CreatingOrResetingAccountProps) => {
    const [showImport, setShowImport] = useState(false);

    // Import vault backup flow for new accounts
    if (showImport) {
      return <ImportKeyFlow onBack={() => setShowImport(false)} />;
    }

    return (
      <div className="page">
        <h1 className="text-[22px]">
          {isNew ? "No account was detected" : "Account reset"}
        </h1>
        {allChainStatuses.some(status => status.status === "error") &&
          <p role="alert">Some networks were unavailable. Import your existing backup if you already have a vault.</p>}
        {!backup && <Button disabled={!keyLoaded || generating} onClick={async () => {
          setGenerating(true);
          try { setFreshKey(await generateKeyHandler()); }
          catch { setKeyError("Unable to save your vault key. Please retry."); }
          finally { setGenerating(false); }
        }}>Generate new vault key</Button>}
        {keyError && <p role="alert">{keyError}</p>}
        {backup && <>
        <p className="hint">
          Save this unencrypted backup somewhere safe. Anyone with the file can read your vault and sign sync updates.
        </p>
        {freshKey && "format" in backup && backup.publicKey === freshKey ?
          <Button onClick={() => download(backup, "keyvault_backup.json")}>Download vault backup</Button> :
          <SensitiveExport download={() => download(backup, "format" in backup ? "keyvault_backup.json" : "encryption_key.json")} />}

        <p className="hint">When ready, click "Done with setup".</p>
        <Button
          className="rounded-lg"
          onClick={() => setStep(DASHBOARD)}
        >
          Done with setup
        </Button>

        </>}
        {isNew && (
          <>
            <CustomSeparator text="Or" />
            <p className="text-sm text-slate-300">
              Already have a vault backup or an older encryption key?
            </p>
            <Button
              variant="outline"
              className="rounded-lg"
              onClick={() => setShowImport(true)}
            >
              Import existing backup
            </Button>
          </>
        )}

        <Button
          variant="ghost"
          className="mt-4 text-muted-foreground hover:text-white"
          onClick={handleBack}
        >
          ← Use a different wallet
        </Button>
      </div>
    );
  };

  // Reusable import key flow component
  const ImportKeyFlow = ({ onBack }: { onBack?: () => void }) => {
    const [candidate, setCandidate] = useState<VaultBackup | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [fileErrorMessage, setFileErrorMessage] = useState<string | null>(null);

    const importBackup = async () => {
      setErrorMessage(null);
      if (!candidate) return;
      try {
        await openVaultKeys(candidate);
        await setBackup(candidate);
        setStep(DASHBOARD);
      } catch (e) {
        setErrorMessage("Unable to open this backup. Check the file and try again.");
      }
    };

    const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result as string) as VaultBackup;
          setCandidate(parsed);
        } catch (e) {
          setFileErrorMessage("Invalid backup file");
        }
      };
      reader.readAsText(file);
    };

    const parsePastedBackup = () => {
      const text = (
        document.getElementById("backupInput") as HTMLInputElement
      ).value;
      try {
        const parsed = JSON.parse(text) as VaultBackup;
        setCandidate(parsed);
      } catch (e) {
        setErrorMessage("Invalid JSON format");
      }
    };

    useEffect(() => {
      if (candidate) importBackup();
    }, [candidate]);

    return (
      <div className="page">
        <h1 className="text-[22px]">Import vault backup</h1>
        <p className="hint">
          Select your vault backup or legacy encryption key JSON file.
        </p>
        <Input
          type="file"
          id="backup-file-selector"
          className="cursor-pointer w-full"
          onChange={handleFileUpload}
        />
        {fileErrorMessage && (
          <p className="text-red-400">{fileErrorMessage}</p>
        )}

        <CustomSeparator text="Alternatively" />

        <p className="text-sm">
          Paste the contents of your backup here.
        </p>
        <Textarea id="backupInput" autoComplete="off" spellCheck={false} className="min-h-24" />
        {errorMessage && <p className="text-red-400">{errorMessage}</p>}
        <Button className="rounded-lg" onClick={parsePastedBackup}>
          Import key
        </Button>

        {onBack && (
          <Button
            variant="ghost"
            className="mt-4 text-muted-foreground hover:text-white"
            onClick={onBack}
          >
            ← Back
          </Button>
        )}
      </div>
    );
  };

  const ExistingAccount = () => {
    const [importAccount, setImportAccount] = useState<boolean | null>(null);

    logger.debug("ExistingAccount");

    if (importAccount === null) {
      return (
        <div className="page">
          <h1 className="text-[22px]">Account found</h1>
          <p className="hint">
            Would you like to restore your vault backup or reset your account?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              className="rounded-lg"
              onClick={() => setImportAccount(true)}
            >
              Import vault backup
            </Button>
            <Button
              className="rounded-lg"
              onClick={() => setImportAccount(false)}
            >
              Reset account
            </Button>
          </div>
          <Button
            variant="ghost"
            className="mt-4 text-muted-foreground hover:text-white"
            onClick={handleBack}
          >
            ← Use a different wallet
          </Button>
        </div>
      );
    } else if (importAccount) {
      return <ImportKeyFlow onBack={() => setImportAccount(null)} />;
    } else {
      return <CreatingOrResetingAccount isNew={false} />;
    }
  };

  // Chain status icon component
  const ChainStatusIcon = ({ status }: { status: ChainStatus }) => {
    if (discoveryState === "loading") {
      return <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />;
    }
    switch (status.status) {
      case "found":
        return <CheckCircle2 className="w-5 h-5 text-green-500" />;
      case "not_found":
        return <XCircle className="w-5 h-5 text-red-500" />;
      case "error":
        return <AlertCircle className="w-5 h-5 text-yellow-500" />;
    }
  };

  // Chain selection handler for multi-chain scenarios
  const handleSelectChain = (account: ChainAccountInfo) => {
    logger.info(`User selected ${account.chainName} with ${account.numEntries} entries`);
    setSelectedChain(account);
    switchChain(account.chainId, true);
    setNumOnChain(account.numEntries);
  };

  // Handle chain selection completion from ChainSelectionScreen
  const handleChainSelectionComplete = (selectedChainIds: number[]) => {
    // Store enabled chain IDs
    setEnabledChainIds(selectedChainIds);

    // Find the chain with the most entries to use as the primary chain
    const primaryChainId = getChainWithMostEntries(discoveredAccounts);
    const primaryAccount = discoveredAccounts.find(
      (a) => a.chainId === primaryChainId
    );

    if (primaryAccount) {
      setSelectedChain(primaryAccount);
      switchChain(primaryAccount.chainId, true);
      setNumOnChain(primaryAccount.numEntries);
    }

    // Proceed to import screen
    setUserAction("import");
  };

  // Handle import action
  const handleImport = () => {
    if (selectedChain) {
      switchChain(selectedChain.chainId, true);
      setNumOnChain(selectedChain.numEntries);
    }
    setUserAction("import");
  };

  // Handle reset action
  const handleReset = () => {
    setNumOnChain(0);
    setUserAction("reset");
  };

  // If user chose to import, show import UI
  if (userAction === "import") {
    return <ExistingAccount />;
  }

  // If user chose to reset or no accounts found, show new account UI
  if (userAction === "reset" || (discoveryState === "complete" && discoveredAccounts.length === 0)) {
    return <CreatingOrResetingAccount isNew={userAction !== "reset"} />;
  }

  // If multiple chains found and user hasn't selected chains yet, show chain selection screen
  if (userAction === "chainSelection" || (discoveryState === "complete" && discoveredAccounts.length > 1 && userAction === "pending")) {
    return (
      <ChainSelectionScreen
        discoveredChains={discoveredAccounts}
        onContinue={handleChainSelectionComplete}
      />
    );
  }

  // Check if a chain is currently selected
  const isChainSelected = (cId: number) => {
    if (selectedChain) return selectedChain.chainId === cId;
    if (discoveredAccounts.length === 1) return discoveredAccounts[0].chainId === cId;
    return false;
  };

  // Get the active chain (selected or single found)
  const activeChain = selectedChain || (discoveredAccounts.length === 1 ? discoveredAccounts[0] : null);

  // Main discovery view
  return (
    <div className="page">
      <h1 className="text-[22px]">
        {discoveryState === "loading" ? "Searching for existing accounts" : "Accounts search"}
      </h1>

      {keyError && <p role="alert">{keyError}</p>}
      {/* Chain status list */}
      <div className="flex flex-col gap-2 mt-4">
        {discoveryState === "loading" ? (
          // Show placeholder rows while loading
          Object.values(CHAIN_CONFIGS).map((config) => (
            <div
              key={config.chain.id}
              className="flex items-center justify-between p-3 rounded-lg bg-card"
            >
              <span className="text-sm">{config.name}</span>
              <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
            </div>
          ))
        ) : (
          // Show actual results
          allChainStatuses.map((status) => {
            const isFound = status.status === "found";
            const isSelected = isChainSelected(status.chainId);

            return (
              <div
                key={status.chainId}
                className={`flex items-center justify-between p-3 rounded-lg transition-all ${
                  isSelected
                    ? "bg-slate-700 border-2 border-green-500"
                    : isFound
                    ? "bg-card border border-slate-600 cursor-pointer hover:bg-slate-700 hover:border-green-500/50"
                    : "bg-card/50"
                }`}
                onClick={() => {
                  if (isFound) {
                    const account = discoveredAccounts.find(a => a.chainId === status.chainId);
                    if (account) handleSelectChain(account);
                  }
                }}
              >
                <div className="flex items-center gap-3">
                  <ChainStatusIcon status={status} />
                  <span className={`text-sm ${isFound ? "text-white" : "text-muted-foreground"}`}>
                    {status.chainName}
                  </span>
                </div>
                {isFound && (
                  <span className="text-sm text-green-400">
                    {status.numEntries} credential{status.numEntries !== 1 ? "s" : ""}
                  </span>
                )}
                {status.status === "error" && (
                  <span className="text-xs text-yellow-400">unavailable</span>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Action buttons - shown after discovery completes */}
      {discoveryState === "complete" && discoveredAccounts.length > 0 && (
        <div className="flex flex-col gap-4 mt-6">
          {activeChain ? (
            <>
              <p className="text-sm text-center text-slate-300">
                Using <span className="text-white font-medium">{activeChain.chainName}</span>
              </p>
              <div className="flex flex-wrap gap-2 justify-center">
                <Button
                  className="rounded-lg"
                  onClick={handleImport}
                >
                  Import vault backup
                </Button>
                <Button
                  className="rounded-lg"
                  variant="outline"
                  onClick={handleReset}
                >
                  Reset account
                </Button>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground text-center">
              Select a chain above to continue
            </p>
          )}
        </div>
      )}
    </div>
  );
};
