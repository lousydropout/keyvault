import { setup, assign, fromPromise } from "xstate";
import {
  GitHubRepo,
  GitHubRepoSyncStatus,
  discoverGitHubRepos,
  pushEntriesToGitHub,
} from "@/utils/github";
import { Encrypted } from "@/utils/encryption";

/**
 * Context for the GitHub sync state machine.
 */
export type GitHubSyncContext = {
  githubRepos: GitHubRepo[];
  repoStatuses: Map<string, GitHubRepoSyncStatus>;
  syncTargetUrl: string | null;
  localCredentialCount: number;
  confirmedEntries?: Encrypted[];
  hasPendingCreds: boolean;
  error: string | null;
};

/**
 * Input for initializing the GitHub sync machine.
 */
export type GitHubSyncInput = {
  githubRepos: GitHubRepo[];
};

/**
 * Events that can be sent to the GitHub sync machine.
 */
export type GitHubSyncEvent =
  | { type: "DISCOVER"; localCredentialCount?: number; confirmedEntries?: Encrypted[]; hasPendingCreds?: boolean; githubRepos?: GitHubRepo[] }
  | { type: "SYNC"; targetUrl: string; confirmedEntries: Encrypted[]; newEntries: Encrypted[] }
  | { type: "RETRY" }
  | { type: "RESET" };

/**
 * Output from the discoverGitHubReposActor.
 */
type DiscoverOutput = {
  repoStatuses: Map<string, GitHubRepoSyncStatus>;
  sourceRepoUrl: string | null;
};

/**
 * Input for the discoverGitHubReposActor.
 */
type DiscoverInput = {
  githubRepos: GitHubRepo[];
  localCredentialCount: number;
  confirmedEntries?: Encrypted[];
  hasPendingCreds: boolean;
};

/**
 * Output from the syncToGitHubActor.
 */
type SyncOutput = {
  success: boolean;
};

/**
 * Input for the syncToGitHubActor.
 */
type SyncInput = {
  repo: GitHubRepo;
  confirmedEntries: Encrypted[];
  newEntries: Encrypted[];
};

/**
 * Actor that discovers entry counts for all configured GitHub repositories.
 *
 * Use the ordered confirmed prefix when history is available. Retain
 * count estimates for callers that supply only a local count.
 */
const discoverGitHubReposActor = fromPromise<DiscoverOutput, DiscoverInput>(
  async ({ input }): Promise<DiscoverOutput> => {
    const { githubRepos, localCredentialCount, hasPendingCreds } = input;

    const discoveries = await discoverGitHubRepos(githubRepos, input.confirmedEntries);

    // localCredentialCount = confirmed entries only (no pending +1).
    // Add 1 for pending creds on top of the repo max so that a pending cred
    // is always "one more" regardless of whether GitHub is ahead of local.
    const maxRepoEntries = discoveries.reduce(
      (max, d) => Math.max(max, d.numEntries),
      0
    );
    const maxEntries = Math.max(maxRepoEntries, localCredentialCount) + (hasPendingCreds ? 1 : 0);

    // Build repo statuses map
    const repoStatuses = new Map<string, GitHubRepoSyncStatus>();

    for (const discovery of discoveries) {
      const behind = discovery.missingConfirmed === undefined
        ? maxEntries - discovery.numEntries
        : discovery.missingConfirmed + Number(hasPendingCreds);
      repoStatuses.set(discovery.url, {
        numEntries: discovery.numEntries,
        status: behind === 0 ? "up-to-date" : "behind",
        behind,
      });
    }

    // Source repo is the one with the most entries (or null if no repos discovered)
    const sourceRepoUrl =
      discoveries.length > 0
        ? discoveries.reduce((best, d) =>
            d.numEntries > best.numEntries ? d : best
          ).url
        : null;

    return { repoStatuses, sourceRepoUrl };
  }
);

/**
 * Actor that pushes delta encrypted entries to a GitHub repository.
 *
 * Delegates directly to `pushEntriesToGitHub` which rechecks the directory.
 */
const syncToGitHubActor = fromPromise<SyncOutput, SyncInput>(
  async ({ input }): Promise<SyncOutput> => {
    const { repo, confirmedEntries, newEntries } = input;

    await pushEntriesToGitHub(repo, confirmedEntries, newEntries);

    return { success: true };
  }
);

