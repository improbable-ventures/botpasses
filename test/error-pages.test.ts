/**
 * BOTP-45: a person whose browser opens a page that fails sees an error page; API, MCP and OAuth
 * clients still get JSON. The script-drawn pages load error-screen.js ahead of their own script.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { enrollTotpHtml, signInHtml, verifyTotpHtml } from "../src/hosted/auth-pages.ts";
import { hostedCollectHtml } from "../src/hosted/collect-page.ts";
import { errorPageHtml } from "../src/hosted/error-page.ts";
import { assetPath } from "../src/hosted/hosted-assets.ts";
import { wantsErrorPage } from "../src/hosted/http-util.ts";
import { hostedOperatorHtml } from "../src/hosted/operator-page.ts";
import { bootConsoleServer } from "./helpers/console-boot.ts";

const BROWSER = { accept: "text/html,application/xhtml+xml,*/*;q=0.8" };

test("an unknown address is a page for a browser and JSON for everything else", async () => {
  const server = await bootConsoleServer();
  try {
    const page = await fetch(`${server.base}/nope`, { headers: BROWSER });
    assert.equal(page.status, 404);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
    assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    const html = await page.text();
    assert.match(html, /Page not found/);
    assert.match(html, /href="\/">Home/);

    const plain = await fetch(`${server.base}/nope`);
    assert.equal(plain.status, 404);
    assert.deepEqual(await plain.json(), { error: "not found" });
    for (const path of ["/api/nope", "/mcp/nope", "/oauth/nope"]) {
      const res = await fetch(`${server.base}${path}`, { headers: BROWSER });
      assert.equal(res.status, 404, path);
      assert.deepEqual(await res.json(), { error: "not found" }, path);
    }
  } finally {
    await server.close();
  }
});

test("with a site root an unknown address gets the site's own 404 page", async () => {
  const siteRoot = mkdtempSync(join(tmpdir(), "botp45-site-"));
  writeFileSync(join(siteRoot, "404.html"), "<h1>Site 404</h1>");
  const server = await bootConsoleServer({ siteRoot });
  try {
    const page = await fetch(`${server.base}/nope`, { headers: BROWSER });
    assert.equal(page.status, 404);
    assert.equal(await page.text(), "<h1>Site 404</h1>");
  } finally {
    await server.close();
    rmSync(siteRoot, { recursive: true });
  }
});

test("a server error is a page with the request id and none of the error's text", async (t) => {
  const server = await bootConsoleServer();
  const canary = "ghp_CANARY_error_page";
  const logged: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => void logged.push(args.map(String).join(" ")));
  t.mock.method(server.kernel, "getNeed", async () => {
    throw new Error(canary);
  });
  try {
    const page = await fetch(`${server.base}/collect/need_1`, { headers: BROWSER });
    assert.equal(page.status, 500);
    const html = await page.text();
    assert.match(html, /This page didn't load/);
    assert.ok(html.includes(page.headers.get("x-request-id") ?? "missing"), "shows the request id");
    assert.ok(!html.includes(canary));
    assert.ok(logged.some((l) => l.includes('"event":"exception"')), "still captured server-side");

    const api = await fetch(`${server.base}/collect/need_1`);
    assert.equal(api.status, 500);
    assert.equal(((await api.json()) as { error: string }).error, "Internal error");
  } finally {
    await server.close();
  }
});

test("wantsErrorPage: only a GET or HEAD for html outside the machine paths", () => {
  assert.equal(wantsErrorPage("GET", "/console", BROWSER.accept), true);
  assert.equal(wantsErrorPage("GET", "/apiary", BROWSER.accept), true);
  assert.equal(wantsErrorPage("POST", "/console", BROWSER.accept), false);
  assert.equal(wantsErrorPage("GET", "/console", "*/*"), false);
  assert.equal(wantsErrorPage("GET", "/console", undefined), false);
  for (const path of ["/api", "/api/items", "/mcp", "/oauth/token", "/runtime/resolve", "/.well-known/x", "/ready"]) {
    assert.equal(wantsErrorPage("GET", path, BROWSER.accept), false, path);
  }
});

test("errorPageHtml escapes the message", () => {
  assert.ok(!errorPageHtml(400, "<script>x</script>").includes("<script>x"));
});

test("console, collect and sign-in pages load error-screen.js before their own script", () => {
  const pages: [string, string, string][] = [
    ["console", hostedOperatorHtml({ hosted: true, nonce: "n" }), assetPath("console.js")],
    ["collect", hostedCollectHtml({ needId: "n1", origin: "https://botpasses.com", nonce: "n" }), assetPath("collect.js")],
    ["sign-in", signInHtml(), assetPath("auth.js")],
    ["enroll", enrollTotpHtml(), assetPath("auth.js")],
    ["verify", verifyTotpHtml(), assetPath("auth.js")],
  ];
  for (const [name, html, own] of pages) {
    const guard = html.indexOf(assetPath("error-screen.js"));
    assert.ok(guard > 0 && guard < html.indexOf(own), name);
  }
});
