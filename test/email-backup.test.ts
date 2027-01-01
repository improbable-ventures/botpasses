import assert from "node:assert/strict";
import { test } from "node:test";
import { createResendSender, RESEND_TIMEOUT_MS } from "../src/hosted/email.ts";
import { BACKUP_ALERT_EVERY_MS, sesConfigFrom, signInSender, signSesRequest } from "../src/hosted/email-backup.ts";

const FROM = "Botpasses <noreply@staging.botpasses.com>";
const ENV = {
  RESEND_API_KEY: "re_key",
  VAULT_EMAIL_FROM: FROM,
  BACKUP_SES_REGION: "us-east-2",
  BACKUP_SES_ACCESS_KEY_ID: "AKIDEXAMPLE",
  BACKUP_SES_SECRET_ACCESS_KEY: "canary-ses-secret",
};
const TO = "person@example.com";
const CODE = "48151623";

type Answer = number | Error;

/** `fetch` that answers per host and records what went to each. */
function rig(resend: Answer, ses: Answer = 200, env: NodeJS.ProcessEnv = ENV) {
  const calls: { resend: RequestInit[]; ses: RequestInit[] } = { resend: [], ses: [] };
  const fetchFn: typeof fetch = async (url, init) => {
    const host = new URL(String(url)).host;
    const isResend = host === "api.resend.com";
    if (!isResend) assert.equal(host, "email.us-east-2.amazonaws.com");
    (isResend ? calls.resend : calls.ses).push(init ?? {});
    const answer = isResend ? resend : ses;
    if (answer instanceof Error) throw answer;
    return new Response(null, { status: answer });
  };
  const alerts: Error[] = [];
  const logs: string[] = [];
  const clock = { ms: 0 };
  const usual = createResendSender("re_key", FROM, fetchFn, 50);
  const send = signInSender(env, usual, fetchFn, {
    alert: (err) => alerts.push(err),
    log: (event, fields) => logs.push(JSON.stringify({ event, ...fields })),
    now: () => clock.ms,
  });
  assert.ok(send);
  return { calls, alerts, logs, clock, usual, send: () => send(TO, "Your code", `<p>${CODE}</p>`, CODE) };
}

function netError(code: string, syscall?: string): Error {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code, syscall }) });
}

test("Resend works: Amazon isn't called", async () => {
  const r = rig(200);
  await r.send();
  assert.equal(r.calls.resend.length, 1);
  assert.equal(r.calls.ses.length, 0);
  assert.equal(r.alerts.length, 0);
});

for (const status of [401, 403, 422, 429, 451, 503]) {
  test(`Resend refuses with ${status}: one email through Amazon, same From and content`, async () => {
    const r = rig(status);
    await r.send();
    assert.equal(r.calls.ses.length, 1);
    const body: unknown = JSON.parse(String(r.calls.ses[0]?.body));
    assert.deepEqual(body, {
      FromEmailAddress: FROM,
      Destination: { ToAddresses: [TO] },
      Content: {
        Simple: {
          Subject: { Data: "Your code", Charset: "UTF-8" },
          Body: { Html: { Data: `<p>${CODE}</p>`, Charset: "UTF-8" }, Text: { Data: CODE, Charset: "UTF-8" } },
        },
      },
    });
  });
}

const UNREACHABLE: [string, Error][] = [
  ["DNS", netError("ENOTFOUND", "getaddrinfo")],
  ["refused", netError("ECONNREFUSED", "connect")],
  ["connect timeout", netError("UND_ERR_CONNECT_TIMEOUT")],
  ["every address timed out", new TypeError("fetch failed", { cause: Object.assign(new AggregateError([]), { code: "ETIMEDOUT" }) })],
];
for (const [name, err] of UNREACHABLE) {
  test(`Resend can't be reached (${name}): one email through Amazon`, async () => {
    const r = rig(err);
    await r.send();
    assert.equal(r.calls.ses.length, 1);
  });
}

const UNCLEAR: [string, Answer][] = [
  ["500", 500],
  ["502", 502],
  ["504", 504],
  ["408", 408],
  ["connection reset", netError("ECONNRESET", "read")],
  ["socket closed", netError("UND_ERR_SOCKET")],
  ["read timeout", netError("ETIMEDOUT", "read")],
];
for (const [name, answer] of UNCLEAR) {
  test(`unclear result (${name}): no second email`, async () => {
    const r = rig(answer);
    await assert.rejects(r.send());
    assert.equal(r.calls.ses.length, 0);
    assert.equal(r.alerts.length, 0);
  });
}

test("a timeout after the request went out: no second email", async () => {
  let ses = 0;
  const fetchFn: typeof fetch = (url, init) => {
    if (!String(url).includes("resend")) {
      ses += 1;
      return Promise.resolve(new Response(null, { status: 200 }));
    }
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  };
  const send = signInSender(ENV, createResendSender("re_key", FROM, fetchFn, 20), fetchFn);
  await assert.rejects(send?.(TO, "s", "h") ?? Promise.resolve(), /Resend timeout/);
  assert.equal(ses, 0);
});

test("fetch's own connect timeout fires before ours", () => {
  assert.ok(RESEND_TIMEOUT_MS > 11_000);
});

