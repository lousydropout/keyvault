import { prefixDigest } from "../sync/finality";
import { wireText } from "../../../shared/wire";
import { getChainConfig } from "../constants/chains";
import { setup, assign, fromPromise } from "xstate";
import { discoverAccounts } from "@/utils/discoverAccounts";
import { getChainWithMostEntries } from "@/utils/enabledChainsUtils";
import { Encrypted } from "@/utils/encryption";
import { Hex } from "viem";

/**
 * Status information for a single chain's sync state.
 */
export type ChainSyncStatus = {
  numEntries: number;
  status: "up-to-date" | "behind";
  behind: number;
};

/**
 * Context for the multi-chain sync state machine.
 */
export type MultiChainSyncContext = {
  enabledChainIds: number[];
  chainStatuses: Map<number, ChainSyncStatus>;
  sourceChainId: number | null;
  syncTargetChainId: number | null;
  pubkey: Hex | null;
  localCredentialCount: number;
  error: string | null;
};

/**
 * Input for initializing the multi-chain sync machine.
 */
export type MultiChainSyncInput = {
  enabledChainIds: number[];
};

/**
 * Events that can be sent to the multi-chain sync machine.
 */
export type MultiChainSyncEvent =
  | { type: "DISCOVER"; pubkey?: Hex; enabledChainIds?: number[]; localCredentialCount?: number }
  | { type: "SYNC"; targetChainId: number; deltaEntries: Encrypted[]; prefix?: Encrypted[]; address: Hex }
  | { type: "RETRY" }
  | { type: "RESET" };

/**
 * Output from the discoverChainStatuses actor.
 */
type DiscoverOutput = {
  chainStatuses: Map<number, ChainSyncStatus>;
  sourceChainId: number | null;
};

/**
 * Input for the discoverChainStatuses actor.
 */
type DiscoverInput = {
  enabledChainIds: number[];
  pubkey?: Hex;
  localCredentialCount?: number;
};

/**
 * Output from the syncToChain actor.
 */
type SyncOutput = {
  success: boolean;
};

/**
 * Input for the syncToChain actor.
 */
type SyncInput = {
  targetChainId: number;
  deltaEntries: Encrypted[];
  prefix?: Encrypted[];
  address: Hex;
  numEntries: number;
};

/**
 * Calculates which entries are missing from the target chain.
 *
 * This only plans a candidate suffix. Publication verifies the complete
 * ordered prefix against the configured chain before requesting a signature.
 *
 * @param sourceEncrypteds - Full list of encrypted entries from source chain
 * @param targetNumEntries - Number of entries already on target chain
 * @returns Array of encrypted entries missing from target chain
 */
export const calculateDeltaEntries = (
  sourceEncrypteds: Encrypted[],
  targetNumEntries: number
): Encrypted[] => {
  if (targetNumEntries >= sourceEncrypteds.length) {
    return [];
  }
  return sourceEncrypteds.slice(targetNumEntries);
};

/**
 * Actor that discovers chain statuses across all enabled chains.
 *
 * Queries numEntries for each enabled chain and calculates which chains
 * are behind relative to the chain with the most entries.
 *
 * Sync Status Calculation:
 * - maxEntries = max(blockchain entries across chains, localCredentialCount)
 * - localCredentialCount = encrypteds.length + pendingCreds.length
 * - A chain is "behind" if its numEntries < maxEntries
 *
 * This ensures chains are marked "behind" when:
 * 1. Local credentials exist that haven't been pushed (pendingCreds)
 * 2. Another chain has more entries (cross-chain sync needed)
 */
const discoverChainStatusesActor = fromPromise<DiscoverOutput, DiscoverInput>(
  async ({ input }): Promise<DiscoverOutput> => {
    const { enabledChainIds, pubkey, localCredentialCount = 0 } = input;

    if (!pubkey) {
      throw new Error("Public key required for chain discovery");
    }

    const result = await discoverAccounts(pubkey, enabledChainIds);

    // Find max entries across all chains AND local credentials
    // This ensures chains are marked "behind" when local credentials haven't been pushed
    const maxBlockchainEntries = result.accounts.reduce(
      (max, account) => Math.max(max, account.numEntries),
      0
    );
    const maxEntries = Math.max(maxBlockchainEntries, localCredentialCount);

    // Build chain statuses map
    const chainStatuses = new Map<number, ChainSyncStatus>();

    for (const chainId of enabledChainIds) {
      if (result.errors.some(error => error.chainId === chainId)) continue;
      const account = result.accounts.find((a) => a.chainId === chainId);
      const numEntries = account?.numEntries ?? 0;
      const behind = maxEntries - numEntries;

      chainStatuses.set(chainId, {
        numEntries,
        status: behind === 0 ? "up-to-date" : "behind",
        behind,
      });
    }

    // Determine source chain (chain with most entries)
    const sourceChainId = getChainWithMostEntries(result.accounts);

    return { chainStatuses, sourceChainId };
  }
);

