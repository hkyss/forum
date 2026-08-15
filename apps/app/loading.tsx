import { useTranslations } from "next-intl";
import { PageSkeleton } from "@/components/forum/skeletons";
import { SkeletonScreen } from "@/components/ui/skeleton";

/**
 * What stands in the main column while a page is being built, for every route that has not
 * put a closer outline of itself next door. Header, footer and navigation are already on
 * screen and do not blink: only what is being fetched is replaced.
 *
 * Deliberately the vaguest of the skeletons — this one covers forms, tables and settings
 * screens alike, and a shape invented for a list would be a lie on most of them.
 */
export default function Loading() {
  const t = useTranslations("common");

  return (
    <SkeletonScreen label={t("loading")}>
      <PageSkeleton />
    </SkeletonScreen>
  );
}
