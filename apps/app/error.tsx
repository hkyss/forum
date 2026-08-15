"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { isStaleAssetError, reloadOnceForStaleAssets } from "@/components/stale-assets";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";

/**
 * What a reader sees when a page throws. It renders inside the root layout, so the header, the
 * footer and the catalogue are all still there: a fault in one topic does not have to look like
 * the forum going down.
 *
 * A stale asset is answered by reloading rather than by this page — see StaleAssetGuard. What is
 * left here is the second attempt, the one that failed the same way, where the honest thing is
 * to stop and say so.
 */
export default function Error({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  const stale = isStaleAssetError(error);

  useEffect(() => {
    reloadOnceForStaleAssets(error);
  }, [error]);

  return (
    <EmptyState
      icon={<TriangleAlert className="size-10" />}
      title={t("title")}
      description={stale ? t("staleBody") : t("body")}
      action={
        // `reset` re-renders the segment from the same code the tab already has, which is the
        // right move for a fault in a render and no move at all for code that is missing.
        stale ? (
          <Button onClick={() => window.location.reload()}>{t("reload")}</Button>
        ) : (
          <Button onClick={reset}>{t("retry")}</Button>
        )
      }
    />
  );
}
