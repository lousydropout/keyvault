# Keyvault CLI review

18 December 2026 · Agent preview 0.1.0 · Linux, Node 24

## Verdict

Keep the [agent CLI](../README.md) narrowly scoped. Its best feature is the owner deciding exactly what a coding agent can ask. The one-window desktop demo teaches that model well. Terminal setup still depends heavily on the [guide](../USER_GUIDE.md), especially when moving from sample data to a real isolated client. The largest functional gap for a Keyvault user is a way to verify that their vault backups will actually restore.

These are two audiences. Someone asking “did production deploy?” needs a narrowly scoped status report. Someone asking “can I recover my passwords?” needs a trusted tool running locally under their control. Give the second task its own executable and keep it off the agent socket and MCP server.

## Expected workflows and friction

| Person and goal | Current path | Where the experience breaks down |
| --- | --- | --- |
| Owner trying it out | Build from the repository, run `keyvault-host.cjs demo codex --desktop`, simulate a request, approve or deny, revoke | Strongest first run. The desktop demo works in one window. Terminal help omits the next client command and the 30-second decision deadline. |
| Owner granting live access | Save a dedicated provider token with `set`, choose one GitHub repo and ref or Vercel project and team, run `serve`, unlock each selected token | Limited feedback on invalid arguments, token state and whether the selected target is readable. The first agent request doubles as a connectivity test. |
| Owner connecting a sandbox | Mount just the session directory read-only, copy the client, supply Node and set `KEYVAULT_SOCKET` to the path **inside** the sandbox | Easy to copy the host path into the sandbox by mistake. The host prints an assignment that also needs exporting in the two-terminal demo. The agent label identifies the session for the owner. Anyone with socket access can use that grant. |
| Agent checking a release | Read `agent capabilities`, then `github checks` or `vercel deployments`. MCP clients discover granted tools via `mcp` | Predictable JSON and no target arguments are good for automation. A successful read can contain failed checks. A list of deployment states alone cannot establish whether a particular production release shipped. |
| Owner reviewing and ending access | Approve a specific request ID, deny it, revoke the session or let it expire | Terminal review shows an operation and random ID. The target is back in the startup JSON. Mistyped IDs get no feedback. Expiry and an explicit denial look alike to the caller. |
| Owner replacing an expired token | Stop affected sessions, revoke the old token at the provider, save a new one, restart and reconnect | No local inventory, remove command or safe way to validate a replacement before overwriting. Replacing the encrypted file leaves active sessions running with the previous token. |

## What has fallen behind

- **Branch names.** The [policy parser](../src/policy.ts) accepts simple refs and SHAs. I reproduced the rejection of `feature/one`. That rules out the project's own `codex/…` convention. The README documents the limitation, but the host prints only usage. Today the owner can use the full commit SHA, which also fixes the revision for the session.
- **Release evidence.** The [provider adapters](../src/providers.ts) still target the documented [GitHub check runs](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) and [Vercel deployment list](https://vercel.com/docs/rest-api/deployments/list-deployments) routes. GitHub returns aggregate counts for up to 100 runs with a truncation flag. Vercel returns up to five states across environments. A failed preview alongside a healthy production build is indistinguishable from the reverse. No timestamps or commit correlation reach the agent.
- **Terminal ergonomics.** The [client](../src/keyvault.ts) gives one line of help, rejects `--version`, and always prints JSON, even when `--json` is omitted. Both a missing socket and a revoked socket returned `session_unavailable`. The [host](../src/keyvault-host.ts) groups several unrelated startup failures into a single message. A normal installation currently means building a private package from source and invoking two files under `dist`.
- **Personal vault workflows.** The [token store](../src/vault.ts) shares key-wrapping code with the rest of Keyvault. It deliberately stores independent GitHub and Vercel secrets. The client cannot list personal logins, verify a backup, inspect sync history, or restore from GitHub, S3, Drive or a chain. There is no old personal vault format here to migrate.

## Recommended order

1. **Make first use and failure recovery self-explanatory.** Add per-command help and version information, a host preflight check, and safe diagnostics for missing configuration, an invalid ref, a closed socket and a missing token. Print a shell-quoted export for the offline demo and a separate mount example for live mode. Keep JSON stable for scripts and MCP. Send human guidance to the owner's terminal. Show the target, time remaining and approval choices together. Warn when a decision is stale.
2. **Answer the release question accurately.** Let the owner pin a SHA or resolve a validated branch with slashes at grant time. Display the resolved revision before approval. Offer an owner-selected Vercel environment and return a validated target, time and matching commit when available. Keep raw logs, URLs and arbitrary provider strings out of replies. An empty, partial, stale or unrelated result should say “unknown” for release readiness. Preserve the distinction between query success and build success.
3. **Manage provider credentials.** Add owner-only list, test, rotate and remove operations. Show provider and local save date, plus expiration only if known. Test new credentials against the approved target before replacement. Make the separate steps for ending sessions and revoking provider access explicit. Keep token values out of arguments, output and activity history.
4. **Build a separate owner-only recovery tool.** Start with offline verification and a restore preview. Then add read-only comparisons across storage destinations. Defer writes, export and general secret access until recovery is reliable. Avoid automatic access to browser profiles.

### Proposed recovery flow

These commands are design proposals. They do not exist in 0.1.0.

```sh
keyvault-vault verify --source ./vault-copy
keyvault-vault restore --source ./vault-copy --dry-run
keyvault-vault compare --source github-home --against s3-backup
```

The owner selects explicit sources and provides recovery material through a private prompt or file chooser. Start from the same [storage contract](../../browser-extension/src/storage/types.ts) and extract shared verification code. Check the trusted vault identity, signed index, numbered encrypted entries, optional grouped checkpoints and authenticated replay. Compare against a known trusted head when available. A valid older backup can pass integrity checks while still missing recent edits.

Report the latest verified revision, gaps, conflicts and counts by record type. Hide domains, usernames, note text and secrets by default. Explain which cloud-only items are outside the scope of a chain restore. A dry run must leave the local profile and remote providers untouched. Test missing entries, damaged groups, the wrong key, an older signed head, conflicting destinations and a healthy round trip before allowing real restores.

## Verification performed

I ran the built terminal demo under a temporary home directory, inspected capabilities, approved GitHub checks, denied Vercel and retried after revocation. The successful read correctly reported five passing checks and one failure with exit code 0. Denial and reuse of the revoked socket returned exit code 1. I also saved and unlocked a synthetic token through the TTY, started a scoped host and revoked it without a provider request.

All 15 agent tests, the Linux Bubblewrap isolation test and three Tk tests passed. The suite includes MCP and simulated provider responses. Live GitHub and Vercel accounts, macOS and a real external agent installation were outside this review.