// Freeze the original ciphertext before asking the wallet to sign. A sent
// message is not confirmation. Only advance after independent chain read-back.
const syncToChainActor = fromPromise<SyncOutput, SyncInput>(
  async ({ input }): Promise<SyncOutput> => {
    const { targetChainId, deltaEntries, address, numEntries } = input;
    if (deltaEntries.length) {
      if (!input.prefix || input.prefix.length !== numEntries) throw new Error("Refresh chain history before publishing.");
      const { publishToBrowser } = await import("../sync/browserPublication");
      await publishToBrowser({
        id: crypto.randomUUID(), chainId: targetChainId, wallet: address,
        contract: getChainConfig(targetChainId).address, startIndex: numEntries,
        prefix: await prefixDigest(input.prefix.map(wireText)), entries: deltaEntries.map(wireText),
      });
    }
    return { success: true };
  }
);

/**
 * XState v5 machine for managing multi-chain credential synchronization.
 *
 * States:
 * - idle: Initial state, waiting for discovery trigger
 * - discovering: Querying chain statuses across enabled chains
 * - ready: Chain statuses loaded, waiting for sync action
 * - syncing: Sending delta entries to target chain
 * - success: Sync completed successfully
 * - error: An error occurred during discovery or sync
 *
 * Events:
 * - DISCOVER: Start chain status discovery
 * - SYNC: Begin syncing to a specific target chain
 * - RETRY: Retry the last failed sync operation
 * - RESET: Return to idle state and clear context
 */
