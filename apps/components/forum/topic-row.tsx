import { CheckCircle2, Lock, MessageSquare, Pin } from "lucide-react";
import Link from "next/link";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/card";
import type { TopicListItem } from "@/lib/forum/queries";
import { cn } from "@/lib/utils";

export function TopicRow({ topic, showCategory }: { topic: TopicListItem; showCategory?: boolean }) {
  const unread = topic.unreadCount ?? 0;

  return (
    <article className="flex items-start gap-3 px-4 py-3 hover:bg-muted/40">
      <Avatar
        name={topic.author.name ?? "?"}
        src={topic.author.image}
        size="md"
        className="mt-0.5 hidden sm:flex"
      />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {topic.isPinned ? <Pin className="size-3.5 text-warning" aria-label="Закреплено" /> : null}
          {topic.isLocked ? <Lock className="size-3.5 text-muted-foreground" aria-label="Закрыто" /> : null}
          {topic.isSolved ? (
            <CheckCircle2 className="size-4 text-success" aria-label="Решено" />
          ) : null}

          <Link
            href={`/t/${topic.slug}`}
            className={cn(
              "truncate font-medium hover:text-primary",
              unread > 0 && "font-semibold"
            )}
          >
            {topic.title}
          </Link>

          {topic.moderationState === "pending" ? (
            <Badge tone="warning">На проверке</Badge>
          ) : null}
          {topic.state === "hidden" ? <Badge tone="danger">Скрыта</Badge> : null}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {showCategory ? (
            <Link href={`/c/${topic.category.slug}`} className="hover:text-foreground">
              <span
                className="mr-1 inline-block size-2 rounded-full align-middle"
                style={{ backgroundColor: topic.category.color ?? "var(--muted-foreground)" }}
              />
              {topic.category.name}
            </Link>
          ) : null}

          {topic.author.username ? (
            <Link href={`/u/${topic.author.username}`} className="hover:text-foreground">
              {topic.author.name}
            </Link>
          ) : (
            <span>удалённый участник</span>
          )}

          <span aria-hidden>·</span>
          <TimeAgo date={topic.lastPostAt} />

          {topic.tags.length ? (
            <span className="flex flex-wrap gap-1">
              {topic.tags.map((tag) => (
                <Link key={tag.slug} href={`/tags/${tag.slug}`}>
                  <Badge tone="outline">{tag.name}</Badge>
                </Link>
              ))}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <MessageSquare className="size-3.5" />
          {topic.postsCount}
        </span>
        {unread > 0 ? <Badge tone="primary">+{unread}</Badge> : null}
      </div>
    </article>
  );
}
