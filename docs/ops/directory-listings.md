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
