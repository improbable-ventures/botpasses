# Botpasses plugin

Connects your agent to the hosted [Botpasses](https://botpasses.com) MCP server. You store an API key in Botpasses, the agent asks to use it, and you approve. Botpasses makes the call and removes secrets from the response.

- **What it installs:** one remote MCP server. No hooks, scripts, skills or local commands.
- **Network:** `https://botpasses.com/mcp`.
- **Sign-in:** OAuth to your own Botpasses account the first time you connect. The plugin holds no key or token.
- **License:** MIT, the same as [the Botpasses repo](https://github.com/improbable-ventures/botpasses).

`.mcp.json` and `.grok-plugin/` are for Grok Build. `mcp.json` and `plugin.json` are the [Agent Plugins](https://agent-plugins.org) form, which OpenClaw reads.

Setup help: https://botpasses.com/docs
