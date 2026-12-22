import { authDocument, escapeHtml } from "./auth-shell.ts";

/** What a person sees when a page cannot be served. `message` is an HttpError's client-safe text. */
export function errorPageHtml(status: number, message: string, requestId?: string): string {
  const actions = `<p class="auth-actions"><a class="btn btn-primary" href="">Reload</a> <a class="btn btn-ghost" href="/">Home</a></p>`;
  if (status === 404) {
    return authDocument({
      title: "Page not found",
      testid: "error-page",
      script: "",
      body: `<p>We couldn't find this page. Check the URL.</p>
    ${actions}`,
    });
  }
  const detail = requestId
    ? `<p>Something went wrong on our side. Reload to try again.</p>
    <p>If it keeps failing, email <a href="mailto:support@botpasses.com">support@botpasses.com</a> with this request ID: <code>${escapeHtml(requestId)}</code></p>`
    : `<p>${escapeHtml(message)}</p>`;
  return authDocument({
    title: "This page didn't load",
    testid: "error-page",
    script: "",
    body: `${detail}
    ${actions}`,
  });
}
