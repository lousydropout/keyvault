# Keyvault for coding agents

User guide · Preview 0.1.0

Let a coding agent check GitHub and Vercel without sharing your tokens. You choose what it can read. The local **host** sends each request and returns a summary.

[Desktop demo](#try-the-desktop-demo) · [Terminal demo](#try-the-command-line) · [Live setup](#start-a-live-session) · [Agent connection](#connect-an-isolated-agent) · [Troubleshooting](#troubleshooting)

## Try the desktop demo

Try both roles in one window using sample data. No account, token, wallet or backup is needed.

### Build and launch

Use Linux or macOS with Bun and Node.js 22.19 or later. The window also needs Python 3, Tk and a graphical desktop. Open a terminal in the Keyvault repository root, where the `agent-cli` folder lives.

```sh
bun install --frozen-lockfile
bun run build:agent
node agent-cli/dist/keyvault-host.cjs demo codex --desktop
```

To reopen the demo, run just the last line. Here, `codex` is a label for the simulated agent.

### Review your first request

![The offline demo waiting for approval of GitHub checks. The available choices are Deny, Approve once and Revoke access.](docs/desktop-review.png)

1. Select **GitHub checks** and click **Simulate agent request**. The approval buttons become active.
2. Click **Approve once** within 30 seconds. The sample result shows **5 passed, 1 failed**. The failed check is intentional.
3. Select **Vercel deployments** and simulate another request. Click **Deny**. The window confirms that no data was shared. Approve a new request to see `READY` and `BUILDING`.
4. Check **Session activity** for your decisions. Click **Revoke access** or close the window to end the session.

> **Two timers apply.** You have 30 seconds to answer each request. The timer at the top right shows how long the entire session has left, normally 15 minutes.

## Try the command line

Open two terminals at the repository root. If you skipped the desktop demo, first run `bun install --frozen-lockfile` and `bun run build:agent`. This demo uses sample data and needs no graphical desktop.

### 1. Start the host in terminal A

```sh
node agent-cli/dist/keyvault-host.cjs demo codex --ttl 5m
```

Leave this running. Find the line beginning with `KEYVAULT_SOCKET=`. It points to a temporary Unix socket, a local connection to this session. Each new session gets a different path.

### 2. Play the agent in terminal B

Copy the entire `KEYVAULT_SOCKET=...` line from terminal A, paste it into terminal B and press Enter. Then run these commands in terminal B.

```sh
export KEYVAULT_SOCKET
node agent-cli/dist/keyvault.cjs agent capabilities
node agent-cli/dist/keyvault.cjs github checks
```

The first query lists the allowed targets without asking for approval. The second waits for a decision. In terminal A, type the exact `approve` command shown, including its request ID. Terminal B receives this sample response.

```json
{
  "ok": true,
  "result": {
    "demo": true, "counts": { "success": 5, "failure": 1 },
    "total": 6, "truncated": false
  }
}
```

**Read the result carefully.** `ok: true` means the request succeeded. One of the six checks still failed. When `truncated` is true, the counts cover only the first 100 checks returned. An empty result gives no evidence that tests passed.

### 3. Deny a request and stop the host

```sh
node agent-cli/dist/keyvault.cjs vercel deployments
```

Run this in terminal B. In terminal A, type the displayed `deny` command with its new ID. Terminal B returns `{"ok":false,"error":"denied"}` and exits with status 1. Type `revoke` in terminal A. Future calls to that socket return `session_unavailable`.

## Start a live session

Live mode reads real provider data. Set up an isolated agent environment before entering credentials. If the agent can control your user account or approval window, keep using the offline demo.

### Protect the owner environment

Run the host from a trusted build the agent cannot edit. Keep your terminal, display, home directory, browser profiles, wallet, keychain and other sessions outside the agent's environment. Restrict the agent's network access separately. The host needs HTTPS access to the selected providers.

> **Access follows the socket.** Anyone who can connect to a session socket can request its permitted reads. A session label identifies the window for you. It does not authenticate a client. Use one host per agent.

### Save a dedicated token

Create a short-lived token for the host. Keep the browser vault’s repository token separate. For [GitHub checks](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference), grant **Checks** read access on the selected repository. For [Vercel deployments](https://vercel.com/docs/rest-api/deployments/list-deployments), use a token authorized for the project and team. Run only the commands for the providers you need.

```sh
node agent-cli/dist/keyvault-host.cjs set github
node agent-cli/dist/keyvault-host.cjs set vercel
```

Enter and confirm a local passphrase of at least 15 characters for each provider. Then enter that provider's token. The terminal hides your typing. Keep tokens out of command arguments, chats and project files. Never enter a wallet seed, vault backup or recovery code.

### Choose what the agent can read

Replace the example repository and ref below. Run this command on the trusted host, then enter the GitHub token's local passphrase. Omit `--desktop` to review requests in the terminal.

```sh
node agent-cli/dist/keyvault-host.cjs serve codex \
  --github example/project --ref main --ttl 15m --desktop
```

For Vercel alone, use the Project ID from project settings and, if applicable, your team ID. To enable both providers in one session, include both sets of options in one command.

```sh
node agent-cli/dist/keyvault-host.cjs serve codex \
  --vercel prj_example --team team_example --ttl 15m --desktop
```

Use a simple ref without slashes, or a full commit SHA to pin one revision. A branch can move. A Vercel grant covers the project's environments, including production status. The agent cannot deploy or change targets. Omit `--allow` to review each request. Adding it preapproves the selected reads for the session.

## Connect an isolated agent

Keyvault does not create a sandbox. First try this connection with an offline host. Switch to live data only after checking that the agent can reach just its own session.

### Give the agent one connection

1. In the owner terminal, find the path printed after `KEYVAULT_SOCKET=`. Mount **only the directory containing this session's** `agent.sock` read-only at `/run/grant` inside the sandbox. Map the sandbox user to the socket owner's user ID.
2. Copy only `agent-cli/dist/keyvault.cjs` to `/opt/keyvault.cjs` inside the sandbox. Provide Node.js there. Keep the host program and token files outside.
3. Run the following commands inside the sandbox. Confirm that the listed tools and targets match the session you intended to share.

```sh
export KEYVAULT_SOCKET=/run/grant/agent.sock
node /opt/keyvault.cjs agent capabilities
```

### Choose a client

For a shell-based agent, run `node /opt/keyvault.cjs` followed by a command from the table. For a Model Context Protocol (MCP) client, register the same program over standard input and output using the example below. Adjust the paths to match the sandbox.

| CLI command | MCP tool | Information returned |
| --- | --- | --- |
| `agent capabilities` | `list_capabilities` | Label, expiry, demo and review settings, permitted tools and targets |
| `github checks` | `github_get_checks` | Counts by status or conclusion, total and truncation flag |
| `vercel deployments` | `vercel_get_deployments` | Up to five deployment states in provider order |

```json
{
  "mcpServers": {
    "keyvault": {
      "command": "node",
      "args": ["/opt/keyvault.cjs", "mcp"],
      "env": { "KEYVAULT_SOCKET": "/run/grant/agent.sock" }
    }
  }
}
```

Each tool takes an empty object, `{}`. Set the client's timeout above 40 seconds to allow for review and the provider response. Try asking your agent, "Which Keyvault checks can you read? If GitHub is available, report how many checks failed." Review the request in the owner window.

## Troubleshooting

### If the desktop window is waiting

**Waiting for requests** means no decision is pending. In the offline desktop demo, select a service and click **Simulate agent request**. In a live session, the agent must make a request first. If the demo button is missing, rebuild with `bun run build:agent`, close the old window and relaunch with `demo codex --desktop`.

If the window cannot open, check that Python 3 has Tk and a display is available. Omit `--desktop` to use the terminal instead. If a request goes through without asking, check whether you started the host with `--allow`. This option preapproves the selected reads until the session ends.

### If a request fails

| Message | What to do |
| --- | --- |
| `session_unavailable` or `session_closed` | Check that the host is running and the socket path is absolute. After restarting, update the path or remount the new session directory. |
| `not_granted` | Check `agent capabilities`. To change scope, stop the session and start a new host with the required target. |
| `denied` | The owner declined or the 30-second window elapsed. If the owner wants to proceed, send a fresh request. |
| `busy` | Finish the current request before starting another. Only one provider request can run at a time. |
| `rate_limited` | Wait a minute. The host accepts at most ten provider requests in a rolling minute. |
| `invalid_operation` | Use a listed command without extra targets or pass `{}` to the MCP tool. |
| `request_failed` | Check the token, target IDs, ref and host connection. The host also rejects redirects, unexpected results and responses over 2 MiB. |

### End access and replace a token

Click **Revoke access**, close the window, type `revoke` in the owner terminal in text mode or press Ctrl+C. Sessions expire after 15 minutes by default. Use `--ttl` with 1 to 60 whole minutes, such as `5m`. Stopping a session cannot recall a request already sent to a provider.

The host stores encrypted tokens in `~/.keyvault-agent/github.json` and `~/.keyvault-agent/vercel.json`, separate from the browser vault. If you lose a passphrase or suspect a leak, stop affected sessions, revoke the old token with its provider and use `set` to save a replacement. Replacing a file leaves running sessions unchanged.

> **Privacy reminder.** A remote model can see the targets and summaries you share. Providers can observe requests. The window shows recent activity without a separate audit file. Terminal history or scrollback may retain targets and decisions.
