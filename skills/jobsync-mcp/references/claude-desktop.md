# Claude Desktop

Claude Desktop launches MCP servers as local processes from `claude_desktop_config.json`, so it reaches JobSync's remote endpoint through `mcp-remote`, a bridge run with `npx` (it needs Node.js installed). You can't edit Desktop's config for the user: give them the JSON below with their URL filled in, and they paste it.

## Quick

Fill the token into `AUTH_HEADER` in the JSON you hand over. It goes only into the code block the user copies; don't mention it anywhere else in your reply.

## Private

Leave `<your-token>` in the JSON and tell the user to replace it after pasting. Keep the word `Bearer` and the space before the token.

## Configure

The user opens Claude Desktop's **Settings → Developer → Edit Config**, which opens `claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "jobsync": {
      "command": "npx",
      "args": ["mcp-remote", "<url>/api/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <your-token>" }
    }
  }
}
```

The token sits in `env` rather than `args` because Claude Desktop on Windows doesn't escape spaces inside `args`, and `Bearer <token>` has one.

If the URL is a plain `http://` address that isn't `localhost`, such as a home-network IP, `mcp-remote` refuses it unless `"--allow-http"` is added to the end of `args`. Add it for that case only; HTTPS and `localhost` don't need it.

If the file already has an `mcpServers` object, the user adds the `jobsync` key inside it rather than pasting a second `mcpServers`. If it already has a `jobsync` entry, tell them to replace that entry, not add another.

## Apply

The user quits Claude Desktop fully (from the menu bar or system tray, not just closing the window) and reopens it. The JobSync tools then appear in the tools menu of a new chat.
