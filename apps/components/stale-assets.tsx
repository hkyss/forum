"use client";

import { useEffect } from "react";

/**
 * A build replaces the files that already-open tabs still point at. Every chunk is named after
 * its content, so the address a stale document asks for stops existing the moment the build it
 * came from is gone: the script 404s, the stylesheet 404s, and a reader is left with a page that
 * renders but does not work — text with no layout, buttons that answer nothing.
 *
 * Nobody is going to clear their cache to get out of that, so the forum gets itself out: one
 * reload, which fetches the current document and with it the current addresses. One, and not a
 * loop — if the reload lands in the same state then staleness was not the fault, and repeating
 * it would only take the page away from someone who could otherwise read the error.
 */

const ATTEMPT_KEY = "forum-stale-asset-reload";

// Long enough that a failed reload cannot chain into a second one, short enough that a tab left
// open all day still heals itself at the next build rather than staying broken until closed.
const QUIET_MS = 60_000;

// Every bundler words this differently, and the wording is all there is to go on: the runtime
// throws a plain Error, so the name cannot be relied on to say what kind of failure it was.
// "Failed to load chunk" is Turbopack's — the one this forum actually produces — and it is the
// phrasing in our own dev logs. The rest are webpack's and the browser's own for a module
// import, kept because a bundler is a thing a project changes.
const STALE_ASSET_MESSAGES = [
  "Failed to load chunk",
  "Loading chunk",
  "Loading CSS chunk",
  "Failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "Importing a module script failed"
];

export function isStaleAssetError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === "ChunkLoadError") return true;

  return typeof message === "string" && STALE_ASSET_MESSAGES.some((m) => message.includes(m));
}

/**
 * Reloads when the error is one a current document would not have produced. Returns whether a
 * reload was started, so a caller can tell an error it is handling from one it has to show.
 */
export function reloadOnceForStaleAssets(error: unknown): boolean {
  return isStaleAssetError(error) && reloadOnce();
}

function reloadOnce(): boolean {
  if (typeof window === "undefined") return false;

  // sessionStorage rather than a module variable: the whole point is to survive the reload, and
  // rather than localStorage because the count belongs to this tab and not to the browser.
  // It can throw outright when storage is blocked, and a page that cannot count its attempts is
  // a page that must not start them.
  let last: number;
  try {
    last = Number(window.sessionStorage.getItem(ATTEMPT_KEY) ?? 0);
  } catch {
    return false;
  }

  if (Number.isFinite(last) && Date.now() - last < QUIET_MS) return false;

  try {
    window.sessionStorage.setItem(ATTEMPT_KEY, String(Date.now()));
  } catch {
    return false;
  }

  window.location.reload();
  return true;
}

/**
 * A chunk that fails while React is rendering reaches an error boundary. One that fails anywhere
 * else — a prefetch, a lazy import, the stylesheet in the document head — reaches nothing at
 * all, and that is precisely the case that leaves a page standing and unstyled instead of
 * visibly broken. This listens for those.
 */
export function StaleAssetGuard() {
  useEffect(() => {
    const onRejection = (event: PromiseRejectionEvent) => {
      reloadOnceForStaleAssets(event.reason);
    };

    const onError = (event: ErrorEvent | Event) => {
      // A failed script or stylesheet reports itself through an event on the element, with no
      // Error anywhere: the element and its address are the whole of what is known.
      const target = event.target;
      const source =
        target instanceof HTMLScriptElement
          ? target.src
          : target instanceof HTMLLinkElement
            ? target.href
            : null;

      if (source !== null) {
        if (new URL(source, window.location.href).pathname.startsWith("/_next/static/")) {
          reloadOnce();
        }
        return;
      }

      reloadOnceForStaleAssets((event as ErrorEvent).error);
    };

    // Capture: a load failure on an element does not bubble, so listening on the way down is the
    // only way for the window to hear about it at all.
    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