/**
 * XState v5 machine for managing GitHub repository credential synchronization.
 *
 * States:
 * - idle: Initial state, waiting for discovery trigger
 * - discovering: Querying entry counts across configured GitHub repos
 * - ready: Repo statuses loaded, waiting for sync action
 * - syncing: Pushing delta entries to a target GitHub repo
 * - success: Sync completed successfully
 * - error: An error occurred during discovery or sync
 *
 * Events:
 * - DISCOVER: Start repo status discovery (accepted from idle, ready, success, error)
 * - SYNC: Begin syncing to a specific target repo
 * - RETRY: Retry the last failed sync operation
 * - RESET: Return to idle state and clear context
 */
export const githubSyncMachine = setup({
  types: {
    context: {} as GitHubSyncContext,
    input: {} as GitHubSyncInput,
    events: {} as GitHubSyncEvent,
  },
  actors: {
    discoverGitHubRepos: discoverGitHubReposActor,
    syncToGitHub: syncToGitHubActor,
  },
  delays: {
    refreshDelay: 10000, // 10 seconds
  },
  actions: {
    assignDiscoverResult: assign({
      repoStatuses: (_, params: DiscoverOutput) => params.repoStatuses,
    }),
    assignSyncTarget: assign({
      syncTargetUrl: (
        _,
        params: { targetUrl: string }
      ) => params.targetUrl,
    }),
    assignDiscovery: assign(({ context, event }) => event.type === "DISCOVER" ? {
      localCredentialCount: event.confirmedEntries?.length ?? event.localCredentialCount ?? 0,
      confirmedEntries: event.confirmedEntries,
      hasPendingCreds: event.hasPendingCreds ?? false,
      githubRepos: event.githubRepos ?? context.githubRepos,
    } : {}),
    assignError: assign({
      error: (_, params: { message: string }) => params.message,
    }),
    clearError: assign({
      error: () => null,
    }),
    resetContext: assign({
      githubRepos: () => [],
      repoStatuses: () => new Map<string, GitHubRepoSyncStatus>(),
      syncTargetUrl: () => null,
      localCredentialCount: () => 0,
      confirmedEntries: () => undefined,
      hasPendingCreds: () => false,
      error: () => null,
    }),
  },
}).createMachine({
  id: "githubSync",
  initial: "idle",
  context: ({ input }) => ({
    githubRepos: input.githubRepos,
    repoStatuses: new Map<string, GitHubRepoSyncStatus>(),
    syncTargetUrl: null,
    localCredentialCount: 0,
    hasPendingCreds: false,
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
          actions: "assignDiscovery",
        },
      },
    },
    discovering: {
      entry: "clearError",
      // A new DISCOVER arriving mid-discovery restarts the actor with updated counts.
      // reenter: true cancels the running actor and re-invokes it with fresh input.
      on: {
        DISCOVER: {
          target: "discovering",
          reenter: true,
          actions: "assignDiscovery",
        },
      },
      invoke: {
        src: "discoverGitHubRepos",
        input: ({ context }) => ({
          githubRepos: context.githubRepos,
          localCredentialCount: context.localCredentialCount,
          confirmedEntries: context.confirmedEntries,
          hasPendingCreds: context.hasPendingCreds,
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
              targetUrl: event.targetUrl,
            }),
          },
        },
        DISCOVER: {
          target: "discovering",
          actions: "assignDiscovery",
        },
      },
    },
    syncing: {
      invoke: {
        src: "syncToGitHub",
        input: ({ context, event }) => {
          const targetUrl = context.syncTargetUrl!;
          const repo = context.githubRepos.find((r) => r.url === targetUrl)!;

          const syncEvent = event as Extract<GitHubSyncEvent, { type: "SYNC" }>;

          return {
            repo,
            confirmedEntries: syncEvent.confirmedEntries ?? [],
            newEntries: syncEvent.newEntries ?? [],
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
      // Auto-refresh repo statuses after successful sync
      after: {
        refreshDelay: "discovering",
      },
      on: {
        DISCOVER: {
          target: "discovering",
          actions: "assignDiscovery",
        },
        SYNC: {
          target: "syncing",
          actions: {
            type: "assignSyncTarget",
            params: ({ event }) => ({
              targetUrl: event.targetUrl,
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
          actions: "assignDiscovery",
        },
        RESET: {
          target: "idle",
          actions: "resetContext",
        },
      },
    },
  },
});

export type GitHubSyncMachine = typeof githubSyncMachine;
