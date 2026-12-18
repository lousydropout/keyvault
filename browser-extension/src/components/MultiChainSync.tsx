import { useMachine } from "@xstate/react";
import { useEffect, useMemo, useState } from "react";
import { useEnabledChains } from "@/hooks/useEnabledChains";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { PUBKEY } from "@/constants/hookVariables";
import { getDappUrlWithChain } from "@/constants/chains";
import {
  multiChainSyncMachine,
  calculateDeltaEntries,
} from "@/machines/multiChainSync.machine";
import { Hex } from "viem";
import { Encrypted } from "@/utils/encryption";
import { filterChainIdsByDevMode } from "@/utils/enabledChainsUtils";
import { MultiChainSyncView } from "@/components/MultiChainSyncView";
import { Cred, encryptEntries } from "@/utils/credentials";

/**
 * Props for the container component.
 */
type MultiChainSyncProps = {
  sourceEncrypteds?: Encrypted[];
  devMode?: boolean;
  pendingCreds?: Cred[];
  cryptoKey?: CryptoKey | null;
  /**
   * Optional callback invoked when the user clicks "Refresh Status".
   * Allows the parent (Sync page) to also trigger discovery on sibling
   * sync targets, e.g. the GitHub sync section.
   */
  onRefreshGitHub?: () => void;
};

/**
 * Container component for multi-chain sync functionality.
 * Uses XState machine for state management.
 * Localhost is hidden when devMode is off.
 */
export const MultiChainSync = ({
  sourceEncrypteds = [],
  devMode = false,
  pendingCreds = [],
  cryptoKey = null,
  onRefreshGitHub,
}: MultiChainSyncProps) => {
  // Total local entries = synced entries + 1 if there are pending creds to encrypt
  // Each push of pendingCreds becomes one new encrypted entry
  const pendingEntryCount = pendingCreds.length > 0 ? 1 : 0;
  const totalLocalCredentialCount = sourceEncrypteds.length + pendingEntryCount;
  const { enabledChainIds, hasLoaded } = useEnabledChains();
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");

  const filteredChainIds = useMemo(
    () => filterChainIdsByDevMode(enabledChainIds, devMode),
    [enabledChainIds, devMode]
  );

  const [state, send] = useMachine(multiChainSyncMachine, {
    input: { enabledChainIds: filteredChainIds },
  });

  // Trigger discovery when loaded and pubkey available
  useEffect(() => {
    if (hasLoaded && pubkey && filteredChainIds.length > 0) {
      send({
        type: "DISCOVER",
        pubkey: pubkey as Hex,
        enabledChainIds: filteredChainIds,
        localCredentialCount: totalLocalCredentialCount,
      });
    }
  }, [hasLoaded, pubkey, filteredChainIds, totalLocalCredentialCount, send]);

  // Opens the frontend for a specific chain (user should connect wallet there)
  const handleOpenFrontend = async (targetChainId: number) => {
    const url = getDappUrlWithChain(targetChainId);
    await chrome.tabs.create({ url });
  };

  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState("");

  // Pushes delta entries to the frontend via Chrome messaging
  const handlePush = async (targetChainId: number) => {
    const targetStatus = state.context.chainStatuses.get(targetChainId);
    if (preparing || !targetStatus || !pubkey) return;
    if (targetStatus.numEntries > sourceEncrypteds.length || state.context.pubkey !== pubkey) {
      setPrepareError("Local chain history is incomplete. Refresh before publishing.");
      return;
    }

    // Get entries from sourceEncrypteds that target chain is missing
    const deltaFromEncrypteds = calculateDeltaEntries(
      sourceEncrypteds,
      targetStatus.numEntries
    );

    setPreparing(true);
    setPrepareError("");
    try {
      if (pendingCreds.length) {
        if (!cryptoKey) throw new Error();
        deltaFromEncrypteds.push(await encryptEntries(cryptoKey, pendingCreds));
      }
      send({ type: "SYNC", targetChainId, deltaEntries: deltaFromEncrypteds, prefix: sourceEncrypteds.slice(0, targetStatus.numEntries), address: pubkey as Hex });
    } catch { setPrepareError("Could not encrypt pending changes. Check your vault key."); }
    finally { setPreparing(false); }
  };

  const handleRetry = () => {
    setPrepareError("");
    send({
      type: "DISCOVER",
      pubkey: pubkey as Hex,
      enabledChainIds: filteredChainIds,
      localCredentialCount: totalLocalCredentialCount,
    });
  };

  const handleDiscover = () => {
    setPrepareError("");
    send({
      type: "DISCOVER",
      pubkey: pubkey as Hex,
      enabledChainIds: filteredChainIds,
      localCredentialCount: totalLocalCredentialCount,
    });
    // Also refresh GitHub repo statuses when the user requests a status refresh
    onRefreshGitHub?.();
  };

  const isDiscovering = state.matches("discovering");
  const isSyncing = state.matches("syncing");

  return (
    <MultiChainSyncView
      enabledChainIds={filteredChainIds}
      chainStatuses={state.context.chainStatuses}
      isDiscovering={isDiscovering}
      isSyncing={isSyncing || preparing}
      syncTargetChainId={state.context.syncTargetChainId}
      error={prepareError || state.context.error}
      onOpenFrontend={handleOpenFrontend}
      onPush={handlePush}
      onRetry={handleRetry}
      onDiscover={handleDiscover}
    />
  );
};
