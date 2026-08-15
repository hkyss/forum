import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FilterNav } from "@/components/forum/filter-nav";
import { PageHeading } from "@/components/forum/page-heading";
import { Pagination } from "@/components/forum/pagination";
import { TopicRow } from "@/components/forum/topic-row";
import { EmptyState } from "@/components/ui/card";
import { listTopics } from "@/lib/forum/queries";
import { requireForumAccess } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("latest") };
}

export default async function LatestPage({
  searchParams
}: {
  searchParams: Promise<{ page?: string; sort?: string; unread?: string }>;
}) {
  const { page: pageParam, sort, unread } = await searchParams;
  const [viewer, nav, cat, home] = await Promise.all([
    requireForumAccess(),
    getTranslations("nav"),
    getTranslations("category"),
    getTranslations("home")
  ]);

  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const onlyUnread = unread === "1" && Boolean(viewer.user);

  const topics = await listTopics(viewer, {
    page,
    sort: sort === "new" || sort === "top" ? sort : "recent",
    onlyUnread
  });

  const tabs = [
    { href: "/latest", label: cat("sortRecent"), active: !sort && !onlyUnread },
    { href: "/latest?sort=new", label: cat("sortNew"), active: sort === "new" },
    { href: "/latest?sort=top", label: cat("sortTop"), active: sort === "top" },
    ...(viewer.user ? [{ href: "/latest?unread=1", label: nav("unread"), active: onlyUnread }] : [])
  ];

  return (
    <div className="space-y-6">
      <PageHeading title={nav("latest")} />

      <FilterNav items={tabs} />

      <div>
        {topics.items.length === 0 ? (
          <EmptyState
            title={onlyUnread ? home("allRead") : home("noTopics")}
            description={onlyUnread ? home("allReadHint") : undefined}
          />
        ) : (
          topics.items.map((topic) => <TopicRow key={topic.id} topic={topic} showCategory />)
        )}
      </div>

      <Pagination
        page={topics.page}
        pageCount={topics.pageCount}
        hrefFor={(value) =>
          `/latest?${new URLSearchParams({
            ...(sort ? { sort } : {}),
            ...(onlyUnread ? { unread: "1" } : {}),
            page: String(value)
          })}`
        }
      />
    </div>
  );
}
