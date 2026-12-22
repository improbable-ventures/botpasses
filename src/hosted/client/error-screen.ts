/// <reference lib="dom" />
/**
 * Error screen for the script-drawn pages (console, collect, sign-in). Its own bundle, loaded in
 * `<head>` before the page's script, so it still runs when that script crashes or never arrives.
 *
 * Until the page says it has started (`markStarted`, `data-started` on `<html>`) a failure of one
 * of our scripts replaces the page. After that a bar is added instead, so nothing typed is lost.
 * Errors from browser extensions are ignored. The error's text is never shown, stored or sent:
 * people type credentials into these pages.
 */

const OWN_SCRIPTS = `${location.origin}/assets/`;

function fromOurScripts(filename: string, error: unknown): boolean {
  if (filename.startsWith(OWN_SCRIPTS)) return true;
  return error instanceof Error && (error.stack ?? "").includes(OWN_SCRIPTS);
}

function reloadAndHome(): HTMLElement {
  const row = document.createElement("p");
  row.className = "toolbar";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.className = "btn-primary";
  reload.textContent = "Reload";
  reload.addEventListener("click", () => location.reload());
  const home = document.createElement("a");
  home.className = "btn btn-ghost";
  home.href = "/";
  home.textContent = "Home";
  row.append(reload, home);
  return row;
}

function showScreen(): void {
  if (document.querySelector("[data-testid=error-screen]")) return;
  const screen = document.createElement("main");
  screen.className = "card error-screen";
  screen.setAttribute("role", "alert");
  screen.dataset.testid = "error-screen";
  const title = document.createElement("h1");
  title.textContent = "This page didn't load";
  const body = document.createElement("p");
  body.textContent = "Something went wrong on our side. Reload to try again.";
  screen.append(title, body, reloadAndHome());
  document.body.replaceChildren(screen);
}

function showBar(): void {
  document.querySelector("[data-testid=error-bar]")?.remove();
  const bar = document.createElement("div");
  bar.className = "error-bar";
  bar.setAttribute("role", "alert");
  bar.dataset.testid = "error-bar";
  const text = document.createElement("span");
  text.textContent = "Part of this page stopped working. Copy anything you need, then reload.";
  bar.append(text, reloadAndHome());
  // An open modal dialog makes the rest of the page inert, so the bar goes inside it.
  (document.querySelector("dialog[open]") ?? document.body).prepend(bar);
}

function onFailure(): void {
  if (document.documentElement.dataset.started) showBar();
  else showScreen();
}

// Capture phase: a script that fails to load fires `error` on its element, which does not bubble.
window.addEventListener(
  "error",
  (e: Event) => {
    if (e instanceof ErrorEvent) {
      if (fromOurScripts(e.filename, e.error)) onFailure();
    } else if (e.target instanceof HTMLScriptElement && e.target.src.startsWith(OWN_SCRIPTS)) onFailure();
  },
  true,
);
window.addEventListener("unhandledrejection", (e) => {
  if (fromOurScripts("", e.reason)) onFailure();
});
