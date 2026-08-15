import { CheckCircle2, Lock, Pin } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/card";
import type { TopicListItem } from "@/lib/forum/queries";
import { cn } from "@/lib/utils";

/**
 * One line of a topic list. The title is set in the serif because a person wrote it; every
 * number and label around it is the engine talking, and stays in the grotesque.
 *
 * A row shows one status marker and three pieces of meta, and no more. Tags are deliberately
 * absent: thirty rows of pills is thirty rows nobody reads — tags belong to the topic itself
 * and to the tag pages.
 *
 * `compact` is the sidebar variant: no avatar, tighter rhythm, title clamped to two lines.
 */
export function TopicRow({
  topic,
  showCategory,
  compact
}: {
  topic: TopicListItem;
  showCategory?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("forum");
  const common = useTranslations("common");
  const unread = topic.unreadCount ?? 0;

  // One marker rather than three: the strongest state wins. A topic that is solved is not
  // usefully also "locked" in a list — that belongs to the topic page.
  const status = topic.isSolved
    ? { Icon: CheckCircle2, label: t("solved"), tone: "text-success" }
    : topic.isLocked
      ? { Icon: Lock, label: t("locked"), tone: "text-muted-foreground" }
      : topic.isPinned
        ? { Icon: Pin, label: t("pinned"), tone: "text-muted-foreground" }
        : null;

  const marker = status ? (
    <status.Icon className={cn("size-3.5", status.tone)} aria-label={status.label} />
  ) : null;

  return (
    <article className={cn("group flex items-start gap-3", compact ? "py-3.5" : "py-5")}>
      {compact ? null : (
        <Avatar
          name={topic.author.name ?? "?"}
          src={topic.author.image}
          size="md"
          className="mt-0.5 hidden sm:flex"
        />
      )}

      {/* A column of its own, kept even when a topic has no state: markers line up and every
          title in the list starts at the same place. The sidebar does not get it — there is no
          avatar to sit beside and no thirty rows to hold in line, so an always-empty slot would
          only indent the column. */}
      {compact ? null : (
        <span
          className="mt-1 flex w-4 shrink-0 justify-center"
          aria-hidden={marker ? undefined : true}
        >
          {marker}
        </span>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {compact && marker ? <span className="shrink-0 translate-y-0.5">{marker}</span> : null}

          <Link
            href={`/t/${topic.slug}`}
            className={cn(
              "font-serif underline-offset-4 group-hover:underline",
              compact ? "line-clamp-2 text-sm leading-snug" : "text-[1.0625rem] leading-snug",
              unread > 0 ? "font-semibold" : "font-medium"
            )}
          >
            {topic.title}
          </Link>

          {topic.moderationState === "pending" ? (
            <Badge tone="warning">{t("underReview")}</Badge>
          ) : null}
          {topic.state === "hidden" ? <Badge tone="danger">{t("hidden")}</Badge> : null}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {showCategory ? (
            <Link
              href={`/c/${topic.category.slug}`}
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              <span
                className="mr-1.5 inline-block size-2 rounded-full align-middle"
                style={{ backgroundColor: topic.category.color ?? "var(--muted-foreground)" }}
              />
              {topic.category.name}
            </Link>
          ) : null}

          {topic.author.username ? (
            <Link
              href={`/u/${topic.author.username}`}
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              {topic.author.name}
            </Link>
          ) : (
            <span>{common("deletedMember")}</span>
          )}

          <span aria-hidden>·</span>
          <TimeAgo date={topic.lastPostAt} />
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5 text-xs text-muted-foreground">
        <span className="tnum" title={t("posts")}>
          {topic.postsCount}
        </span>
        {unread > 0 ? <span className="tnum text-foreground">+{unread}</span> : null}
      </div>
    </article>
  );
}
