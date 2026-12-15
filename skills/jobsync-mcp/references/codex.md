# Codex

Codex connects to streamable-HTTP servers itself. Put the token in the server's `http_headers` in `~/.codex/config.toml`, outside any repo, rather than in an environment variable: the terminal `codex` may run its MCP servers in a background app server (`codex app-server`) that reads environment variables and `~/.codex/.env` only when it starts, often days earlier, while it rereads `config.toml` for every new session.

## Quick

You hold the token, so write it into the header. Substitute it for `<token>` in the Configure block; don't repeat it in your reply.

```toml
http_headers = { "Authorization" = "Bearer <token>" }
```

## Private

Write the Configure block with `<your-token>` in place of `<token>`, and tell the user to open `~/.codex/config.toml` and replace `<your-token>` with their token, keeping `Bearer ` and the space. You never see it. Your shell can't see it either, so skip the curl endpoint check.

On either option, Codex's default sandbox blocks network access, so the curl endpoint check fails to connect even when JobSync is up. If it does, carry on. Don't tell the user to start JobSync: tell them to exit and start a new `codex` session, check `/mcp`, and ask "list one JobSync job".

## Configure

Check for an existing entry first with `codex mcp get jobsync`; it masks header values, so it's safe to run. If one exists, tell the user its URL and that it lives in `~/.codex/config.toml`, and ask before replacing it; replace the whole `[mcp_servers.jobsync]` table rather than adding a second one. Otherwise add this table to `~/.codex/config.toml`, keeping everything else in the file:

```toml
[mcp_servers.jobsync]
url = "<url>/api/mcp"
http_headers = { "Authorization" = "Bearer <token>" }
```

## Apply

The user exits and starts a new `codex` session. In it, `/mcp` lists `jobsync` and its tools.

If `/mcp` shows `jobsync` as failed with 0 tools, run the endpoint check with the configured token. If that succeeds, look at the entry: one that reads the token from an environment variable (`bearer_token_env_var`, or `env_http_headers`, often from an older setup) fails when the background app server started before the variable existed. Either rewrite the entry with `http_headers` as above, or restart the app server with `codex app-server daemon restart`. Ask before restarting: it interrupts every open Codex session, including this one if you are Codex, so run it as your last step or have the user run it from another terminal.

## Windows

The file is `%USERPROFILE%\.codex\config.toml`.
