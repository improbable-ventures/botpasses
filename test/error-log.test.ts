/** BOTP-67: a request's error is logged by type and place; its message can quote a customer. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Writable } from "node:stream";
import { test, type TestContext } from "node:test";
import { importJWK, SignJWT } from "jose";
import { buildHostedDevEnv } from "../scripts/hosted-dev.ts";
import { ORG_CLAIM, principalFromAccessJwt } from "../src/hosted/access-jwt.ts";
import { installProcessGuards, parseOidcPrivateJwk } from "../src/hosted/boot.ts";
import type { HostedKernel } from "../src/hosted/kernel.ts";
import { logLedgerPersistFailure } from "../src/hosted/oauth-clients.ts";
import { sendSiteFile } from "../src/hosted/static-site.ts";
import { cleanup, tempHome, testOidcPrivateJwk } from "./helpers.ts";
import { bootConsoleServer } from "./helpers/console-boot.ts";

const CANARY = "customer typed hunter2-canary";
const HERE = "test/error-log.test.ts";

function captureLogs(t: TestContext): string[] {
  const lines: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  return lines;
}

/** The one line logged for `event`. Fails if any line at all holds the canary. */
function logged(lines: string[], event: string): Record<string, unknown> {
  assert.ok(!lines.some((l) => l.includes("hunter2")), lines.join("\n"));
  const found = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === event);
  assert.equal(found.length, 1, `${event}: ${lines.join("\n")}`);
  return found[0] ?? {};
}

function assertPlace(line: Record<string, unknown>, type: string): void {
  assert.equal(line.error, type);
  assert.equal(line.file, HERE);
  assert.ok(typeof line.line === "number" && line.line > 0);
  assert.ok(!("message" in line));
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(done(), "timed out");
}

test("a request's error is logged with its type, file, line and request id", async (t) => {
  const server = await bootConsoleServer();
  const lines = captureLogs(t);
  t.mock.method(server.kernel, "getNeed", async () => {
    throw new RangeError(CANARY);
  });
  try {
    const res = await fetch(`${server.base}/collect/need_1`);
    assert.equal(res.status, 500);
    for (const event of ["request_error", "exception"]) {
      const line = logged(lines, event);
      assertPlace(line, "RangeError");
      assert.equal(line.request_id, res.headers.get("x-request-id"));
    }
    assert.equal(logged(lines, "request_error").path, "/collect/need_1");
  } finally {
    await server.close();
  }
});

test("an OAuth error that escapes oidc-provider's handler is logged the same way", async (t) => {
  const server = await bootConsoleServer({ oauth: true });
  const lines = captureLogs(t);
  t.mock.method(server.kernel.store, "upsertOidcPayload", async () => {
    throw new RangeError(CANARY);
  });
  try {
    const res = await fetch(`${server.base}/device`);
    assert.equal(res.status, 500);
    assert.ok(!(await res.text()).includes("hunter2"));
    // Koa drops the response headers on an error, so the ID is matched to the `request` line.
    await until(() => lines.some((l) => l.includes('"event":"request"')));
    const request = logged(lines, "request");
    for (const event of ["request_error", "exception"]) {
      const line = logged(lines, event);
      assertPlace(line, "RangeError");
      assert.ok(request.request_id);
      assert.equal(line.request_id, request.request_id);
    }
    assert.equal(logged(lines, "request_error").path, "/device");
  } finally {
    await server.close();
  }
});

test("an error after the status line went out is logged the same way", async (t) => {
  const server = await bootConsoleServer();
  const lines = captureLogs(t);
  t.mock.method(
    ServerResponse.prototype,
    "end",
    () => {
      throw new RangeError(CANARY);
    },
    { times: 1 },
  );
  try {
    await assert.rejects(fetch(`${server.base}/health`));
    await until(() => lines.some((l) => l.includes("request_error_after_headers")));
    const line = logged(lines, "request_error_after_headers");
    assertPlace(line, "RangeError");
    assert.equal(line.path, "/health");
    assert.ok(line.request_id);
  } finally {
    await server.close();
  }
});

test("failed ledger and last-seen writes leave the message out", async (t) => {
  const lines = captureLogs(t);
  logLedgerPersistFailure("access_token", new RangeError(CANARY));
  const ledger = logged(lines, "ledger_persist_failed");
  assertPlace(ledger, "RangeError");
  assert.equal(ledger.kind, "access_token");

  const jwk = parseOidcPrivateJwk(testOidcPrivateJwk());
  assert.ok(jwk);
  const issuer = "https://botpasses.test";
  const token = await new SignJWT({ client_id: "dcr_1", [ORG_CLAIM]: "org_1", jti: "jti_1" })
    .setProtectedHeader({ alg: "RS256", kid: jwk.n.slice(0, 8) })
    .setIssuer(issuer)
    .setAudience(`${issuer}/mcp`)
    .setSubject("usr_1")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(await importJWK(jwk, "RS256"));
  const store = {
    getAccessEventByJti: async () => undefined,
    getMember: async () => ({}),
    findClientByOrgAndOauthId: async () => ({ id: "cli_1", orgId: "org_1", environment: "staging" }),
    touchClientLastSeen: async () => {
      throw new RangeError(CANARY);
    },
  };
  await principalFromAccessJwt({ store } as unknown as HostedKernel, token, jwk, issuer);
  await until(() => lines.some((l) => l.includes("client_last_seen_failed")));
  assertPlace(logged(lines, "client_last_seen_failed"), "RangeError");
});

test("a site file that can't be read logs the system error name, not its path", async (t) => {
  const lines = captureLogs(t);
  const res = Object.assign(new Writable({ write: (_c, _e, cb) => cb() }), { writeHead: () => undefined });
  res.on("error", () => undefined);
  sendSiteFile(res as unknown as ServerResponse, join("/nonexistent", CANARY, "x.html"));
  await until(() => lines.length > 0);
  const line = logged(lines, "static_stream_failed");
  assert.equal(line.errno, "ENOENT");
  assert.equal(line.error, "Error");
});

test("process guards leave the message out", (t) => {
  const lines = captureLogs(t);
  const handlers = new Map<string, (arg: unknown) => void>();
  const proc = {
    on: (event: string, handler: (arg: unknown) => void) => {
      handlers.set(event, handler);
      return proc;
    },
    exit: () => undefined as never,
  } as unknown as Pick<NodeJS.Process, "on" | "exit">;
  installProcessGuards(proc);
  handlers.get("unhandledRejection")?.(new RangeError(CANARY));
  handlers.get("uncaughtException")?.(new TypeError(CANARY));
  assertPlace(logged(lines, "unhandled_rejection"), "RangeError");
  assertPlace(logged(lines, "uncaught_exception"), "TypeError");
});

test("a failed boot still logs its message", async () => {
  const home = tempHome();
  const taken = createServer();
  await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
  const { port } = taken.address() as AddressInfo;
  try {
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "src/hosted/main.ts"],
      { env: { PATH: process.env.PATH, ...buildHostedDevEnv({ cwd: home, port: String(port) }) } },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    assert.equal(code, 1, stderr);
    assert.match(stderr, /"event":"hosted_boot_failed","message":"listen EADDRINUSE[^"]*"/);
  } finally {
    taken.close();
    cleanup(home);
  }
});
