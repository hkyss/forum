import { CheckCircle2, ImageOff, Lock, MessageSquare, Pin } from "lucide-react";
import Link from "next/link";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Badge, Card } from "@/components/ui/card";
import type { TopicListItem } from "@/lib/forum/queries";
import { cn } from "@/lib/utils";

/**
 * Тема в галерейном виде. Обложка — первая картинка первого поста; у темы без
 * картинок остаётся честная заглушка, а не растянутый чужой рисунок.
 */
export function TopicCard({
  topic,
  showCategory
}: {
  topic: TopicListItem;
  showCategory?: boolean;
}) {
  const unread = topic.unreadCount ?? 0;

  return (
    <Card className="group overflow-hidden">
      <Link href={`/t/${topic.slug}`} className="block">
        <div className="relative aspect-4/3 w-full overflow-hidden bg-muted">
          {topic.coverUrl ? (
            // Обычный img, а не next/image: адрес приходит из текста участника,
            // и гонять его через оптимизатор — лишний способ уронить страницу.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={topic.coverUrl}
              alt=""
              loading="lazy"
              className="size-full object-cover transition-transform group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <ImageOff className="size-8" />
            </div>
          )}

          <div className="absolute left-2 top-2 flex flex-wrap gap-1">
            {topic.isPinned ? (
              <Badge tone="warning">
                <Pin className="size-3" /> Закреплено
              </Badge>
            ) : null}
            {topic.isSolved ? (
              <Badge tone="success">
                <CheckCircle2 className="size-3" /> Решено
              </Badge>
            ) : null}
            {topic.isLocked ? (
              <Badge tone="neutral">
                <Lock className="size-3" /> Закрыто
              </Badge>
            ) : null}
          </div>

          {unread > 0 ? (
            <span className="absolute right-2 top-2">
              <Badge tone="primary">+{unread}</Badge>
            </span>
          ) : null}
        </div>
      </Link>

      <div className="p-3">
        <Link
          href={`/t/${topic.slug}`}
          className={cn(
            "line-clamp-2 font-medium hover:text-primary",
            unread > 0 && "font-semibold"
          )}
        >
          {topic.title}
        </Link>

        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Avatar name={topic.author.name ?? "?"} src={topic.author.image} size="xs" />

          {topic.author.username ? (
            <Link href={`/u/${topic.author.username}`} className="truncate hover:text-foreground">
              {topic.author.name}
            </Link>
          ) : (
            <span className="truncate">удалённый участник</span>
          )}

          <span className="ml-auto flex shrink-0 items-center gap-1">
            <MessageSquare className="size-3" />
            {topic.postsCount}
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {showCategory ? (
            <Link href={`/c/${topic.category.slug}`} className="hover:text-foreground">
              {topic.category.name}
            </Link>
          ) : null}
          <TimeAgo date={topic.lastPostAt} />
        </div>

        {topic.tags.length ? (
          <div className="mt-2 flex flex-wrap gap-1">
            {topic.tags.slice(0, 3).map((tag) => (
              <Link key={tag.slug} href={`/tags/${tag.slug}`}>
                <Badge tone="outline">{tag.name}</Badge>
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
