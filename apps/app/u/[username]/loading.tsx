import { useTranslations } from "next-intl";
import { SectionHeadingSkeleton } from "@/components/forum/skeletons";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonScreen } from "@/components/ui/skeleton";

export default function Loading() {
  const t = useTranslations("common");

  return (
    <SkeletonScreen label={t("loading")}>
      <div className="space-y-4">
        <Card className="p-5">
          <div className="flex flex-wrap items-start gap-4">
            <Skeleton className="size-24 shrink-0 rounded-full" />

            <div className="min-w-0 flex-1">
              <Skeleton className="h-6 w-48 max-w-full" />
              <Skeleton className="mt-2 h-4 w-32" />
              <Skeleton className="mt-4 h-3 w-56 max-w-full" />
            </div>
          </div>

          {/* The four figures under the rule: they are a fixed set, so the outline can be
              exact rather than suggestive. */}
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index}>
                <Skeleton className="h-3 w-20" />
                <Skeleton className="mt-2 h-6 w-12" />
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <SectionHeadingSkeleton />
          <div className="space-y-4 pt-2">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index}>
                <Skeleton className="h-4 w-3/5 max-w-md" />
                <Skeleton className="mt-2 h-3 w-36" />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </SkeletonScreen>
  );
}
