import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import { BROWSER_ERRORS_JS } from "../src/hosted/error-collector.ts";

const CANARY = "sk-canary-7f3a9b2c";

type Thrown = { name: unknown; message: string; stack: string };
type Place = { filename: string; lineno: number; colno: number };
type PageError = Partial<Place> & { target?: unknown; message: string; error: Thrown };

/** Runs the served script on a page at `host`; `fail` raises an error there and `sent` holds what left it. */
function page(host: string): { sent: string[]; fail: (message: string, script: string) => void; raise: (error: Thrown, place?: Place) => void } {
  const sent: string[] = [];
  const listeners = new Map<string, (event: PageError) => void>();
  const attributes: Record<string, string> = { "data-product": "botpasses", "data-text": "off" };
  const globals = {
    URL,
    console: { error: () => undefined },
    location: { hostname: host, href: `https://${host}/console`, pathname: "/console" },
    document: { currentScript: { getAttribute: (name: string) => attributes[name] ?? null } },
    navigator: { sendBeacon: (_to: string, body: string) => sent.push(body) > 0 },
    addEventListener: (type: string, listener: (event: PageError) => void) => void listeners.set(type, listener),
    window: {},
  };
  runInContext(BROWSER_ERRORS_JS, createContext(globals));
  const raise = (error: Thrown, place?: Place) => listeners.get("error")?.({ message: error.message, error, ...place });
  return {
    sent,
    raise,
    fail: (message, script) =>
      raise({ name: "TypeError", message, stack: `TypeError: ${message}\n    at run (${script}:12:34)` }),
  };
}

test("a browser error on our pages is sent without its message", () => {
  const { sent, fail } = page("staging.botpasses.com");
  fail(`bad value ${CANARY}`, "https://staging.botpasses.com/assets/console.js");
  assert.equal(sent.length, 1);
  assert.ok(!sent[0]?.includes(CANARY), sent[0]);
  const report: unknown = JSON.parse(sent[0] ?? "");
  assert.deepEqual(report, {
    product: "botpasses",
    release: null,
    test: false,
    crash: false,
    text: "off",
    type: "TypeError",
    file: "/assets/console.js",
    line: 12,
    col: 34,
    path: "/console",
  });
});

test("no word of a changed message or an odd error name is sent (BOTP-59)", () => {
  const ours = "https://botpasses.com/assets/console.js:12:34";
  const changed = page("botpasses.com");
  // The message was replaced after the error was made, so the stack still starts with the old one.
  changed.raise({
    name: "TypeError",
    message: "replaced",
    stack: `TypeError: first line\nhttps://botpasses.com/${CANARY}.js:1:2\n    at run (${ours})`,
  });
  const named = page("botpasses.com");
  named.raise({ name: "JaneSmith", message: "x", stack: `JaneSmith: x\n    at run (${ours})` });
  assert.equal(changed.sent.length, 1);
  assert.ok(!changed.sent[0]?.includes(CANARY), changed.sent[0]);
  assert.equal(named.sent.length, 1);
  assert.ok(!named.sent[0]?.includes("JaneSmith"), named.sent[0]);
  assert.match(named.sent[0] ?? "", /"type":"Error"/);
});

test("an error whose name is an object is sent as text, without what the object holds (BOTP-61)", () => {
  const { sent, raise } = page("botpasses.com");
  raise({
    name: { toString: () => "TypeError", detail: CANARY },
    message: "x",
    stack: "TypeError: x\n    at run (https://botpasses.com/assets/console.js:12:34)",
  });
  assert.equal(sent.length, 1);
  assert.ok(!sent[0]?.includes(CANARY), sent[0]);
  assert.match(sent[0] ?? "", /"type":"TypeError"/);
});

test("an error only in a script from a bare IP address or Cloudflare's beacon is not sent", () => {
  const { sent, fail } = page("botpasses.com");
  fail("injected", "http://203.0.113.9/ad.js");
  fail("beacon", "https://static.cloudflareinsights.com/beacon.min.js");
  assert.deepEqual(sent, []);
});

test("an error only in an in-app browser's own script is not sent, and one that reaches our code is (BOTP-62)", () => {
  const theirs = "TypeError: x\n    at fill (iabjs://autofill.bundle.js:1:20)";
  const { sent, raise } = page("botpasses.com");
  raise({ name: "TypeError", message: "x", stack: theirs });
  assert.deepEqual(sent, []);
  raise({ name: "TypeError", message: "x", stack: `${theirs}\n    at run (https://botpasses.com/assets/console.js:12:34)` });
  assert.equal(sent.length, 1);
  assert.match(sent[0] ?? "", /"file":"\/assets\/console\.js"/);
});

test("a syntax error is sent with its file and line, without its message (BOTP-62)", () => {
  const { sent, raise } = page("botpasses.com");
  const message = `Unexpected identifier '${CANARY}'`;
  raise(
    { name: "SyntaxError", message, stack: `SyntaxError: ${message}` },
    { filename: `https://botpasses.com/assets/console.js?v=${CANARY}`, lineno: 7, colno: 9 },
  );
  assert.equal(sent.length, 1);
  assert.ok(!sent[0]?.includes(CANARY), sent[0]);
  assert.match(sent[0] ?? "", /"type":"SyntaxError","file":"\/assets\/console\.js","line":7,"col":9/);
});

test("an error is sent when our line comes late in a long stack (BOTP-62)", () => {
  const { sent, raise } = page("botpasses.com");
  const theirs = Array<string>(170).fill("    at f (chrome-extension://abc/content-script.js:1:2)").join("\n");
  raise({ name: "TypeError", message: "x", stack: `TypeError: x\n${theirs}` });
  assert.deepEqual(sent, []);
  raise({ name: "TypeError", message: "x", stack: `TypeError: x\n${theirs}\n    at run (https://botpasses.com/assets/console.js:12:34)` });
  assert.equal(sent.length, 1);
});

test("a short text of spaces and colons after a secret doesn't freeze the page (BOTP-62)", () => {
  const { sent, raise } = page("botpasses.com");
  const message = `password={api_key:${`${" ".repeat(13)}:`.repeat(3)}${" ".repeat(9)}<`.repeat(50);
  const start = performance.now();
  raise({ name: "TypeError", message, stack: "" });
  // Agent-fleet 3fa7e91f took 1.5 to 5 seconds here; the version we ship takes about 2 ms.
  assert.ok(performance.now() - start < 1000);
  assert.equal(sent.length, 1);
});

test("the script does nothing on a self-hosted install", () => {
  const { sent, fail } = page("vault.example.com");
  fail("ours", "https://vault.example.com/assets/console.js");
  assert.deepEqual(sent, []);
});
