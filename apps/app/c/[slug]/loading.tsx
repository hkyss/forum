import { useTranslations } from "next-intl";
import { FilterNavSkeleton, TopicListSkeleton } from "@/components/forum/skeletons";
import { Skeleton, SkeletonScreen } from "@/components/ui/skeleton";

/**
 * Drawn as a list even though the category may turn out to be a gallery: which of the two it
 * is, is stored with the category, and until the query comes back the engine does not know.
 * The list is the commoner case, and the narrower one — a gallery settling in where a list
 * was outlined pushes the page down, never the other way about.
 */
export default function Loading() {
  const t = useTranslations("common");

  return (
    <SkeletonScreen label={t("loading")}>
      <div className="space-y-8">
        <div className="border-b border-border pb-5">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="mt-3 h-7 w-56 max-w-full" />
          <Skeleton className="mt-3 h-4 w-96 max-w-full" />
        </div>

        <FilterNavSkeleton />

        <TopicListSkeleton />
      </div>
    </SkeletonScreen>
  );
}
