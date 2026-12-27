import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const MCP_URL = "https://botpasses.com/mcp";

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(join(process.cwd(), name), "utf8"));
}

test("server.json lists only the hosted server", () => {
  const server = readJson("server.json");
  assert.partialDeepStrictEqual(server, {
    name: "com.botpasses/botpasses",
    remotes: [{ type: "streamable-http", url: MCP_URL }],
  });
  assert.ok(typeof server === "object" && server !== null && "description" in server);
  assert.ok(String(server.description).length <= 100, "the MCP Registry refuses a description over 100 characters");
  assert.ok(!("packages" in server), "we publish no package");
});

test("gemini-extension.json points at the hosted server and runs nothing locally", () => {
  assert.partialDeepStrictEqual(readJson("gemini-extension.json"), { name: "botpasses" });
  const { mcpServers } = readJson("gemini-extension.json") as { mcpServers: unknown };
  assert.deepEqual(mcpServers, { botpasses: { httpUrl: MCP_URL } });
});

test("the plugin folder holds only the hosted server", () => {
  const dir = "plugins/botpasses";
  assert.deepEqual(readJson(`${dir}/.mcp.json`), { mcpServers: { botpasses: { type: "http", url: MCP_URL } } });
  // A hooks file, script or skill here would run on the machine of everyone who installs the plugin.
  assert.deepEqual(readdirSync(join(process.cwd(), dir), { recursive: true }).sort(), [
    ".grok-plugin",
    ".grok-plugin/plugin.json",
    ".mcp.json",
    "README.md",
    "assets",
    "assets/icon.png",
  ]);
});

test("the plugin manifest has no key that could run something, such as hooks", () => {
  const manifest = readJson("plugins/botpasses/.grok-plugin/plugin.json");
  assert.ok(typeof manifest === "object" && manifest !== null);
  assert.deepEqual(Object.keys(manifest).sort(), [
    "author",
    "description",
    "displayName",
    "homepage",
    "keywords",
    "license",
    "name",
    "privacyPolicyUrl",
    "repository",
    "version",
  ]);
});
