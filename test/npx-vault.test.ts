import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";

const root = process.cwd();

// The npm package `vault` is someone else's, and `botpasses` is not published, so npx could
// download and run code that isn't ours, with VAULT_MASTER_KEY in its environment.
const NPX_COMMAND = /\bnpx\s+(?:-\S+\s+)*(?:vault|botpasses)\b/;
const NPX_CONFIG = /\bnpx\b[^`{}]{0,60}\[\s*(?:"-[^"]*",\s*)*"(?:vault|botpasses)"/;

function fetchesFromNpm(text: string): boolean {
  return NPX_COMMAND.test(text) || NPX_CONFIG.test(text);
}

function textFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(?:md|mdx|ts|js|mjs|astro|json)$/.test(e.name))
    .map((e) => relative(root, join(e.parentPath, e.name)));
}

test("no doc, prompt or in-app text runs the CLI through npx", () => {
  for (const bad of [
    "npx vault init",
    "npx -y vault mcp",
    "npx botpasses serve",
    '"command": "npx",\n      "args": ["vault", "mcp"]',
    '"command": "npx", "args": ["-y", "vault", "mcp"]',
    'using command npx with args ["vault","mcp"]',
  ]) {
    assert.ok(fetchesFromNpm(bad), `the check misses: ${bad}`);
  }
  // Dated plans are history, not instructions.
  const docs = textFiles("docs").filter((f) => !f.startsWith(join("docs", "plans")));
  const files = ["README.md", "INSTALL.md", "AGENTS.md", ...docs, ...textFiles("site/src"), ...textFiles("src")];
  assert.ok(files.includes(join("site", "src", "lib", "bootstrap-prompts.ts")));
  const found = files.filter((f) => fetchesFromNpm(readFileSync(join(root, f), "utf8")));
  assert.deepEqual(found, [], "use `npm run vault -- <command>`, or node with the path to bin/vault.js for MCP");
});

test("the documented MCP config starts our server from a folder outside the repo", () => {
  for (const rel of ["README.md", "site/src/content/docs/install.md", "site/src/content/docs/connect/cursor.md"]) {
    assert.match(
      readFileSync(join(root, rel), "utf8"),
      /"command": "node",\s+"args": \["\/absolute\/path\/botpasses\/bin\/vault\.js", "mcp"\]/,
      rel,
    );
  }
  const cwd = mkdtempSync(join(tmpdir(), "botpasses-mcp-cwd-"));
  try {
    const initialize = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    };
    const run = spawnSync(process.execPath, [join(root, "bin", "vault.js"), "mcp"], {
      cwd,
      env: { ...process.env, VAULT_HOME: join(cwd, "vault"), VAULT_MASTER_KEY: "ab".repeat(32), VAULT_USER_JWT: undefined },
      input: `${JSON.stringify(initialize)}\n`,
      encoding: "utf8",
      timeout: 30_000,
    });
    const first: unknown = JSON.parse(run.stdout.split("\n")[0] ?? "");
    assert.partialDeepStrictEqual(first, { id: 1, result: { serverInfo: { name: "botpasses" } } });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