export const multiChainSyncMachine = setup({
  types: {
    context: {} as MultiChainSyncContext,
    input: {} as MultiChainSyncInput,
    events: {} as MultiChainSyncEvent,
  },
  actors: {
    discoverChainStatuses: discoverChainStatusesActor,
    syncToChain: syncToChainActor,
  },
  delays: {
    refreshDelay: 10000, // 10 seconds
  },
  actions: {
    assignDiscoverResult: assign({
      chainStatuses: (_, params: DiscoverOutput) => params.chainStatuses,
      sourceChainId: (_, params: DiscoverOutput) => params.sourceChainId,
    }),
    assignPubkey: assign({
      pubkey: (_, params: { pubkey: Hex }) => params.pubkey,
    }),
    assignEnabledChainIds: assign({
      enabledChainIds: (_, params: { enabledChainIds: number[] }) =>
        params.enabledChainIds,
    }),
    assignLocalCredentialCount: assign({
      localCredentialCount: (_, params: { localCredentialCount: number }) =>
        params.localCredentialCount,
    }),
    assignSyncTarget: assign({
      syncTargetChainId: (
        _,
        params: { targetChainId: number; deltaEntries: Encrypted[] }
      ) => params.targetChainId,
    }),
    assignError: assign({
      error: (_, params: { message: string }) => params.message,
    }),
    clearError: assign({
      error: () => null,
    }),
    resetContext: assign({
      chainStatuses: () => new Map<number, ChainSyncStatus>(),
      sourceChainId: () => null,
      syncTargetChainId: () => null,
      pubkey: () => null,
      localCredentialCount: () => 0,
      error: () => null,
    }),
  },
}).createMachine({
  id: "multiChainSync",
  initial: "idle",
  context: ({ input }) => ({
    enabledChainIds: input.enabledChainIds,
    chainStatuses: new Map<number, ChainSyncStatus>(),
    sourceChainId: null,
    syncTargetChainId: null,
    pubkey: null,
    localCredentialCount: 0,
    error: null,
  }),
  on: {
    RESET: {
      target: ".idle",
      actions: "resetContext",
    },
  },
  states: {
    idle: {
      on: {
        DISCOVER: {
          target: "discovering",
          actions: [
            {
              type: "assignPubkey",
              params: ({ event }) => ({ pubkey: event.pubkey! }),
            },
            {
              type: "assignEnabledChainIds",
              params: ({ event }) => ({
                enabledChainIds: event.enabledChainIds ?? [],
              }),
            },
            {
              type: "assignLocalCredentialCount",
              params: ({ event }) => ({
                localCredentialCount: event.localCredentialCount ?? 0,
              }),
            },
          ],
        },
      },
    },
    discovering: {
      entry: "clearError",
      invoke: {
        src: "discoverChainStatuses",
        input: ({ context, event }) => ({
          // Prefer event's enabledChainIds (fresh from hook) over context
          enabledChainIds:
            event.type === "DISCOVER" && event.enabledChainIds?.length
              ? event.enabledChainIds
              : context.enabledChainIds,
          // Use event pubkey if available, otherwise fall back to context (for auto-refresh)
          pubkey:
            event.type === "DISCOVER" ? event.pubkey : context.pubkey ?? undefined,
          // Use event's localCredentialCount if available, otherwise use context
          localCredentialCount:
            event.type === "DISCOVER"
              ? event.localCredentialCount ?? context.localCredentialCount
              : context.localCredentialCount,
        }),
        onDone: {
          target: "ready",
          actions: {
            type: "assignDiscoverResult",
            params: ({ event }) => event.output,
          },
        },
        onError: {
          target: "error",
          actions: {
            type: "assignError",
            params: ({ event }) => ({
              message:
                event.error instanceof Error
                  ? event.error.message
                  : "Discovery failed",
            }),
          },
        },
      },
    },
    ready: {
      on: {
        SYNC: {
          target: "syncing",
          actions: {
            type: "assignSyncTarget",
            params: ({ event }) => ({
              targetChainId: event.targetChainId,
              deltaEntries: event.deltaEntries,
            }),
          },
        },
        DISCOVER: {
          target: "discovering",
          actions: [
            {
              type: "assignPubkey",
              params: ({ event }) => ({ pubkey: event.pubkey! }),
            },
            {
              type: "assignEnabledChainIds",
              params: ({ event }) => ({
                enabledChainIds: event.enabledChainIds ?? [],
              }),
            },
            {
              type: "assignLocalCredentialCount",
              params: ({ event }) => ({
                localCredentialCount: event.localCredentialCount ?? 0,
              }),
            },
          ],
        },
      },
    },
    syncing: {
      invoke: {
        src: "syncToChain",
        input: ({ context, event }) => {
          // Get target chain info from the SYNC event stored in context
          const targetChainId = context.syncTargetChainId!;
          const targetStatus = context.chainStatuses.get(targetChainId);

          // Extract deltaEntries and address from the triggering SYNC event
          const syncEvent = event as Extract<
            MultiChainSyncEvent,
            { type: "SYNC" }
          >;

          return {
            targetChainId,
            deltaEntries: syncEvent.deltaEntries ?? [],
            prefix: syncEvent.prefix,
            address: syncEvent.address,
            numEntries: targetStatus?.numEntries ?? 0,
          };
        },
        onDone: {
          target: "success",
          actions: "clearError",
        },
        onError: {
          target: "error",
          actions: {
            type: "assignError",
            params: ({ event }) => ({
              message:
                event.error instanceof Error
                  ? event.error.message
                  : "Sync failed",
            }),
          },
        },
      },
    },
    success: {
      // Auto-refresh chain statuses after successful sync
      after: {
        refreshDelay: "discovering",
      },
      on: {
        DISCOVER: {
          target: "discovering",
          actions: [
            {
              type: "assignPubkey",
              params: ({ event }) => ({ pubkey: event.pubkey! }),
            },
            {
              type: "assignEnabledChainIds",
              params: ({ event }) => ({
                enabledChainIds: event.enabledChainIds ?? [],
              }),
            },
            {
              type: "assignLocalCredentialCount",
              params: ({ event }) => ({
                localCredentialCount: event.localCredentialCount ?? 0,
              }),
            },
          ],
        },
        SYNC: {
          target: "syncing",
          actions: {
            type: "assignSyncTarget",
            params: ({ event }) => ({
              targetChainId: event.targetChainId,
              deltaEntries: event.deltaEntries,
            }),
          },
        },
        RESET: {
          target: "idle",
          actions: "resetContext",
        },
      },
    },
    error: {
      on: {
        RETRY: "syncing",
        DISCOVER: {
          target: "discovering",
          actions: [
            {
              type: "assignPubkey",
              params: ({ event }) => ({ pubkey: event.pubkey! }),
            },
            {
              type: "assignEnabledChainIds",
              params: ({ event }) => ({
                enabledChainIds: event.enabledChainIds ?? [],
              }),
            },
            {
              type: "assignLocalCredentialCount",
              params: ({ event }) => ({
                localCredentialCount: event.localCredentialCount ?? 0,
              }),
            },
          ],
        },
        RESET: {
          target: "idle",
          actions: "resetContext",
        },
      },
    },
  },
});

export type MultiChainSyncMachine = typeof multiChainSyncMachine;
