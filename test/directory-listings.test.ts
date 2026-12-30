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

test("the README's Add to Kiro link installs only the hosted server and approves no tool", () => {
  const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
  const links = [...readme.matchAll(/https:\/\/kiro\.dev\/launch\/mcp\/add\?[^)\s]+/g)].map((m) => new URL(m[0]));
  assert.equal(links.length, 1);
  const params = links[0]?.searchParams;
  assert.equal(params?.get("name"), "botpasses");
  assert.deepEqual(JSON.parse(params?.get("config") ?? "null"), { url: MCP_URL, disabled: false, autoApprove: [] });
});

test("the plugin folder holds only the hosted server", () => {
  const dir = "plugins/botpasses";
  assert.deepEqual(readJson(`${dir}/.mcp.json`), { mcpServers: { botpasses: { type: "http", url: MCP_URL } } });
  // A hooks file, script or skill here would run on the machine of everyone who installs the plugin.
  assert.deepEqual(readdirSync(join(process.cwd(), dir), { recursive: true }).sort(), [
    ".cursor-plugin",
    ".cursor-plugin/plugin.json",
    ".grok-plugin",
    ".grok-plugin/plugin.json",
    ".mcp.json",
    "README.md",
    "assets",
    "assets/icon.png",
    "mcp.json",
  ]);
});

test("the Cursor plugin adds only the hosted server", () => {
  const dir = "plugins/botpasses";
  assert.deepEqual(readJson(`${dir}/mcp.json`), { mcpServers: { botpasses: { url: MCP_URL } } });
  const manifest = readJson(`${dir}/.cursor-plugin/plugin.json`) as Record<string, unknown>;
  // Cursor's schema refuses unknown keys, and keys such as hooks or skills could run something.
  assert.deepEqual(Object.keys(manifest).sort(), [
    "author",
    "description",
    "displayName",
    "homepage",
    "keywords",
    "license",
    "logo",
    "name",
    "repository",
    "version",
  ]);
  assert.equal(manifest.logo, "assets/icon.png");
  const grok = readJson(`${dir}/.grok-plugin/plugin.json`) as Record<string, unknown>;
  for (const key of ["name", "version", "description"]) assert.equal(manifest[key], grok[key], key);
  assert.deepEqual(readJson(".cursor-plugin/marketplace.json"), {
    name: "botpasses",
    owner: { name: "Botpasses" },
    plugins: [{ name: "botpasses", source: dir, description: manifest.description }],
  });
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

test("the OpenClaw plugin adds only the hosted server, with OAuth sign-in", () => {
  const dir = "plugins/openclaw";
  const manifest = readJson(`${dir}/openclaw.plugin.json`) as Record<string, unknown>;
  // Without auth: "oauth" OpenClaw connects but never offers a sign-in.
  assert.deepEqual(manifest.mcpServers, {
    botpasses: { url: MCP_URL, transport: "streamable-http", auth: "oauth" },
  });
  assert.deepEqual(Object.keys(manifest).sort(), [
    "categories",
    "configSchema",
    "description",
    "homepage",
    "id",
    "mcpServers",
    "name",
    "privacyPolicyUrl",
    "termsOfServiceUrl",
    "version",
  ]);
  const pkg = readJson(`${dir}/package.json`) as Record<string, unknown>;
  assert.equal(pkg.version, manifest.version);
  assert.ok(!("scripts" in pkg) && !("dependencies" in pkg), "installing the plugin must run and fetch nothing else");
  // The entry file runs in the Gateway of everyone who installs the plugin, so it must register nothing.
  assert.equal(
    readFileSync(join(process.cwd(), dir, "index.js"), "utf8"),
    "// OpenClaw requires an entry file. The plugin is only the MCP server named in openclaw.plugin.json.\n" +
      'export default { id: "botpasses", name: "Botpasses", register() {} };\n',
  );
  assert.deepEqual(readdirSync(join(process.cwd(), dir), { recursive: true }).sort(), [
    "README.md",
    "assets",
    "assets/icon.png",
    "index.js",
    "openclaw.plugin.json",
    "package.json",
  ]);
});
