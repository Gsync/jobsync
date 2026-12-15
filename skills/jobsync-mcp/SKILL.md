---
name: jobsync-mcp
description: Connect this agent to a self-hosted JobSync job tracker over MCP, then use its tools. Use when the user asks to set up, connect, install or troubleshoot JobSync MCP, or to add jobs, score job fit, draft cover letters or log interview questions in JobSync.
---

# JobSync MCP

JobSync is a self-hosted job application tracker with a built-in MCP server. This skill gets you connected with two pieces of information from the user, their JobSync URL and an access token, then shows how to use the tools.

If you fetched this file by link rather than from an installed skills folder, relative paths mean nothing to you: read every `references/…` file below from `https://raw.githubusercontent.com/Gsync/jobsync/main/skills/jobsync-mcp/` (for example `https://raw.githubusercontent.com/Gsync/jobsync/main/skills/jobsync-mcp/references/claude-code.md`).

## Step 0: Already connected?

Check this first, so an everyday request like "add this job" never turns into onboarding.

- Tools whose names end in `add_job` and `list_jobs` are available to you → skip to **Using JobSync**. Clients prefix them (Claude Code shows `mcp__jobsync__add_job`) and may list them as deferred tools you load before calling.
- Your client's config has a `jobsync` MCP entry but those tools are missing → go to **Troubleshooting**.
- Neither → continue with **Setup**.

## Before you start

The user needs two things from JobSync: its URL, and a token from **Settings → Access Tokens → Generate** (the avatar menu at the bottom of the sidebar). That page also shows the **Endpoint URL**, which is the JobSync URL with `/api/mcp` on the end. A token is shown once, when it's generated; a lost one is revoked and replaced, not recovered.

Tokens are secrets. Never repeat one back: not in replies, config previews, command echoes or diagnostics, except the one config block a reference tells you to hand the user to paste. Check whether a token is set without printing it, and never print an env file. When you describe an existing config entry, give its URL and file path only, because it may hold a literal token.

## Setup

1. **Ask for the JobSync URL.** Normalize it: drop a trailing `/`, drop an existing `/api/mcp`, then append `/api/mcp`. Users paste either form, and a doubled `/api/mcp` fails with 404. If it has no `http://` or `https://`, ask which one.
2. **Pick the reference for your client** and read it now:
   - Claude Code → `references/claude-code.md`
   - Codex → `references/codex.md`
   - Hermes → `references/hermes.md`
   - Claude Desktop → `references/claude-desktop.md`
   - Anything else (OpenClaw, Cursor, ChatGPT, …) → `references/other.md`, whether or not you can edit files: if you can, follow it; if you can't, hand its steps to the user.
3. **Get the token.** If one is already configured, use it without asking. Check with `[ -n "$JOBSYNC_TOKEN" ]`, and for the env file the reference names, `grep -q '^JOBSYNC_TOKEN=' <file>`; both answer yes or no without showing the token. Otherwise ask one question with two options, quick first:
   - **Quick**: the user pastes the token here and you write it into the client's own config or env file, outside any repo. Say once that a pasted token stays in this chat's history.
   - **Private**: the user stores it themselves, following the reference's Private steps, and you never see it.
4. **Write the config** following the reference's Quick or Private steps and its Configure step. If a `jobsync` entry already exists, show its URL and file path only and ask before replacing it. Never add a second entry.
5. **Run the endpoint check** below. On the Private option, run it only if `[ -n "$JOBSYNC_TOKEN" ]` succeeds in your shell. A token exported in a shell profile after you started is invisible to you, and curl would fail with 401 "Missing or malformed Authorization header". If it's empty, skip the check, finish the config, and tell the user to restart you from a new terminal.
6. **Apply and confirm.** Tell the user how to apply the config (the reference's Apply step). The test is `list_jobs` with `limit: 1`: it works with no jobs saved and spends 1 of the 100 requests/hour, and success means connected. If the client reloads MCP in place (Hermes), call it yourself. If it must restart (Claude Code, Codex, Claude Desktop), the restart ends this conversation, so tell the user to ask "list one JobSync job" in the new session.

## Endpoint check

This sends an MCP `initialize` request, which costs nothing against the rate limit. On the Quick option, substitute the pasted token for `$JOBSYNC_TOKEN` in the command, and don't repeat it in your reply.

```bash
curl -sS --max-time 10 -w "\n%{http_code}\n" -X POST "<url>/api/mcp" -H "Authorization: Bearer $JOBSYNC_TOKEN" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"jobsync-setup-check","version":"1"}}}'
```

Read the body, not just the status code. A reverse proxy's login page also answers 200.

- Body contains `"serverInfo"` naming `jobsync` → the server and token work.
- `200` without that → something else answered: a proxy login page, or the wrong host.
- `401` → read the body. "Missing or malformed Authorization header" means you can't see the token (step 5). "Invalid token" or "Token expired" means the user generates a new one, then choose Quick or Private again.
- `404` → wrong URL, or MCP is disabled: a production JobSync needs `MCP_ENABLED=true` in its environment.
- curl error (connection refused, couldn't connect, timed out, could not resolve) → wrong host or port, JobSync isn't running, or your sandbox blocks network access (Codex's default sandbox does). Curl can't tell these apart, so finish the setup and give the user the Apply step (usually: restart the client, then ask "list one JobSync job"). Mention checking that JobSync is running at the URL only if that test fails.

## Troubleshooting

For a `jobsync` entry whose tools don't appear:

1. Restart the client fully. Most clients read MCP config only at startup.
2. Run the endpoint check with the configured URL and token.
3. Expired or revoked token → the user generates a new one; choose Quick or Private again and replace the token in the existing entry.
4. The URL must match the Endpoint URL on **Settings → Access Tokens**, including `/api/mcp`.

## Using JobSync

The server's tool descriptions document each tool. These are the workflows that chain them:

- **A job posting** → `find_job` first to see whether it's saved, then `add_job` with the full posting text. Around 150 words or more gets a full match score; a shorter one is flagged provisional. When `add_job` offers a match, complete it: it hands you the resume and you save the result with `save_match_result`.
- **Cover letters** → `list_jobs` to find the jobs, `get_resume` once, `get_job_details` per job, draft each letter yourself, then `save_cover_letter`.
- **An interview debrief** → `add_questions_batch` with every question at once.
- **Rate limit** → 100 tool calls per hour, shared with the JobSync API; a batch spends one per item.

Everything else, including what each tool can and can't change: https://github.com/Gsync/jobsync/wiki/mcp