test("any other kind of email never goes to Amazon", async () => {
  const r = rig(403);
  await assert.rejects(r.usual(TO, "Approval request", "<p>x</p>"), /Resend 403/);
  assert.equal(r.calls.ses.length, 0);
});

test("Amazon refuses too: the error reaches the caller and nothing is retried", async () => {
  const r = rig(403, 400);
  await assert.rejects(r.send(), /Amazon SES 400/);
  assert.equal(r.calls.ses.length, 1);
  assert.equal(r.alerts.length, 1);
});

test("an address both refuse raises no alert", async () => {
  const r = rig(422, 400);
  await assert.rejects(r.send(), /Amazon SES 400/);
  assert.equal(r.alerts.length, 0);
});

test("alerts on the first use, then at most once an hour, with no address, code or key", async () => {
  const r = rig(403);
  await r.send();
  await r.send();
  assert.equal(r.alerts.length, 1);
  r.clock.ms = BACKUP_ALERT_EVERY_MS - 1;
  await r.send();
  assert.equal(r.alerts.length, 1);
  r.clock.ms = BACKUP_ALERT_EVERY_MS;
  await r.send();
  assert.equal(r.alerts.length, 2);
  assert.equal(r.alerts[0]?.name, "EmailBackupUsed");
  assert.deepEqual(JSON.parse(r.logs[0] ?? ""), { event: "email_backup_used", reason: "Resend 403", delivered: true });
  const said = r.logs.join() + r.alerts.map((a) => `${a.message}${a.stack}`).join();
  for (const secret of [TO, CODE, ENV.BACKUP_SES_SECRET_ACCESS_KEY]) assert.ok(!said.includes(secret));
});

test("BACKUP_SES_FORCE=1 sends codes straight to Amazon", async () => {
  const r = rig(200, 200, { ...ENV, BACKUP_SES_FORCE: "1" });
  await r.send();
  assert.equal(r.calls.resend.length, 0);
  assert.equal(r.calls.ses.length, 1);
  assert.equal(r.logs.length, 0);
  assert.equal(r.alerts.length, 0);
});

test("BACKUP_SES_FORCE=1: a send Amazon fails is logged and alerts once an hour, with no address, code or key", async () => {
  const r = rig(200, 403, { ...ENV, BACKUP_SES_FORCE: "1" });
  await assert.rejects(r.send(), /Amazon SES 403/);
  await assert.rejects(r.send(), /Amazon SES 403/);
  assert.equal(r.calls.resend.length, 0);
  assert.deepEqual(r.logs.map((l): unknown => JSON.parse(l)), [
    { event: "email_backup_failed", reason: "Amazon SES 403" },
    { event: "email_backup_failed", reason: "Amazon SES 403" },
  ]);
  assert.equal(r.alerts.length, 1);
  assert.equal(r.alerts[0]?.name, "EmailBackupFailed");
  r.clock.ms = BACKUP_ALERT_EVERY_MS;
  await assert.rejects(r.send());
  assert.equal(r.alerts.length, 2);
  const said = r.logs.join() + r.alerts.map((a) => `${a.message}${a.stack}`).join();
  for (const secret of [TO, CODE, ENV.BACKUP_SES_SECRET_ACCESS_KEY]) assert.ok(!said.includes(secret));
});

const SES_DOWN: [string, Error, string][] = [
  ["DNS", netError("ENOTFOUND", "getaddrinfo"), "ENOTFOUND"],
  ["timeout", new DOMException("timed out", "TimeoutError"), "TimeoutError"],
  ["a message that quotes the address", new TypeError(`bad value ${TO}`), "TypeError"],
];
for (const [name, err, code] of SES_DOWN) {
  test(`BACKUP_SES_FORCE=1: Amazon can't be reached (${name}): the log and alert hold only the code`, async () => {
    const r = rig(200, err, { ...ENV, BACKUP_SES_FORCE: "1" });
    await assert.rejects(r.send());
    assert.deepEqual(JSON.parse(r.logs[0] ?? ""), { event: "email_backup_failed", reason: `Amazon SES failed: ${code}` });
    assert.equal(r.alerts[0]?.message, `Amazon SES failed: ${code}`);
  });
}

test("no BACKUP_SES_* keeps the usual sender; a half-set config warns and does the same", () => {
  const usual = createResendSender("re_key", FROM);
  assert.equal(signInSender({ RESEND_API_KEY: "re_key" }, usual), usual);
  const events: string[] = [];
  assert.equal(sesConfigFrom({ BACKUP_SES_REGION: "us-east-2" }, (event) => events.push(event)), undefined);
  assert.deepEqual(events, ["email_backup_config_incomplete"]);
});

test("the SES signature matches AWS's own signer", () => {
  const headers = signSesRequest(
    { region: "us-east-2", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "canary-ses-secret" },
    new URL("https://email.us-east-2.amazonaws.com/v2/email/outbound-emails"),
    '{"a":1}',
    new Date("2027-01-01T12:34:56.789Z"),
  );
  assert.equal(headers["x-amz-date"], "20270101T123456Z");
  // Expected value produced by @smithy/signature-v4 for the same input.
  assert.equal(
    headers.authorization,
    "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20270101/us-east-2/ses/aws4_request, " +
      "SignedHeaders=content-type;host;x-amz-date, Signature=8cf7e7de9ceaab614201e487a6e02637dce24a6d1d3ce1f4fe6b174fbce17f7e",
  );
});
