import { CheckCircle2, ImageOff, Lock, Pin } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/card";
import type { TopicListItem } from "@/lib/forum/queries";
import { cn } from "@/lib/utils";

/**
 * A topic in the gallery view. The cover is the first image of the first post; a topic with
 * no pictures keeps an honest placeholder rather than someone else's stretched artwork.
 *
 * There is no card frame around it: the picture is the object, and a border would only add a
 * second rectangle around a rectangle.
 */
export function TopicCard({
  topic,
  showCategory
}: {
  topic: TopicListItem;
  showCategory?: boolean;
}) {
  const t = useTranslations("forum");
  const common = useTranslations("common");
  const unread = topic.unreadCount ?? 0;

  return (
    <article className="group">
      <Link href={`/t/${topic.slug}`} className="block">
        <div className="relative aspect-4/3 w-full overflow-hidden rounded-md bg-muted">
          {topic.coverUrl ? (
            // A plain img rather than next/image: the address comes out of a member's text,
            // and running that through the optimiser is one more way to drop the page.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={topic.coverUrl}
              alt=""
              loading="lazy"
              className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <ImageOff className="size-7" />
            </div>
          )}

          <div className="absolute top-2 left-2 flex flex-wrap gap-1">
            {topic.isPinned ? (
              <Badge tone="neutral">
                <Pin className="size-3" /> {t("pinned")}
              </Badge>
            ) : null}
            {topic.isSolved ? (
              <Badge tone="success">
                <CheckCircle2 className="size-3" /> {t("solved")}
              </Badge>
            ) : null}
            {topic.isLocked ? (
              <Badge tone="neutral">
                <Lock className="size-3" /> {t("locked")}
              </Badge>
            ) : null}
          </div>

          {unread > 0 ? (
            <span className="tnum absolute top-2 right-2 rounded-sm bg-background/90 px-1.5 py-0.5 text-xs">
              +{unread}
            </span>
          ) : null}
        </div>
      </Link>

      <div className="pt-3">
        <Link
          href={`/t/${topic.slug}`}
          className={cn(
            "line-clamp-2 font-serif leading-snug underline-offset-4 group-hover:underline",
            unread > 0 ? "font-semibold" : "font-medium"
          )}
        >
          {topic.title}
        </Link>

        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Avatar name={topic.author.name ?? "?"} src={topic.author.image} size="xs" />

          {topic.author.username ? (
            <Link
              href={`/u/${topic.author.username}`}
              className="truncate underline-offset-4 hover:text-foreground hover:underline"
            >
              {topic.author.name}
            </Link>
          ) : (
            <span className="truncate">{common("deletedMember")}</span>
          )}

          <span className="tnum ml-auto shrink-0" title={t("posts")}>
            {topic.postsCount}
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {showCategory ? (
            <Link
              href={`/c/${topic.category.slug}`}
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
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
    </article>
  );
}
