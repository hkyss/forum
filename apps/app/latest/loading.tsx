import { useTranslations } from "next-intl";
import {
  FilterNavSkeleton,
  PageHeadingSkeleton,
  TopicListSkeleton
} from "@/components/forum/skeletons";
import { SkeletonScreen } from "@/components/ui/skeleton";

export default function Loading() {
  const t = useTranslations("common");

  return (
    <SkeletonScreen label={t("loading")}>
      <div className="space-y-6">
        <PageHeadingSkeleton />
        <FilterNavSkeleton items={4} />
        <TopicListSkeleton />
      </div>
    </SkeletonScreen>
  );
}
