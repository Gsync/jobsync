# Claude Code

Claude Code speaks streamable HTTP natively, so JobSync is added as an `http` server at user scope. User scope stores it in `~/.claude.json`, outside any repo, and makes it available in every project.

## Quick

You hold the token, so put it straight into the header. Substitute it for `<token>` in the Configure command; don't repeat it in your reply.

```json
"headers": { "Authorization": "Bearer <token>" }
```

## Private

The user adds this line to their shell profile (`~/.zshrc` or `~/.bashrc`; Windows is under **Windows** below), then opens a new terminal:

```bash
export JOBSYNC_TOKEN=<your-token>
```

The config references the variable, and Claude Code expands it when it starts:

```json
"headers": { "Authorization": "Bearer ${JOBSYNC_TOKEN}" }
```

The single quotes in the Configure command keep `${JOBSYNC_TOKEN}` literal, so the shell doesn't expand it to an empty string before Claude Code sees it.

## Configure

Check for an existing entry first with `claude mcp list`, which shows each server's name, URL and status but not its headers. If `jobsync` is there, tell the user its URL and that it lives in `~/.claude.json`, and ask before replacing it; replace it with `claude mcp remove jobsync --scope user` followed by the add below.

```bash
claude mcp add-json --scope user jobsync '{"type":"http","url":"<url>/api/mcp","headers":{"Authorization":"Bearer ${JOBSYNC_TOKEN}"}}'
```

For the Quick option, the header holds the token in place of `${JOBSYNC_TOKEN}`. The command prints an `Added …` line on success.

## Apply

The user exits and restarts `claude` (from a new terminal on the Private option, so it sees `JOBSYNC_TOKEN`). In the new session, `/mcp` lists `jobsync` as connected; `claude mcp list` shows the same from a terminal.

On the Private option, if Claude Code started without `JOBSYNC_TOKEN`, `claude mcp list` shows `jobsync` failing with "Invalid token" plus a warning, `Missing environment variables: JOBSYNC_TOKEN`. The token is fine: the user restarts `claude` from a terminal that has the variable, instead of generating a new token.

## Windows

PowerShell mangles double quotes inside a single-quoted argument to a native command, so pipe the JSON on stdin instead (`-` reads it from there):

```powershell
'{"type":"http","url":"<url>/api/mcp","headers":{"Authorization":"Bearer ${JOBSYNC_TOKEN}"}}' | claude mcp add-json --scope user jobsync -
```

On the Private option, set the variable with `setx JOBSYNC_TOKEN <your-token>` (or in the PowerShell profile), then open a new terminal.
