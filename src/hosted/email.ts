export type EmailSender = (to: string, subject: string, html: string, text?: string) => Promise<void>;

/**
 * Resend normally answers in under a second; a hung socket must not hold an OTP request open.
 * Longer than fetch's own connect timeout (10 s, up to 11 in practice), so a host that never
 * accepts the connection reports that instead of this timeout.
 */
export const RESEND_TIMEOUT_MS = 12_000;

/** Resend refused the email or was never reached, so sending it another way can't make two. */
export class EmailNotSentError extends Error {
  override name = "EmailNotSentError";
  readonly status: number | undefined;
  constructor(message: string, opts: { status?: number; cause?: unknown } = {}) {
    super(message, { cause: opts.cause });
    this.status = opts.status;
  }
}

/** Anything else (a reset, a 500, a gateway error) may come after Resend took the email. */
function refused(status: number): boolean {
  return status === 503 || (status >= 400 && status < 500 && status !== 408 && status !== 409);
}

const NO_CONNECTION = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** The error code when fetch failed before a connection existed, so no request went out. */
function noConnectionCode(err: unknown): string | undefined {
  const cause = err instanceof Error ? err.cause : undefined;
  if (!(cause instanceof Error)) return undefined;
  const { code, syscall } = cause as NodeJS.ErrnoException;
  if (code && (NO_CONNECTION.has(code) || syscall === "connect")) return code;
  // Several addresses tried, none connected.
  return cause instanceof AggregateError && code === "ETIMEDOUT" ? code : undefined;
}

export function createResendSender(
  apiKey: string,
  from: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = RESEND_TIMEOUT_MS,
): EmailSender {
  return async (to, subject, html, text) => {
    if (!from.trim()) {
      throw new Error("VAULT_EMAIL_FROM is required");
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          html,
          ...(text ? { text } : {}),
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) throw new Error(`Resend timeout after ${timeoutMs} ms`, { cause: err });
      const code = noConnectionCode(err);
      if (code) throw new EmailNotSentError(`Resend unreachable: ${code}`, { cause: err });
      throw err;
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      if (refused(res.status)) throw new EmailNotSentError(`Resend ${res.status}`, { status: res.status });
      throw new Error(`Resend ${res.status}`);
    }
  };
}

function escapeEmailHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Team invite (task 3.7). Every interpolation is escaped: org names and inviter emails are user
 * input. The link carries the one-time token and expires after seven days.
 */
export function inviteEmail(input: {
  orgName: string;
  inviterEmail: string;
  role: string;
  acceptUrl: string;
}): { subject: string; html: string; text: string } {
  const org = escapeEmailHtml(input.orgName);
  const inviter = escapeEmailHtml(input.inviterEmail);
  const role = escapeEmailHtml(input.role);
  const url = escapeEmailHtml(input.acceptUrl);
  return {
    subject: `You are invited to ${input.orgName} on Botpasses`,
    html:
      `<p>${inviter} invited you to join <strong>${org}</strong> on Botpasses as ${role}.</p>` +
      `<p><a href="${url}">Accept the invite</a></p>` +
      `<p>The link works for seven days. Sign in with this email address first if you are not signed in.</p>`,
    text:
      `${input.inviterEmail} invited you to join ${input.orgName} on Botpasses as ${input.role}.\n` +
      `Accept: ${input.acceptUrl}\n` +
      `The link works for seven days. Sign in with this email address first if you are not signed in.\n`,
  };
}
