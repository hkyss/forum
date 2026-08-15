"use client";

import { useEffect } from "react";
import { isStaleAssetError, reloadOnceForStaleAssets } from "@/components/stale-assets";

/**
 * The last net: this replaces the root layout rather than rendering inside it, so it is what
 * answers when the layout itself is what failed.
 *
 * Two things follow from that, and both are the reason this page looks nothing like the rest of
 * the forum. The catalogue is loaded by the layout, so there is no `t` here and the text can
 * only be English — a reader in Russian gets an English sentence at the one moment the
 * alternative is a blank page. And the stylesheet is imported by the layout too, and a missing
 * stylesheet is one of the faults that lands here, so every rule on this page is inline. System
 * colours rather than our own, for the same reason: they need nothing loaded to be legible, in
 * either theme.
 */
export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const stale = isStaleAssetError(error);

  useEffect(() => {
    reloadOnceForStaleAssets(error);
  }, [error]);

  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem",
          background: "Canvas",
          color: "CanvasText",
          font: "1rem/1.5 system-ui, sans-serif"
        }}
      >
        <main style={{ maxWidth: "28rem", textAlign: "center" }}>
          <h1 style={{ margin: "0 0 0.5rem", fontSize: "1.125rem", fontWeight: 600 }}>
            Something went wrong
          </h1>
          <p style={{ margin: "0 0 1.5rem", opacity: 0.7 }}>
            {stale
              ? "This tab is running an older version of the site. Reloading picks up the current one."
              : "The page could not be displayed. Reloading usually helps."}
          </p>
          <button
            type="button"
            onClick={() => (stale ? window.location.reload() : reset())}
            style={{
              font: "inherit",
              padding: "0.5rem 1rem",
              borderRadius: "0.5rem",
              border: "1px solid",
              borderColor: "CanvasText",
              background: "transparent",
              color: "inherit",
              cursor: "pointer"
            }}
          >
            Reload
          </button>
        </main>
      </body>
    </html>
  );
}
