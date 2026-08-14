import type { Metadata } from "next";
import { Pagination } from "@/components/forum/pagination";
import { TopicRow } from "@/components/forum/topic-row";
import { Card, EmptyState } from "@/components/ui/card";
import { listTopics } from "@/lib/forum/queries";
import { getViewer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Свежее" };

export default async function LatestPage({
  searchParams
}: {
  searchParams: Promise<{ page?: string; sort?: string; unread?: string }>;
}) {
  const { page: pageParam, sort, unread } = await searchParams;
  const viewer = await getViewer();
  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const onlyUnread = unread === "1" && Boolean(viewer.user);

  const topics = await listTopics(viewer, {
    page,
    sort: sort === "new" || sort === "top" ? sort : "recent",
    onlyUnread
  });

  const tabs = [
    { href: "/latest", label: "По активности", active: !sort && !onlyUnread },
    { href: "/latest?sort=new", label: "Новые", active: sort === "new" },
    { href: "/latest?sort=top", label: "Обсуждаемые", active: sort === "top" },
    ...(viewer.user
      ? [{ href: "/latest?unread=1", label: "Непрочитанные", active: onlyUnread }]
      : [])
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Свежее</h1>

      <nav className="flex flex-wrap gap-1 text-sm">
        {tabs.map((tab) => (
          <a
            key={tab.href}
            href={tab.href}
            className={`rounded-md px-2.5 py-1 ${
              tab.active ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {tab.label}
          </a>
        ))}
      </nav>

      <Card className="divide-y divide-border">
        {topics.items.length === 0 ? (
          <EmptyState
            title={onlyUnread ? "Всё прочитано" : "Обсуждений пока нет"}
            description={onlyUnread ? "Новых сообщений с вашего прошлого визита нет." : undefined}
          />
        ) : (
          topics.items.map((topic) => <TopicRow key={topic.id} topic={topic} showCategory />)
        )}
      </Card>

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
