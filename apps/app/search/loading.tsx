import { useTranslations } from "next-intl";
import { PageHeadingSkeleton } from "@/components/forum/skeletons";
import { Skeleton, SkeletonScreen } from "@/components/ui/skeleton";

/**
 * The field keeps its full height in the outline: a reader who came here to type has to see
 * where they will be typing, and it must not move under the cursor when the results arrive.
 */
export default function Loading() {
  const t = useTranslations("common");

  return (
    <SkeletonScreen label={t("loading")}>
      <div className="space-y-6">
        <PageHeadingSkeleton />

        <Skeleton className="h-10 w-full rounded-md" />

        <div className="space-y-7">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index}>
              <Skeleton className="h-4 w-2/3 max-w-md" />
              <Skeleton className="mt-2.5 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-4/5" />
              <Skeleton className="mt-3 h-3 w-44" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonScreen>
  );
}
