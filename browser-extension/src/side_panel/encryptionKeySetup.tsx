import { useOperation } from "../hooks/useOperation";
import { useWorkflow } from "../hooks/useWorkflow";
import { walletSetupMachine } from "../machines/wallet.machine";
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
import { useEffect, useRef, useState } from "react";
import { Hex } from "viem";
import { CheckCircle2, XCircle, AlertCircle, Loader2 } from "lucide-react";

type EncryptionKeySetupProps = {
  setStep: (step: number) => void;
};
export const EncryptionKeySetup = ({ setStep }: EncryptionKeySetupProps) => {
  const [pubkey, setPubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [backup, setBackup, , generateKeyHandler, keyLoaded] = useCryptoKeyManager();
  const [, setNumOnChain] = useBrowserStoreLocal<number>(
    NUM_ENTRIES,
    -1
  );
  const { switchChain } = useChain();
  const { setEnabledChainIds } = useEnabledChains();

  // Multi-chain discovery state
  const [state, transition] = useWorkflow(walletSetupMachine);
  const [allChainStatuses, setAllChainStatuses] = useState<ChainStatus[]>([]);
  const [discoveredAccounts, setDiscoveredAccounts] = useState<ChainAccountInfo[]>([]);
  const [selectedChain, setSelectedChain] = useState<ChainAccountInfo | null>(null);

  // Go back to pubkey entry step
  const handleBack = () => {

    // Clear pubkey to allow re-entry
    setPubkey("");
    // Go back to welcome step
    setStep(WELCOME);
  };

  // Choosing a chain changes switchChain itself. Do not restart discovery
  // (or interrupt an import) when the selection is applied.
  const switchCurrent = useRef(switchChain);
  useEffect(() => { switchCurrent.current = switchChain; }, [switchChain]);

  // Discover accounts across all chains (runs once per pubkey)
  useEffect(() => {
    if (!pubkey) {
      return;
    }

    let cancelled = false;
    transition({ type: "DISCOVER" });
    setSelectedChain(null);
    setKeyError("");
    setFreshKey(undefined);

    discoverAccounts(pubkey as Hex).then((result) => {
      if (cancelled) return;
      setAllChainStatuses(result.allChains);
      setDiscoveredAccounts(result.accounts);
      transition({ type: "FOUND", count: result.accounts.length });

      // If single account found, auto-select and auto-enable it
      if (result.accounts.length === 1) {
        const singleAccount = result.accounts[0];
        setSelectedChain(singleAccount);
        setEnabledChainIds([singleAccount.chainId]);
        switchCurrent.current(singleAccount.chainId, true);
        setNumOnChain(singleAccount.numEntries);
      }
    }).catch(() => {
      if (cancelled) return;
      transition({ type: "FAILED" });
      setKeyError("Discovery failed. Reopen the panel to retry.");
    });
    return () => { cancelled = true; };
  }, [pubkey, transition, setEnabledChainIds, setNumOnChain]);

  // Generating a key requires a deliberate action after the encrypted store loads.
  const [freshKey, setFreshKey] = useState<string>();
  const [keyError, setKeyError] = useState("");
  const { busy: generating, begin, done } = useOperation();

  type CreateOrResetAccountProps = {
    isNew: boolean;
  };

  const CreateOrResetAccount = ({
    isNew,
  }: CreateOrResetAccountProps) => {
    return (
      <div className="page">
        <h1 className="text-[22px]">
          {isNew ? "No account was detected" : "Account reset"}
        </h1>
        {allChainStatuses.some(status => status.status === "error") &&
          <p role="alert">Some networks were unavailable. Import your existing backup if you already have a vault.</p>}
        {!backup && <Button disabled={!keyLoaded || generating} onClick={async () => {
          if (!begin()) return;
          setKeyError("");
          try { setFreshKey(await generateKeyHandler()); }
          catch { setKeyError("Unable to save your vault key. Please retry."); }
          finally { done(); }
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
              disabled={generating}
              onClick={() => transition({ type: "IMPORT" })}
            >
              Import existing backup
            </Button>
          </>
        )}

        <Button
          variant="ghost"
          className="mt-4 text-muted-foreground hover:text-white"
          disabled={generating}
          onClick={handleBack}
        >
          ← Use a different wallet
        </Button>
      </div>
    );
  };

  const ExistingAccount = () => (
    <div className="page">
      <h1 className="text-[22px]">Account found</h1>
      <p className="hint">
        Would you like to restore your vault backup or reset your account?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          className="rounded-lg"
          onClick={() => transition({ type: "IMPORT" })}
        >
          Import vault backup
        </Button>
        <Button
          className="rounded-lg"
          onClick={() => transition({ type: "RESET" })}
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

  // Chain status icon component
  const ChainStatusIcon = ({ status }: { status: ChainStatus }) => {
    if (state.matches("loading")) {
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
    transition({ type: "CONTINUE" });
  };

  // Handle import action
  const handleImport = () => {
    if (selectedChain) {
      switchChain(selectedChain.chainId, true);
      setNumOnChain(selectedChain.numEntries);
    }
    transition({ type: "CONTINUE" });
  };

  // Handle reset action
  const handleReset = () => {
    setNumOnChain(0);
    transition({ type: "RESET" });
  };

  if (state.matches("restore") || state.matches("import")) {
    return <ImportKeyFlow setBackup={setBackup} setStep={setStep} onBack={() => transition({ type: "BACK" })} />;
  }
  if (state.matches("account")) return <ExistingAccount />;
  if (state.matches("fresh") || state.matches("reset")) {
    return <CreateOrResetAccount isNew={state.matches("fresh")} />;
  }
  if (state.matches("select")) {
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
        {state.matches("loading") ? "Searching for existing accounts" : "Accounts search"}
      </h1>

      {keyError && <p role="alert">{keyError}</p>}
      {/* Chain status list */}
      <div className="flex flex-col gap-2 mt-4">
        {state.matches("loading") ? (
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
      {state.matches("single") && discoveredAccounts.length > 0 && (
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

// Reusable import key flow component
const ImportKeyFlow = ({ onBack, setBackup, setStep }: EncryptionKeySetupProps & {
  onBack: () => void;
  setBackup: ReturnType<typeof useCryptoKeyManager>[1];
}) => {
  const { busy, begin, done } = useOperation();
  const [errorMessage, setErrorMessage] = useState("");

  async function importBackup(source: File | string) {
    if (!begin()) return;
    setErrorMessage("");
    try {
      const candidate = JSON.parse(typeof source === "string" ? source : await source.text()) as VaultBackup;
      await openVaultKeys(candidate);
      await setBackup(candidate);
      setStep(DASHBOARD);
    } catch (error) {
      setErrorMessage(error instanceof SyntaxError ? "Invalid JSON format" : "Unable to open this backup. Check the file and try again.");
    } finally {
      done();
    }
  }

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
        disabled={busy}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importBackup(file);
        }}
      />

      <CustomSeparator text="Alternatively" />

      <p className="text-sm">
        Paste the contents of your backup here.
      </p>
      <Textarea id="backupInput" autoComplete="off" spellCheck={false} className="min-h-24" />
      {errorMessage && <p className="text-red-400">{errorMessage}</p>}
      <Button className="rounded-lg" disabled={busy}
        onClick={() => importBackup((document.getElementById("backupInput") as HTMLTextAreaElement).value)}>
        Import key
      </Button>

      {onBack && (
        <Button
          variant="ghost"
          className="mt-4 text-muted-foreground hover:text-white"
          disabled={busy}
          onClick={onBack}
        >
          ← Back
        </Button>
      )}
    </div>
  );
};
