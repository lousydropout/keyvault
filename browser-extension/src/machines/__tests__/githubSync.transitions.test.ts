import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { createActor, fromPromise } from "xstate";
import { githubSyncMachine } from "@/machines/githubSync.machine";
import { GitHubRepo, GitHubRepoSyncStatus } from "@/utils/github";

function makeResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Shared test fixtures
const mockRepos: GitHubRepo[] = [
  { url: "https://github.com/alice/vault", pat: "ghp_test123", name: "alice/vault" },
  { url: "https://github.com/alice/backup", pat: "ghp_test456", name: "alice/backup" },
];

// Type for the discover actor output (matches machine's internal type)
type DiscoverOutput = {
  repoStatuses: Map<string, GitHubRepoSyncStatus>;
  sourceRepoUrl: string | null;
};

// Type for the sync actor output (matches machine's internal type)
type SyncOutput = {
  success: boolean;
};

describe("githubSyncMachine transitions", () => {
  describe("idle state", () => {
    it("idle + DISCOVER -> discovering", () => {
      const actor = createActor(githubSyncMachine, {
        input: { githubRepos: mockRepos },
      });
      actor.start();

      expect(actor.getSnapshot().value).toBe("idle");

      actor.send({ type: "DISCOVER" });

      expect(actor.getSnapshot().value).toBe("discovering");

      actor.stop();
    });
  });

  describe("discovering state", () => {
    it("discovering onDone -> ready with correct repoStatuses in context", async () => {
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/vault",
          { numEntries: 10, status: "up-to-date", behind: 0 },
        ],
        [
          "https://github.com/alice/backup",
          { numEntries: 5, status: "behind", behind: 5 },
        ],
      ]);

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: "https://github.com/alice/vault",
            })
          ),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: mockRepos },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for the actor to transition to ready
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const snapshot = actor.getSnapshot();
      expect(snapshot.value).toBe("ready");
      expect(snapshot.context.repoStatuses).toBeDefined();
      expect(
        snapshot.context.repoStatuses.get("https://github.com/alice/vault")
          ?.numEntries
      ).toBe(10);
      expect(
        snapshot.context.repoStatuses.get("https://github.com/alice/backup")
          ?.status
      ).toBe("behind");

      actor.stop();
    });

    it("discovering onError -> error with error message in context", async () => {
      // Critical gap: the discovering → error path was not covered before Task 5.
      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => {
              throw new Error("Network failure during discovery");
            }
          ),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: mockRepos },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for error state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "error") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const snapshot = actor.getSnapshot();
      expect(snapshot.value).toBe("error");
      expect(snapshot.context.error).toBe("Network failure during discovery");

      actor.stop();
    });
  });

  describe("ready state", () => {
    it("ready + SYNC -> syncing", async () => {
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/vault",
          { numEntries: 10, status: "up-to-date", behind: 0 },
        ],
        [
          "https://github.com/alice/backup",
          { numEntries: 5, status: "behind", behind: 5 },
        ],
      ]);

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: "https://github.com/alice/vault",
            })
          ),
          syncToGitHub: fromPromise(async (): Promise<SyncOutput> => {
            // Never resolves to keep in syncing state for test
            await new Promise(() => {});
            return { success: true };
          }),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: mockRepos },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for ready state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      actor.send({
        type: "SYNC",
        targetUrl: "https://github.com/alice/backup",
        confirmedEntries: [], newEntries: [],
      });

      const snapshot = actor.getSnapshot();
      expect(snapshot.value).toBe("syncing");
      expect(snapshot.context.syncTargetUrl).toBe(
        "https://github.com/alice/backup"
      );

      actor.stop();
    });
  });

  describe("syncing state", () => {
    it("syncing onError -> error with error message assigned to context", async () => {
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/vault",
          { numEntries: 10, status: "up-to-date", behind: 0 },
        ],
        [
          "https://github.com/alice/backup",
          { numEntries: 5, status: "behind", behind: 5 },
        ],
      ]);

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: "https://github.com/alice/vault",
            })
          ),
          syncToGitHub: fromPromise(async (): Promise<SyncOutput> => {
            throw new Error("GitHub API error: Not Found");
          }),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: mockRepos },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for ready state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      actor.send({
        type: "SYNC",
        targetUrl: "https://github.com/alice/backup",
        confirmedEntries: [], newEntries: [],
      });

      // Wait for error state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "error") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const snapshot = actor.getSnapshot();
      expect(snapshot.value).toBe("error");
      expect(snapshot.context.error).toBe("GitHub API error: Not Found");

      actor.stop();
    });

    it("syncing onDone -> success (end-to-end push happy path)", async () => {
      // Critical gap: the syncing → success path was not covered before Task 5.
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/backup",
          { numEntries: 5, status: "behind", behind: 3 },
        ],
      ]);

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: null,
            })
          ),
          syncToGitHub: fromPromise(
            async (): Promise<SyncOutput> => ({ success: true })
          ),
        },
        delays: {
          // Override the 10-second auto-refresh so the test stays in success.
          refreshDelay: 9999999,
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: [mockRepos[1]] },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for ready state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      actor.send({
        type: "SYNC",
        targetUrl: "https://github.com/alice/backup",
        confirmedEntries: [], newEntries: [],
      });

      // Wait for success state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "success") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const snapshot = actor.getSnapshot();
      expect(snapshot.value).toBe("success");
      expect(snapshot.context.error).toBeNull();

      actor.stop();
    });

    it("syncing onError surfaces 409 Conflict message", async () => {
      // Critical gap: 409 Conflict message visibility in the machine error context.
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/backup",
          { numEntries: 5, status: "behind", behind: 3 },
        ],
      ]);

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: null,
            })
          ),
          syncToGitHub: fromPromise(async (): Promise<SyncOutput> => {
            throw new Error(
              "Repository changed while pushing — please refresh and try again"
            );
          }),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: [mockRepos[1]] },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      actor.send({
        type: "SYNC",
        targetUrl: "https://github.com/alice/backup",
        confirmedEntries: [], newEntries: [],
      });

      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "error") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const snapshot = actor.getSnapshot();
      expect(snapshot.context.error).toBe(
        "Repository changed while pushing — please refresh and try again"
      );

      actor.stop();
    });
  });

  describe("error state", () => {
    it("error + RETRY -> syncing", async () => {
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/vault",
          { numEntries: 10, status: "up-to-date", behind: 0 },
        ],
        [
          "https://github.com/alice/backup",
          { numEntries: 5, status: "behind", behind: 5 },
        ],
      ]);

      let syncCallCount = 0;

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: "https://github.com/alice/vault",
            })
          ),
          syncToGitHub: fromPromise(async (): Promise<SyncOutput> => {
            syncCallCount++;
            if (syncCallCount === 1) {
              throw new Error("Sync failed");
            }
            // On retry, never resolve to keep in syncing state for assertion
            await new Promise(() => {});
            return { success: true };
          }),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: mockRepos },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for ready state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      // First sync — will fail
      actor.send({
        type: "SYNC",
        targetUrl: "https://github.com/alice/backup",
        confirmedEntries: [], newEntries: [],
      });

      // Wait for error state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "error") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      expect(actor.getSnapshot().value).toBe("error");

      // Send RETRY event
      actor.send({ type: "RETRY" });

      expect(actor.getSnapshot().value).toBe("syncing");

      actor.stop();
    });
  });

  describe("RESET event", () => {
    it("RESET from any state returns to idle and clears context", async () => {
      const mockRepoStatuses = new Map<string, GitHubRepoSyncStatus>([
        [
          "https://github.com/alice/vault",
          { numEntries: 10, status: "up-to-date", behind: 0 },
        ],
      ]);

      const testMachine = githubSyncMachine.provide({
        actors: {
          discoverGitHubRepos: fromPromise(
            async (): Promise<DiscoverOutput> => ({
              repoStatuses: mockRepoStatuses,
              sourceRepoUrl: "https://github.com/alice/vault",
            })
          ),
        },
      });

      const actor = createActor(testMachine, {
        input: { githubRepos: mockRepos },
      });

      actor.start();
      actor.send({ type: "DISCOVER" });

      // Wait for ready state
      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      expect(actor.getSnapshot().value).toBe("ready");

      actor.send({ type: "RESET" });

      const snapshot = actor.getSnapshot();
      expect(snapshot.value).toBe("idle");
      expect(snapshot.context.githubRepos).toEqual([]);
      expect(snapshot.context.repoStatuses.size).toBe(0);
      expect(snapshot.context.syncTargetUrl).toBeNull();
      expect(snapshot.context.error).toBeNull();

      actor.stop();
    });
  });

  describe("hasPendingCreds context and status calculation", () => {
    let fetchSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      fetchSpy = spyOn(globalThis, "fetch");
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it("DISCOVER stores hasPendingCreds: true in context", () => {
      const actor = createActor(githubSyncMachine, {
        input: { githubRepos: mockRepos },
      });
      actor.start();
      actor.send({ type: "DISCOVER", localCredentialCount: 21, hasPendingCreds: true });

      const snapshot = actor.getSnapshot();
      expect(snapshot.context.hasPendingCreds).toBe(true);
      expect(snapshot.context.localCredentialCount).toBe(21);

      actor.stop();
    });

    it("DISCOVER defaults hasPendingCreds to false when not provided", () => {
      const actor = createActor(githubSyncMachine, {
        input: { githubRepos: mockRepos },
      });
      actor.start();
      actor.send({ type: "DISCOVER", localCredentialCount: 5 });

      const snapshot = actor.getSnapshot();
      expect(snapshot.context.hasPendingCreds).toBe(false);

      actor.stop();
    });

    it("marks repo as behind when hasPendingCreds: true even if GitHub entry count > local confirmed count", async () => {
      // Scenario from the real bug: GitHub has 23 entries, local confirmed = 21, 1 pending cred.
      // Old formula: max(23, 22) = 23 → repo at 23 → "up-to-date" (wrong)
      // New formula: max(23, 21) + 1 = 24 → repo at 23 → "behind by 1" (correct)
      fetchSpy.mockResolvedValue(
        makeResponse(200, Array.from({ length: 23 }, (_, i) => ({ type: "file", name: `${i}.enc` })))
      );

      const actor = createActor(githubSyncMachine, {
        input: { githubRepos: [mockRepos[0]] },
      });

      actor.start();
      actor.send({ type: "DISCOVER", localCredentialCount: 21, hasPendingCreds: true });

      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const status = actor.getSnapshot().context.repoStatuses.get(mockRepos[0].url);
      expect(status?.status).toBe("behind");
      expect(status?.behind).toBe(1);

      actor.stop();
    });

    it("marks repo as up-to-date when hasPendingCreds: false and GitHub count matches local", async () => {
      // max(21, 21) + 0 = 21 → repo at 21 → "up-to-date"
      fetchSpy.mockResolvedValue(
        makeResponse(200, Array.from({ length: 21 }, (_, i) => ({ type: "file", name: `${i}.enc` })))
      );

      const actor = createActor(githubSyncMachine, {
        input: { githubRepos: [mockRepos[0]] },
      });

      actor.start();
      actor.send({ type: "DISCOVER", localCredentialCount: 21, hasPendingCreds: false });

      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const status = actor.getSnapshot().context.repoStatuses.get(mockRepos[0].url);
      expect(status?.status).toBe("up-to-date");
      expect(status?.behind).toBe(0);

      actor.stop();
    });

    it("marks repo as behind when hasPendingCreds: true and GitHub count equals local confirmed count", async () => {
      // GitHub has 21 entries, local confirmed = 21, 1 pending cred.
      // max(21, 21) + 1 = 22 → repo at 21 → "behind by 1"
      fetchSpy.mockResolvedValue(
        makeResponse(200, Array.from({ length: 21 }, (_, i) => ({ type: "file", name: `${i}.enc` })))
      );

      const actor = createActor(githubSyncMachine, {
        input: { githubRepos: [mockRepos[0]] },
      });

      actor.start();
      actor.send({ type: "DISCOVER", localCredentialCount: 21, hasPendingCreds: true });

      await new Promise<void>((resolve) => {
        const sub = actor.subscribe((state) => {
          if (state.value === "ready") {
            sub.unsubscribe();
            resolve();
          }
        });
      });

      const status = actor.getSnapshot().context.repoStatuses.get(mockRepos[0].url);
      expect(status?.status).toBe("behind");
      expect(status?.behind).toBe(1);

      actor.stop();
    });
  });
});
