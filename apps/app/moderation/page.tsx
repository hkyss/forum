import { Flag, History, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApprovePostButton, ResolveReportButtons } from "@/components/moderation/queue-actions";
import { TimeAgo } from "@/components/forum/time-ago";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import { moderationQueue } from "@/lib/moderation/actions";
import { getViewer } from "@/lib/permissions";
import { truncate } from "@/lib/utils";

export const metadata: Metadata = { title: "Модерация" };

const REASON_LABEL: Record<string, string> = {
  spam: "Спам",
  abuse: "Оскорбления",
  off_topic: "Не по теме",
  illegal: "Противозаконное",
  other: "Другое"
};

export default async function ModerationPage() {
  const viewer = await getViewer();
  if (viewer.role !== "moderator" && viewer.role !== "admin") notFound();

  const { reports, pending, recent } = await moderationQueue(viewer);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <h1 className="text-xl font-semibold">Модерация</h1>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Flag className="size-4" /> Жалобы
          {reports.length ? <Badge tone="danger">{reports.length}</Badge> : null}
        </h2>

        <Card className="divide-y divide-border">
          {reports.length === 0 ? (
            <EmptyState title="Открытых жалоб нет" className="py-8" />
          ) : (
            reports.map((item) => (
              <div key={item.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <Badge tone="warning">{REASON_LABEL[item.reason] ?? item.reason}</Badge>{" "}
                    <span className="text-muted-foreground">
                      на {item.targetType} от {item.reporterName ?? "неизвестного"}
                    </span>
                  </p>
                  {item.details ? <p className="mt-1 text-sm">{item.details}</p> : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    <TimeAgo date={item.createdAt} />
                  </p>
                </div>

                <ResolveReportButtons reportId={item.id} />
              </div>
            ))
          )}
        </Card>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="size-4" /> Ждут проверки
          {pending.length ? <Badge tone="warning">{pending.length}</Badge> : null}
        </h2>

        <Card className="divide-y divide-border">
          {pending.length === 0 ? (
            <EmptyState title="Очередь премодерации пуста" className="py-8" />
          ) : (
            pending.map((item) => (
              <div key={item.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/t/${item.topicSlug}#post-${item.position}`}
                    className="text-sm font-medium hover:text-primary"
                  >
                    {item.topicTitle}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {truncate(item.body, 200)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.authorName ?? "неизвестный"} · <TimeAgo date={item.createdAt} />
                  </p>
                </div>

                <ApprovePostButton postId={item.id} />
              </div>
            ))
          )}
        </Card>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <History className="size-4" /> Журнал действий
        </h2>

        <Card className="divide-y divide-border text-sm">
          {recent.length === 0 ? (
            <EmptyState title="Действий пока не было" className="py-8" />
          ) : (
            recent.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{item.action}</code>
                <span className="text-muted-foreground">
                  {item.actorName ?? "система"}
                  {item.reason ? ` — ${item.reason}` : ""}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">
                  <TimeAgo date={item.createdAt} />
                </span>
              </div>
            ))
          )}
        </Card>
      </section>
    </div>
  );
}
