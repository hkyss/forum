import { useTranslations } from "next-intl";
import { PostListSkeleton } from "@/components/forum/skeletons";
import { Skeleton, SkeletonScreen } from "@/components/ui/skeleton";

export default function Loading() {
  const t = useTranslations("common");

  return (
    <SkeletonScreen label={t("loading")}>
      <div className="space-y-6">
        <div className="border-b border-border pb-5">
          <Skeleton className="h-3 w-40" />
          {/* Two bars for the title: a topic is a sentence someone wrote, and it wraps. */}
          <Skeleton className="mt-3 h-7 w-full max-w-xl" />
          <Skeleton className="mt-2 h-7 w-2/5 max-w-xs" />
        </div>

        <PostListSkeleton />
      </div>
    </SkeletonScreen>
  );
}
