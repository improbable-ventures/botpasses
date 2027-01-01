/**
 * Sends errors from botpasses.com and staging.botpasses.com to our shared error collector.
 *
 * A report holds the error's type, file, line, masked route, request id and release. The
 * message stays here: it can quote what a person typed. Self-hosted installs send nothing: the
 * server needs `ERRORS_KEY`, and the browser script runs only on botpasses.com hosts.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PRODUCTION_ORIGIN, STAGING_ORIGIN } from "../brand.ts";

export const COLLECTOR_ORIGIN = "https://errors.infiniteimprobability.com";
export const COLLECTOR_TIMEOUT_MS = 2_000;

/** `connect-src` additions for pages served from `publicUrl`. Empty on a self-hosted origin. */
export function collectorConnectSrc(publicUrl: string): string[] {
  const origin = URL.canParse(publicUrl) ? new URL(publicUrl).origin : "";
  return origin === PRODUCTION_ORIGIN || origin === STAGING_ORIGIN ? [COLLECTOR_ORIGIN] : [];
}

/**
 * Our copy of agent-fleet's `workers/browser-errors/browser-errors.js`, kept byte for byte so it
 * can be replaced with a newer one. The host check wraps it here.
 */
const SHARED_SCRIPT = readFileSync(new URL("./vendor/browser-errors.js", import.meta.url), "utf8");
export const BROWSER_ERRORS_JS = `if (/(^|\\.)botpasses\\.com$/.test(location.hostname)) {\n${SHARED_SCRIPT}\n}\n`;

/** Every fixed word in our routes. Anything else in a path (ids, tokens, typos) becomes `:id`. */
const ROUTE_WORDS = new Set(
  (
    ".well-known about accept accept-invite api approve approve-by-code assets audit auth authorize backup-codes " +
    "balance callback changelog clients collect confirm connect consent console deny device docs end enroll-totp " +
    "environment events fulfill grants health inbox integrations invite invites items jwks login logout mcp me " +
    "members meta model need-items oauth oauth-authorization-server oauth-protected-resource openid-configuration " +
    "org orgs otp pending plan playlists privacy ready regenerate register request resolve revoke revoke-others role " +
    "rotate runtime security send session sessions sign-in sign-up start terms token tools totp trusted user " +
    "userinfo verify verify-totp"
  ).split(" "),
);

export function routePattern(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare
    .split("/")
    .slice(0, 8)
    .map((part) => (part === "" || ROUTE_WORDS.has(part) ? part : ":id"))
    .join("/");
}

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Where the error was thrown: the first stack frame in our code, else in a dependency. */
export function errorPlace(err: unknown, root = REPO_ROOT): { file?: string; line?: number } {
  if (!(err instanceof Error) || typeof err.stack !== "string") return {};
  // The stack starts with the message, which must not be read as frames.
  const at = err.message ? err.stack.indexOf(err.message) : -1;
  const frames = at < 0 ? err.stack : err.stack.slice(at + err.message.length);
  let dependency: { file: string; line: number } | undefined;
  for (const frame of frames.split("\n")) {
    const match = /^\s+at (?:.*\()?(?:file:\/\/)?(\/[^():]+):(\d+):\d+\)?$/.exec(frame);
    if (!match?.[1]?.startsWith(root)) continue;
    const file = match[1].slice(root.length);
    if (!/^[\w@./-]{1,200}$/.test(file)) continue;
    const place = { file, line: Number(match[2]) };
    if (!file.startsWith("node_modules/")) return place;
    dependency ??= place;
  }
  return dependency ?? {};
}

/**
 * What a log line may say about an error raised while serving a request: its type and place.
 * Never its message, which can quote what a customer sent.
 */
export function errorSummary(err: unknown): { error: string; file?: string; line?: number } {
  const name = err instanceof Error ? err.name : "Error";
  return { error: /^[A-Za-z]{1,40}$/.test(name) ? name : "Error", ...errorPlace(err) };
}

export type CollectorReport = {
  environment: string;
  type: string;
  file?: string;
  line?: number;
  route?: string;
  request_id?: string;
  release: string;
  test?: true;
};

export function buildCollectorReport(
  err: unknown,
  context: { requestId?: string; path?: string },
  plane: { environment: string; release: string },
): CollectorReport {
  const { error: type, ...place } = errorSummary(err);
  const message = err instanceof Error ? err.message : String(err);
  return {
    environment: plane.environment,
    type,
    ...place,
    ...(context.path ? { route: routePattern(context.path) } : {}),
    ...(context.requestId && /^[\w:.-]{1,80}$/.test(context.requestId) ? { request_id: context.requestId } : {}),
    release: plane.release,
    ...(message.includes("[TEST]") ? { test: true as const } : {}),
  };
}

/** Posts one report. Returns why it failed, or undefined. Never throws. */
export async function sendCollectorReport(
  report: CollectorReport,
  key: string,
  fetchFn: typeof fetch,
): Promise<{ status: number } | { reason: string } | undefined> {
  try {
    const res = await fetchFn(`${COLLECTOR_ORIGIN}/server`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout(COLLECTOR_TIMEOUT_MS),
    });
    return res.ok ? undefined : { status: res.status };
  } catch (err) {
    return { reason: err instanceof Error ? err.name : "error" };
  }
}
