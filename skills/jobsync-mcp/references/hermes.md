# Hermes

Hermes connects to streamable-HTTP servers itself. It reads `~/.hermes/.env` into its environment and resolves `${VAR}` placeholders in a server's `headers` when it connects, so the token lives in `.env` and the config holds only the placeholder.

## Quick

Write the token to `~/.hermes/.env` as `JOBSYNC_TOKEN=<token>`, without echoing it. If the file already has a `JOBSYNC_TOKEN=` line, replace that line instead of adding a second one. Then write the config from **Configure**.

## Private

The user runs Hermes' own command, which prompts for the token without showing it, saves it to `~/.hermes/.env` as `MCP_JOBSYNC_API_KEY`, and writes the `jobsync` entry and its header itself:

```bash
hermes mcp add jobsync --url <url>/api/mcp
```

They answer yes to "Does this server require authentication?" and paste the token at the prompt. You write no config on this option; skip **Configure**. Your shell can't see the token, so skip the curl endpoint check and use `hermes mcp test jobsync` instead (**Apply**).

To replace an expired or revoked token, `hermes mcp add` isn't enough on its own: it finds the saved key and reuses it without prompting. The user first opens `~/.hermes/.env` and either puts the new token in the `MCP_JOBSYNC_API_KEY=` line or deletes the `MCP_JOBSYNC_API_KEY=` line and runs the command again.

## Configure

Read `~/.hermes/config.yaml` first. If `mcp_servers` already has a `jobsync` entry, tell the user its URL and the file path, and ask before replacing it. Add or replace only the `jobsync` key, keeping any other servers:

```yaml
mcp_servers:
  jobsync:
    url: "<url>/api/mcp"
    headers:
      Authorization: "Bearer ${JOBSYNC_TOKEN}"
```

## Apply

In a running Hermes chat, run `/reload-mcp`, or `/reload mcp` on newer versions that don't know the hyphenated form, to reconnect to the configured servers. On older versions `/reload mcp` is read as plain `/reload`, which only rereads `.env`. From a terminal, `hermes mcp test jobsync` connects and lists the tools it found.
