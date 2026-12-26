# MCP directory listings

`server.json` and `gemini-extension.json` in the repo root describe the hosted server at `https://botpasses.com/mcp`. They list no npm package because we don't publish one.

## MCP Registry

The entry is `com.botpasses/botpasses`. A published version can't be changed, so check the text first.

1. Raise `version` in `server.json`.
2. Run `mcp-publisher validate server.json`.
3. Load `MCP_REGISTRY_KEY` from the main checkout's `.env.local` into `MCP_PRIVATE_KEY`, for this command only, and run `mcp-publisher login dns --domain botpasses.com`. The key's public half is the `v=MCPv1` TXT record on botpasses.com; keep that record.
4. Run `mcp-publisher publish server.json`.
5. Check `https://registry.modelcontextprotocol.io/v0.1/servers?search=botpasses`.

Glama reads the registry.

## Gemini CLI gallery

The gallery's crawler reads `gemini-extension.json` from the default branch (`dev`) of public repos with the `gemini-cli-extension` topic, once a day. Raise its `version` when the file changes. If the entry is missing after two days, check that GitHub has indexed the file: `gh api 'search/code?q=repo:improbable-ventures/botpasses+filename:gemini-extension.json' --jq .total_count`.

## Plugin folder

`plugins/botpasses/` holds the plugin that Grok's marketplace and ClawHub install. It contains only the hosted server's address. Raise `version` in both `plugin.json` files when it changes.

## Grok plugin marketplace

Open a pull request on [xai-org/plugin-marketplace](https://github.com/xai-org/plugin-marketplace) that adds one entry to `.grok-plugin/marketplace.json`:

```json
{
  "name": "botpasses",
  "description": "Lets AI agents call APIs with your approval and keeps your API keys out of the conversation. Connects to the hosted Botpasses MCP server; sign in with your Botpasses account on first use.",
  "category": "security",
  "source": {
    "source": "url",
    "url": "https://github.com/improbable-ventures/botpasses.git",
    "sha": "<full commit SHA on dev>",
    "path": "plugins/botpasses"
  },
  "homepage": "https://botpasses.com",
  "keywords": ["botpasses"],
  "domains": ["botpasses.com"]
}
```

Then run `python3 scripts/generate-plugin-index.py`, `python3 scripts/validate-catalog.py` and `python3 scripts/generate-plugin-index.py --check` there, and commit the regenerated index. To ship a plugin change, update `sha` the same way.

## awesome-remote-mcp-servers

[The list](https://github.com/punkpeye/awesome-remote-mcp-servers) needs a Glama connector page, a link to that page from botpasses.com, and a star from the account that opens the pull request. The entry goes under Security, in alphabetical order:

```markdown
- [Botpasses](https://botpasses.com) `https://botpasses.com/mcp`
  [![Botpasses MCP connector](https://glama.ai/mcp/connectors/com.botpasses/botpasses/badges/score.svg)](https://glama.ai/mcp/connectors/com.botpasses/botpasses)
  🔐 - Call APIs with stored keys after a person approves; responses come back with secrets removed.
```

## ClawHub

Publish `plugins/botpasses/` with the [Publish Plugin](https://docs.openclaw.ai/clawhub/publishing) page. ClawHub reads the root `plugin.json` and `mcp.json`; keep `.claude-plugin`, `.codex-plugin` and `.cursor-plugin` folders out, because it would read those first. After installing, users sign in with `openclaw mcp login`.
