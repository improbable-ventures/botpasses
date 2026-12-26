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

test("the plugin folder holds only the hosted server, in both formats", () => {
  const dir = "plugins/botpasses";
  assert.deepEqual(readJson(`${dir}/.mcp.json`), { mcpServers: { botpasses: { type: "http", url: MCP_URL } } });
  assert.deepEqual(readJson(`${dir}/mcp.json`), {
    $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: { botpasses: { type: "streamable-http", url: MCP_URL } },
  });
  const files = readdirSync(join(process.cwd(), dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  // A hooks file, script or skill here would run on the machine of everyone who installs the plugin.
  assert.deepEqual(files, [".mcp.json", "README.md", "icon.png", "mcp.json", "plugin.json", "plugin.json"]);
});

test("both plugin manifests carry the same name and version", () => {
  const { name, version } = readJson("plugins/botpasses/plugin.json") as { name: unknown; version: unknown };
  assert.equal(name, "botpasses");
  assert.partialDeepStrictEqual(readJson("plugins/botpasses/.grok-plugin/plugin.json"), { name, version });
});
