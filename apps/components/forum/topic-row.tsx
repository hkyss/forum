import { CheckCircle2, Lock, Pin } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Count } from "@/components/forum/count";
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

  // Where the topic is, who wrote last, and when — collected here rather than written out
  // below so that every gap between them is separated the same way and the middot can be
  // attached to the item that follows it. A separator standing between two items is an item
  // itself, and a narrow column leaves it at the end of a line, where a lone dot reads as a
  // typing mistake rather than as punctuation.
  const meta: { key: string; node: ReactNode }[] = [];

  if (showCategory) {
    meta.push({
      key: "category",
      node: (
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
      )
    });
  }

  meta.push({
    key: "author",
    node: topic.author.username ? (
      <Link
        href={`/u/${topic.author.username}`}
        className="underline-offset-4 hover:text-foreground hover:underline"
      >
        {topic.author.name}
      </Link>
    ) : (
      <span>{common("deletedMember")}</span>
    )
  });

  meta.push({ key: "time", node: <TimeAgo date={topic.lastPostAt} /> });

  return (
    <article className={cn("flex items-start gap-3", compact ? "py-3.5" : "py-5")}>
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
          only indent the column.

          The box is exactly one line of the title tall and carries the title's type, so the
          marker sits in the middle of that line however the title is set, rather than at a
          margin guessed to look right at one size. */}
      {compact ? null : (
        <span
          className="flex h-[1.375em] w-4 shrink-0 items-center justify-center text-[1.0625rem]"
          aria-hidden={marker ? undefined : true}
        >
          {marker}
        </span>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {/* In a full list the underline appears where the click works. A row that answers to
              the cursor along its whole width but only opens from the title promises a hit area
              it does not have — and the row cannot become one link, because the category and
              the author inside it are links of their own.

              The sidebar keeps the cursor and drops the line: there the marker rides inside the
              title, and a rule drawn under the words and under an icon alike is a mark in a
              column that exists to be glanced at. */}
          <Link
            href={`/t/${topic.slug}`}
            className={cn(
              "font-serif",
              compact
                ? "line-clamp-2 text-sm leading-snug"
                : "text-[1.0625rem] leading-snug underline-offset-4 hover:underline",
              unread > 0 ? "font-semibold" : "font-medium"
            )}
          >
            {/* In the sidebar the marker rides inside the title rather than standing beside
                it. The column is seventeen rems wide, and an icon set as an item of its own
                is the first thing to be pushed onto a line by itself, leaving a row that
                opens with a lock and says what it is about only underneath. Set on the middle
                it crosses the lowercase letters and never opens the line. */}
            {compact && status ? (
              <status.Icon
                className={cn("mr-1.5 inline size-3.5 align-middle", status.tone)}
                aria-label={status.label}
              />
            ) : null}
            {topic.title}
          </Link>

          {topic.moderationState === "pending" ? (
            <Badge tone="warning">{t("underReview")}</Badge>
          ) : null}
          {topic.state === "hidden" ? <Badge tone="danger">{t("hidden")}</Badge> : null}
        </div>

        {/* Half a space on either side of the dot rather than a full one: the row has three
            things to fit into a sidebar column, and a separator set as loosely as a word
            costs a line. */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
          {meta.map((item, index) => (
            <span key={item.key}>
              {/* Outside the link: the dot separates two names, it does not belong to either
                  of them, and it has no business lighting up under the cursor. */}
              {index > 0 ? (
                <span className="mr-1.5" aria-hidden>
                  ·
                </span>
              ) : null}
              {item.node}
            </span>
          ))}
        </div>
      </div>

      {/* The figure stands on its own: thirty rows cannot repeat the noun thirty times, and
          tabular figures only form a column when nothing else shares the cell. The noun is
          still said — to the cursor, and to a reader who is given the row a word at a time and
          never sees that there is a column at all. */}
      <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5 text-xs text-muted-foreground">
        <span className="tnum" title={t("posts")} aria-hidden>
          {topic.postsCount}
        </span>
        <span className="sr-only">
          <Count kind="posts" count={topic.postsCount} />
        </span>

        {unread > 0 ? (
          <>
            <span className="tnum text-foreground" title={t("newPosts")} aria-hidden>
              +{unread}
            </span>
            <span className="sr-only">
              <Count kind="newPosts" count={unread} />
            </span>
          </>
        ) : null}
      </div>
    </article>
  );
}
