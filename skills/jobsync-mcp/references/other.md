# Other clients

Use this for any client without its own reference: OpenClaw, Cursor, ChatGPT and the rest. JobSync's endpoint is a standard streamable-HTTP MCP server authenticated with a bearer token, which most clients support natively.

If you can edit your client's config, follow the steps yourself. If you can't, give the user the steps and the JSON with their URL filled in.

## Quick

Put the token straight into the `Authorization` header in the config. If you're handing the JSON to the user, fill the token in only inside the code block they copy; don't mention it anywhere else in your reply.

## Private

Use the client's own secret store or environment-variable support if it has one, referencing the variable in the header the way the client's docs describe. Otherwise leave `<your-token>` in the JSON and tell the user to replace it after pasting.

## Configure

This is the common shape. Key names vary by client: some use `servers` instead of `mcpServers`, or `"type": "http"` instead of `"streamable-http"`, so check the client's MCP docs and adapt.

```json
{
  "mcpServers": {
    "jobsync": {
      "type": "streamable-http",
      "url": "<url>/api/mcp",
      "headers": { "Authorization": "Bearer <your-token>" }
    }
  }
}
```

If the config already has a `jobsync` entry, tell the user its URL and the file path, and ask before replacing it. Add only the `jobsync` key, keeping any other servers.

If the client supports only local (stdio) servers, use the `mcp-remote` bridge instead, as in `claude-desktop.md`.

## Apply

Most clients read MCP config only at startup: restart the client fully, then check its MCP or tools list for `jobsync`.
