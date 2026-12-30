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

`plugins/botpasses/` holds the plugin for Grok's marketplace and for Cursor's. It contains only the hosted server's address. Raise `version` in both `.grok-plugin/plugin.json` and `.cursor-plugin/plugin.json` when it changes. Don't add a `plugin.json` at the folder's root: Grok Build would read it instead.

## Cursor Marketplace

Cursor reads `.cursor-plugin/marketplace.json` at the repo root, which points to `plugins/botpasses/`. There it reads `.cursor-plugin/plugin.json` and `mcp.json`; Grok reads `.mcp.json`. Cursor's [schemas](https://github.com/cursor/plugins/tree/main/schemas) refuse unknown keys, so don't copy `privacyPolicyUrl` or `author.url` over from the Grok manifest.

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

Then run `python3 scripts/generate-plugin-index.py`, `python3 scripts/validate-catalog.py` and `python3 scripts/generate-plugin-index.py --check` there, and commit the regenerated index. To ship a plugin change, first look for an open pull request there: xAI's daily workflow may already have opened one that updates our `sha`. If there is none, update `sha` the same way.

## awesome-remote-mcp-servers

[The list](https://github.com/punkpeye/awesome-remote-mcp-servers) needs a Glama connector page, a link to that page from botpasses.com, and a star from the account that opens the pull request. Give the address of the page with the link, `https://botpasses.com/docs/reference/mcp-tools`, in the pull request. The entry goes under Security, in alphabetical order:

```markdown
- [Botpasses](https://botpasses.com) `https://botpasses.com/mcp`
  [![Botpasses MCP connector](https://glama.ai/mcp/connectors/com.botpasses/botpasses/badges/score.svg)](https://glama.ai/mcp/connectors/com.botpasses/botpasses)
  🔐 - Call APIs with stored keys a person has approved; the key is removed from the response.
```

## ClawHub (OpenClaw)

`plugins/openclaw/` is a native OpenClaw plugin. The Agent Plugins bundle format can't carry `"auth": "oauth"`, and without that field OpenClaw never offers a sign-in. The scope in `package.json` must match the ClawHub owner that publishes it. Raise `version` in both `package.json` and `openclaw.plugin.json` for each release.

1. Run `clawhub package validate plugins/openclaw`, then delete the `plugins/openclaw/reports/` folder it writes.
2. Preview it: `clawhub package publish plugins/openclaw --family code-plugin --owner improbable-fleet --source-repo improbable-ventures/botpasses --source-commit <full commit SHA on dev> --source-path plugins/openclaw --dry-run`.
3. Publish with the same command without `--dry-run`, or upload the folder at [Publish Plugin](https://clawhub.ai/plugins/publish).

To test a sign-in, install the folder in a throwaway OpenClaw (`openclaw plugins install <path>`), start the Gateway with token auth, and run `openclaw mcp login botpasses`. It should print a `https://botpasses.com/oauth/authorize` link. With the Gateway stopped, the command says there is no such server, because only a running Gateway reads servers that plugins declare.
