# Keyvault for coding agents

**Owner menu on Linux.** Run `bun run keyvault` from the repository root in a trusted terminal. This builds the CLI and opens the [guided menu](../docs/guide/keyvault-user-guide.md#open-the-owner-menu) for browser connections, Amazon S3, GitHub and browser transfers. After building, `node agent-cli/dist/keyvault-browser.cjs` also opens the menu. Use `-i` or `--interactive` to require a terminal. With no arguments and redirected input or output, the CLI prints help.

**[Verify backups](../docs/guide/keyvault-user-guide.md#verify-backups-with-the-owner-cli).** Use the owner menu or run `node agent-cli/dist/keyvault-browser.cjs browsers` after connecting from **Settings → Verify backups**. Run `node agent-cli/dist/keyvault-browser.cjs verify deep CONNECTION_ID` with the displayed ID. Substitute `quick` to reuse verified batches or `recovery` to test your exported files. Approve each request in the unlocked extension. Exit 0 means all configured backups matched the primary and no local revisions were pending. Exit 2 means the report needs attention, including when no additional backup exists. Exit 1 means no report was obtained. Verification is unavailable to coding agents through MCP.

**Scripted setup.** Build with `bun run build:agent`. The commands below preview changes. The CLI prints the apply command after checking the signed-in account.

```sh
node agent-cli/dist/keyvault-browser.cjs s3 setup --region us-east-1
node agent-cli/dist/keyvault-browser.cjs github setup --repo my-vault
```

**S3 delivery.** After **Delivery confirmed**, close the terminal and finish in the extension at your convenience. **Review or clean up S3 setups** shows the verification code or previews removal of an unused setup. Run `node agent-cli/dist/keyvault-browser.cjs s3 cleanup` to open this menu directly. If the helper is unavailable, **Manual setup** can display a newly generated key once in a private terminal after you type `SHOW`. Recordings or clipboard history can retain the secret. Scripted commands never print the secret.

For [S3 setup](../docs/guide/keyvault-user-guide.md#create-s3-storage-with-the-owner-cli), match the full setup ID in the menu or copy the plan command from the extension. For [GitHub setup](../docs/guide/keyvault-user-guide.md#prepare-the-repository), issue a separate fine-grained token after creating the repository. Provisioning is unavailable to the coding-agent client and MCP server. Keep the provider CLIs and their profiles outside the agent sandbox.

Looking for **browser-to-browser transfers**? Follow the [owner CLI guide](../docs/guide/keyvault-user-guide.md#transfer-a-secret-between-browser-profiles). The build also produces `dist/keyvault-browser.cjs`. Keep this executable, its native host and `~/.keyvault-browser` outside agent environments. It has no MCP interface or agent grant commands.

**User guide** · [Markdown](USER_GUIDE.md) · [PDF](../output/pdf/keyvault-agent-user-guide.pdf) · [CLI review and proposed improvements](docs/cli-review.md)

A local owner service handles authentication for two read-only operations. The CLI and the Model Context Protocol (MCP) server use the same session. Neither can select a different account, endpoint, Git ref or project.

| CLI command | MCP tool | What reaches the agent |
| --- | --- | --- |
| `agent capabilities` | `list_capabilities` | Session label, expiry, review mode, demo flag, permitted tools and their targets |
| `github checks` | `github_get_checks` | Counts by status or conclusion, total and a truncation flag for the first 100 check runs |
| `vercel deployments` | `vercel_get_deployments` | Up to five deployment states in provider order, across the selected project's environments |

There are no tools to retrieve secrets, run shell commands, send generic requests, read build logs, change permissions, deploy or sign transactions.

## Try it offline

Use a trusted checkout on Linux or macOS with Bun and Node.js 22.19+ (tested on Node 24 on Linux). Run these commands from the monorepo root.

```sh
bun install --frozen-lockfile
bun run build:agent
node agent-cli/dist/keyvault-host.cjs demo codex --desktop
```

The desktop demo needs Python 3 with Tk and a graphical session. You can play both roles in one window.

1. Select **GitHub checks** and click **Simulate agent request**.
2. Click **Approve once** within 30 seconds. The sample result shows five passed checks and one failure.
3. Select **Vercel deployments**, click **Simulate agent request**, then **Deny**. The window confirms that no data was shared.
4. Review **Session activity**, then click **Revoke access** or close the window.

The simulator is available only in offline desktop demos. Requests follow the same permission checks, review settings, timeouts and rate limits as CLI requests. The demo never unlocks stored tokens or contacts providers.

### Try the CLI manually

To try the client and host in separate terminals, use the same build and start a terminal session without `--desktop`.

```sh
node agent-cli/dist/keyvault-host.cjs demo codex --ttl 5m
```

The owner terminal prints a temporary socket path. Copy its entire `KEYVAULT_SOCKET=...` line into a second terminal at the same repository root, then run the following commands there.

```sh
export KEYVAULT_SOCKET
node agent-cli/dist/keyvault.cjs agent capabilities
node agent-cli/dist/keyvault.cjs github checks
```

The owner terminal shows an approval ID. Enter the displayed `approve <id>` or `deny <id>` command there. Approval returns a synthetic result in the second terminal.

```json
{"ok":true,"result":{"demo":true,"counts":{"success":5,"failure":1},"total":6,"truncated":false}}
```

Try `node agent-cli/dist/keyvault.cjs vercel deployments` and deny the request. The CLI exits with status 1 and returns `{"ok":false,"error":"denied"}`. Type `revoke` in the owner terminal. Subsequent calls return `session_unavailable`.

For a desktop approval window, add `--desktop` to the host command. This requires Python 3 with Tk and a graphical session. **Approve once** applies to the current request only. **Revoke access** or closing the window ends the session. The window shows recent activity and the remaining session time. Passphrases and tokens are always entered in the trusted terminal.

## Using real tokens

**Isolate the agent first.** Anyone who can connect to the socket receives the session's permissions. The agent name is a label for the owner. Possession of the socket determines access. A second terminal is suitable for a human testing the demo. It provides no protection against an unrestricted same-user agent.

1. Run the owner service from a trusted, agent-inaccessible build and working directory. Keep its binary, Python panel, terminal, display, process memory, environment and storage outside the sandbox. Never run an agent-edited checkout as the owner.
2. Use an isolated agent environment with no access to your home directory, browser profiles, wallet, OS keychain, other sessions, desktop input or privileged management sockets. Limit its network access independently. The host needs HTTPS access to the configured providers.
3. Use dedicated, short-lived provider tokens with the narrowest available permissions. The [GitHub checks endpoint](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) accepts a fine-grained token with **Checks — Read** for the selected repository. For [Vercel deployment listing](https://vercel.com/docs/rest-api/deployments/list-deployments), use a token authorized for the selected project and team. A provider token can have broader rights than this interface exposes.
4. Run only the setup commands for providers you plan to use. Each prompts for a new local passphrase of at least 15 characters and a token, with echo disabled. Repeating a command replaces the saved token for that provider.

```sh
node agent-cli/dist/keyvault-host.cjs set github
node agent-cli/dist/keyvault-host.cjs set vercel
```

Start **one host per agent**. Replace the example targets with your own. Omit the Vercel options for a GitHub-only grant or omit both GitHub options for a Vercel-only grant.

```sh
node agent-cli/dist/keyvault-host.cjs serve codex \
  --github example/project --ref main \
  --vercel prj_example --team team_example \
  --ttl 15m --desktop
```

The host asks for each selected provider's local passphrase. The CLI accepts simple ref names without slashes or a commit SHA. A branch can move during a session. Use a full SHA to pin the revision. The optional team ID constrains Vercel queries and result validation.

Mount **only** the directory containing this session's `agent.sock` read-only at `/run/grant` in the sandbox. The socket is owner-only, so map the UID accordingly. Copy the standalone `agent-cli/dist/keyvault.cjs` client to `/opt/keyvault.cjs` there. Supply Node.js and set the following variable inside the sandbox.

```sh
export KEYVAULT_SOCKET=/run/grant/agent.sock
node /opt/keyvault.cjs agent capabilities
node /opt/keyvault.cjs github checks
```

The [Linux isolation test](test/isolation.mjs) shows exact Bubblewrap mount arguments for an offline client with no host home directory or network. The CLI and MCP server do not create a sandbox for the agent.

### Session controls

- Each session has a fresh Unix socket in a private directory. No TCP port or administrative API is exposed. Start a new session to change scope.
- The default lifetime is 15 minutes. `--ttl` accepts 1–60 whole minutes, such as `5m`. Review is required for every provider call unless the owner sets `--allow`, which preapproves only the specified reads until the session ends.
- Requests awaiting approval time out after 30 seconds. One provider request may be active at a time. At most ten provider requests may start in a rolling minute. Capability discovery needs no approval.
- Revoke in the terminal or window, or stop the host with Ctrl+C. Revocation closes the socket, cancels pending work and suppresses late results. A request already sent to a provider cannot be recalled. Replacing a saved token leaves existing sessions unchanged. Stop those sessions separately and revoke the token with its provider when needed.

### MCP configuration

For an MCP client **inside the isolated environment**, register the client bundle over stdio. Use paths as seen inside that environment.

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

All three tools take an empty arguments object. Tool discovery shows only the permitted reads and capability discovery. The host checks permission again on every request, including direct socket calls. Configure the MCP client's timeout above 40 seconds to allow for owner review and the provider response.

## Privacy and storage

The host keeps one encrypted file per configured provider at `~/.keyvault-agent/github.json` or `~/.keyvault-agent/vercel.json`. Each has a random AES-GCM key wrapped using Keyvault's [shared passphrase code](../shared/vaultCrypto.ts). The provider name is authenticated with the ciphertext. This store is independent of the extension, blockchain and sync cache. Never supply a vault backup, wallet seed or local recovery code. Lost passphrases require setting up a replacement token.

The host holds unlocked tokens in memory during a session and sends each only to its fixed provider over HTTPS. It refuses redirects and returns selected counts and states. The console and window show session activity without storing a separate audit file. Terminal scrollback may retain targets and decisions. A remote model may receive the granted repository, ref, project, team and returned summaries. Providers can observe requests. This preview does not protect against a compromised host, local file rollback or an agent that can control the owner interface.

## Verification

```sh
bun run test:agent
cd agent-cli
bun run test:isolation   # Optional Linux x86-64 check with Bubblewrap and user namespaces
bun run test:desktop     # Optional Tk control test with a display
```

Tests use synthetic data and simulated provider replies. They cover encrypted storage, scope checks, expiry, revocation, replay, malformed socket requests, provider response filtering and real CLI and MCP clients. Live provider permissions and deployment-specific sandbox configuration need separate verification.
