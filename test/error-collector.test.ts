import assert from "node:assert/strict";
import { connect } from "node:net";
import { test } from "node:test";
import {
  BROWSER_ERRORS_JS,
  COLLECTOR_ORIGIN,
  buildCollectorReport,
  collectorConnectSrc,
  errorPlace,
  routePattern,
} from "../src/hosted/error-collector.ts";
import { hostedCollectHtml } from "../src/hosted/collect-page.ts";
import { captureException, packageVersion } from "../src/hosted/observe.ts";
import { hostedOperatorHtml } from "../src/hosted/operator-page.ts";
import { bootConsoleServer } from "./helpers/console-boot.ts";
import { getAsHost } from "./helpers/get-as-host.ts";

const CANARY = "sk-canary-7f3a9b2c";

async function quietly(run: () => Promise<void>): Promise<string> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    await run();
  } finally {
    console.error = original;
  }
  return lines.join("\n");
}

test("a server error reaches the collector without its message or the address's id", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  await quietly(() =>
    captureException(
      new TypeError(`[TEST] bad value ${CANARY}\n    at x (/tmp/${CANARY}.ts:1:1)`),
      { requestId: "req-1", path: `/api/items/${CANARY}/rotate?token=${CANARY}` },
      { ERRORS_KEY: "test-key", VAULT_DEPLOY_PLANE: "staging" },
      async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(null, { status: 204 });
      },
    ),
  );
  assert.equal(calls.length, 1);
  const { url, init } = calls[0] ?? { url: "", init: {} };
  assert.equal(url, `${COLLECTOR_ORIGIN}/server`);
  assert.equal((init.headers as Record<string, string>).authorization, "Bearer test-key");
  assert.ok(init.signal instanceof AbortSignal);
  const body = String(init.body);
  assert.ok(!body.includes(CANARY), body);
  const { line, ...rest } = JSON.parse(body) as Record<string, unknown>;
  assert.ok(typeof line === "number" && line > 0);
  assert.deepEqual(rest, {
    environment: "staging",
    type: "TypeError",
    file: "test/error-collector.test.ts",
    route: "/api/items/:id/rotate",
    request_id: "req-1",
    release: `botpasses@${packageVersion()}`,
    test: true,
  });
});

test("no ERRORS_KEY sends nothing, and a failed send is logged without the key", async () => {
  let sent = 0;
  await quietly(() =>
    captureException(new Error("x"), {}, {}, async () => {
      sent += 1;
      return new Response(null, { status: 204 });
    }),
  );
  assert.equal(sent, 0);
  const refused = await quietly(() =>
    captureException(new Error("x"), {}, { ERRORS_KEY: "test-key" }, async () => new Response(null, { status: 401 })),
  );
  assert.match(refused, /"event":"collector_send_failed","status":401/);
  const down = await quietly(() =>
    captureException(new Error("x"), {}, { ERRORS_KEY: "test-key" }, async () => {
      throw Object.assign(new Error("late"), { name: "TimeoutError" });
    }),
  );
  assert.match(down, /"event":"collector_send_failed","reason":"TimeoutError"/);
  assert.ok(!`${refused}${down}`.includes("test-key"));
});

test("only fixed route words leave the server", () => {
  assert.equal(routePattern("/api/need-items/need_1/fulfill"), "/api/need-items/:id/fulfill");
  assert.equal(routePattern("/collect/hunter"), "/collect/:id");
  assert.equal(routePattern("/console#hunter"), "/console");
  assert.equal(routePattern("/"), "/");
});

test("an odd error name or a thrown string never carries text", () => {
  const plane = { environment: "production", release: "r" };
  const named = Object.assign(new Error("x"), { name: `Bad ${CANARY}` });
  assert.equal(buildCollectorReport(named, {}, plane).type, "Error");
  assert.deepEqual(buildCollectorReport(CANARY, {}, plane), { environment: "production", type: "Error", release: "r" });
});

test("the place is the first frame in our code, else the dependency's", () => {
  const err = new Error("m");
  const dep = "    at f (/app/node_modules/pg/lib/client.js:10:2)";
  const ours = "    at async g (file:///app/src/hosted/http.ts:20:4)";
  err.stack = `Error: m\n    at node:internal/x:1:1\n${dep}\n${ours}`;
  assert.deepEqual(errorPlace(err, "/app/"), { file: "src/hosted/http.ts", line: 20 });
  err.stack = `Error: m\n${dep}`;
  assert.deepEqual(errorPlace(err, "/app/"), { file: "node_modules/pg/lib/client.js", line: 10 });
  err.stack = "Error: m\n    at h (/elsewhere/x.js:1:1)";
  assert.deepEqual(errorPlace(err, "/app/"), {});
});

test("only botpasses.com pages may reach the collector", () => {
  assert.deepEqual(collectorConnectSrc("https://botpasses.com"), [COLLECTOR_ORIGIN]);
  assert.deepEqual(collectorConnectSrc("https://staging.botpasses.com/"), [COLLECTOR_ORIGIN]);
  for (const other of ["https://vault.example.com", "http://127.0.0.1:8788", "https://botpasses.com.evil.test", ""]) {
    assert.deepEqual(collectorConnectSrc(other), []);
  }
  assert.ok(BROWSER_ERRORS_JS.startsWith("if (/(^|\\.)botpasses\\.com$/.test(location.hostname)) {"));
});

test("the reporter is the first script on hosted pages, with text off", () => {
  for (const html of [
    hostedCollectHtml({ needId: "need_1", origin: "https://botpasses.com", nonce: "n1" }),
    hostedOperatorHtml({ hosted: true, nonce: "n1" }),
  ]) {
    const first = /<script[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(first, /src="\/assets\/browser-errors\.[0-9a-f]{8}\.js"/);
    assert.match(first, /nonce="n1"/);
    assert.match(first, /data-text="off"/);
  }
});

test("the page policy allows the collector on our origin only", async () => {
  for (const [publicUrl, allowed] of [
    ["https://staging.botpasses.com", true],
    ["https://vault.example.com", false],
  ] as const) {
    const server = await bootConsoleServer({ deployPlane: "staging", publicUrl });
    try {
      const res = await getAsHost(server.base, "/sign-in", new URL(publicUrl).host);
      assert.equal(res.status, 200);
      const csp = res.headers["content-security-policy"] ?? "";
      assert.match(csp, /connect-src 'self'/);
      assert.equal(csp.includes(`connect-src 'self' ${COLLECTOR_ORIGIN};`), allowed, csp);
    } finally {
      await server.close();
    }
  }
});

/** `fetch` tidies the target, so send the request line as a scanner would. */
function rawStatus(base: string, target: string): Promise<string> {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    let reply = "";
    const socket = connect(Number(port), hostname, () => {
      socket.write(`GET ${target} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nConnection: close\r\n\r\n`);
    });
    socket.on("data", (chunk: Buffer) => (reply += chunk.toString("utf8")));
    socket.on("end", () => resolve(reply.split("\r\n")[0] ?? ""));
    socket.on("error", reject);
  });
}

test("a request target that doesn't parse is a 400, not a server error", async () => {
  const server = await bootConsoleServer();
  try {
    let status = "";
    const logs = await quietly(async () => {
      status = await rawStatus(server.base, "//[TEST]-x");
    });
    assert.match(status, /^HTTP\/1\.1 400 /);
    assert.ok(!logs.includes('"event":"exception"'), logs);
  } finally {
    await server.close();
  }
});
