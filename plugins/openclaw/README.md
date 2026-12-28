# Botpasses for OpenClaw

Connects your agent to the hosted [Botpasses](https://botpasses.com) MCP server. You store an API key in Botpasses, the agent asks to use it, and you approve one call or let later calls run without asking again. Botpasses makes the call and removes that key from the response.

- **What it installs:** one remote MCP server, `https://botpasses.com/mcp`. No hooks, scripts, skills or local commands.
- **Sign-in:** with the Gateway running, run `openclaw mcp login botpasses` and open the link it prints. You sign in to your own Botpasses account. The plugin holds no key or token.
- **License:** MIT, the same as [the Botpasses repo](https://github.com/improbable-ventures/botpasses).

Setup help: https://botpasses.com/docs
