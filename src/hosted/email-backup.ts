/**
 * Backup for sign-in codes: when Resend refuses one or can't be reached, send it once through
 * Amazon SES from the same address. Approval and invite emails never come through here.
 * How to switch by hand: docs/ops/botpasses-cutover.md.
 */
import { createHash, createHmac } from "node:crypto";
import { EmailNotSentError, type EmailSender } from "./email.ts";
import { captureException, logVaultEvent } from "./observe.ts";

export const SES_TIMEOUT_MS = 10_000;
export const BACKUP_ALERT_EVERY_MS = 60 * 60_000;

export type SesConfig = { region: string; accessKeyId: string; secretAccessKey: string };

/** `undefined` when unset. A half-set config logs a warning and counts as unset. */
export function sesConfigFrom(env: NodeJS.ProcessEnv, log: typeof logVaultEvent = logVaultEvent): SesConfig | undefined {
  const region = env.BACKUP_SES_REGION?.trim() ?? "";
  const accessKeyId = env.BACKUP_SES_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = env.BACKUP_SES_SECRET_ACCESS_KEY?.trim() ?? "";
  if (region && accessKeyId && secretAccessKey) return { region, accessKeyId, secretAccessKey };
  if (region || accessKeyId || secretAccessKey) log("email_backup_config_incomplete", {});
  return undefined;
}

const sha256 = (data: string): string => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string): Buffer => createHmac("sha256", key).update(data).digest();

/** AWS Signature Version 4 for a JSON POST with no query string. */
export function signSesRequest(cfg: SesConfig, url: URL, body: string, now: Date): Record<string, string> {
  const amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${cfg.region}/ses/aws4_request`;
  const signedHeaders = "content-type;host;x-amz-date";
  const canonical = [
    "POST",
    url.pathname,
    "",
    "content-type:application/json",
    `host:${url.host}`,
    `x-amz-date:${amzDate}`,
    "",
    signedHeaders,
    sha256(body),
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = [cfg.region, "ses", "aws4_request"].reduce(hmac, hmac(`AWS4${cfg.secretAccessKey}`, day));
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return {
    "content-type": "application/json",
    "x-amz-date": amzDate,
    authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/** The network code or error type. fetch's own message can quote a header, so it is left out. */
function failureCode(err: unknown): string {
  if (!(err instanceof Error)) return "unknown";
  const code = err.cause instanceof Error ? (err.cause as NodeJS.ErrnoException).code : undefined;
  return code ?? err.name;
}

export function createSesSender(
  cfg: SesConfig,
  from: string,
  fetchFn: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): EmailSender {
  const url = new URL(`https://email.${cfg.region}.amazonaws.com/v2/email/outbound-emails`);
  return async (to, subject, html, text) => {
    if (!from.trim()) throw new Error("VAULT_EMAIL_FROM is required");
    const part = (Data: string): { Data: string; Charset: string } => ({ Data, Charset: "UTF-8" });
    const body = JSON.stringify({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: { Subject: part(subject), Body: { Html: part(html), ...(text ? { Text: part(text) } : {}) } },
      },
    });
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: "POST",
        headers: signSesRequest(cfg, url, body, now()),
        body,
        signal: AbortSignal.timeout(SES_TIMEOUT_MS),
      });
    } catch (err) {
      throw new Error(`Amazon SES failed: ${failureCode(err)}`, { cause: err });
    }
    if (!res.ok) throw new Error(`Amazon SES ${res.status}`);
  };
}

/** The alert ticket shows this name. The message holds only Resend's status or a network code. */
export class EmailBackupUsed extends Error {
  override name = "EmailBackupUsed";
}

/** With `BACKUP_SES_FORCE=1`, Amazon failed and nothing else was tried. Holds its status or a network code. */
export class EmailBackupFailed extends Error {
  override name = "EmailBackupFailed";
}

export type BackupHooks = {
  alert?: (err: Error) => void;
  log?: typeof logVaultEvent;
  now?: () => number;
};

/** Raises the first alert, then at most one an hour. */
function hourlyAlert(hooks: BackupHooks): (err: Error) => void {
  const alert = hooks.alert ?? ((err: Error): void => void captureException(err));
  const now = hooks.now ?? Date.now;
  let alertedAt: number | undefined;
  return (err) => {
    if (alertedAt !== undefined && now() - alertedAt < BACKUP_ALERT_EVERY_MS) return;
    alertedAt = now();
    alert(err);
  };
}

/** Logs and alerts when `ses` fails, then passes the error on. */
function withFailureAlert(ses: EmailSender, hooks: BackupHooks): EmailSender {
  const alert = hourlyAlert(hooks);
  const log = hooks.log ?? logVaultEvent;
  return async (to, subject, html, text) => {
    try {
      await ses(to, subject, html, text);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "unknown";
      log("email_backup_failed", { reason });
      alert(new EmailBackupFailed(reason));
      throw err;
    }
  };
}

/** Tries `backup` once, and only when `primary` says the email was certainly not sent. */
export function withEmailBackup(primary: EmailSender, backup: EmailSender, hooks: BackupHooks = {}): EmailSender {
  const alert = hourlyAlert(hooks);
  const log = hooks.log ?? logVaultEvent;
  return async (to, subject, html, text) => {
    try {
      await primary(to, subject, html, text);
    } catch (err) {
      if (!(err instanceof EmailNotSentError)) throw err;
      let delivered = false;
      try {
        await backup(to, subject, html, text);
        delivered = true;
      } finally {
        log("email_backup_used", { reason: err.message, delivered });
        // A 422 that Amazon refuses too is a bad address, not an outage.
        const badAddress = !delivered && err.status === 422;
        if (!badAddress) alert(new EmailBackupUsed(err.message));
      }
    }
  };
}

/**
 * The sender for sign-in codes. Without `BACKUP_SES_*` it is the plane's usual sender;
 * `BACKUP_SES_FORCE=1` skips Resend.
 */
export function signInSender(
  env: NodeJS.ProcessEnv,
  usual: EmailSender | undefined,
  fetchFn: typeof fetch = fetch,
  hooks: BackupHooks = {},
): EmailSender | undefined {
  const cfg = sesConfigFrom(env, hooks.log);
  if (!cfg) return usual;
  const ses = createSesSender(cfg, env.VAULT_EMAIL_FROM ?? "", fetchFn);
  if (env.BACKUP_SES_FORCE === "1") return withFailureAlert(ses, hooks);
  return env.RESEND_API_KEY && usual ? withEmailBackup(usual, ses, hooks) : usual;
}
